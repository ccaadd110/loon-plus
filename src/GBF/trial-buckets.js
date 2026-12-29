// 将同一字节数的图片固定分到同一组；相同内容必然落在同组。
// 数据和待处理网址在同一事务提交。失败或切后台只需重跑未完成的组。
const stateKey='b5-index', baseKey='b5-groups', queueKey='b5-queue';
const rangeFor=k=>IDBKeyRange.bound([k],[k,[]]);
const bucket=size=>size%256;
function change(tx,oldRow,newRow) {
  const data=tx.objectStore('usage');
  for(const r of [oldRow,newRow]){
    if(!r)continue;
    data.put(1,[queueKey,bucket(r.size),r.url]);
  }
}
function dropIndex(io) {
  io.data.delete(stateKey);
  io.data.delete(rangeFor(baseKey));
  io.data.delete(rangeFor(queueKey));
}
function measure(rows) {
  let copies=0, saved=0, bytes=0;
  const live=new Set();
  for(const r of rows){
    if (r.pool && live.has(r.pool)) {copies++;saved+=r.size;}
    if (r.pool) live.add(r.pool);
    bytes+=r.size;
  }
  const stats={copies,saved,bytes:bytes-saved,files:rows.length-copies};
  return {stats,live,urls:rows.map(r=>r.url)};
}
function initialise(io,rows,stats,disabled) {
  io.data.delete(rangeFor(baseKey));
  const groups=new Map();
  for(const r of rows){
    const n=bucket(r.size);
    if(!groups.has(n))groups.set(n,[]);
    groups.get(n).push(r);
  }
  for(const [n,list] of groups)io.data.put(measure(list),[baseKey,n]);
  io.data.put({stats,disabled},stateKey);
}
function pendingGroups() {
  return transact((io,disabled)=>{
    receive(io.data.get(stateKey),index=>{
      if(!index||index.disabled!==disabled)return;
      receive(io.data.getAllKeys(rangeFor(queueKey)),keys=>{
        io.result={disabled,stats:index.stats,ids:[...new Set(keys.map(k=>k[1]))]};
      });
    });
  },'readonly');
}
function groupRows(io,n,done) {
  receive(io.data.get([baseKey,n]),base=>{
    const old=base||measure([]);
    receive(io.data.getAllKeys(IDBKeyRange.bound([queueKey,n],[queueKey,n,[]])),keys=>{
      const urls=new Set(old.urls);
      for(const k of keys)urls.add(k[2]);
      loadRows(io,urls,{n,old,done});
    });
  });
}
function loadRows(io,urls,{n,old,done}) {
  const rows=[];
  let left=urls.size;
  if(!left)return done(rows,old);
  for(const key of urls){
    receive(io.meta.get(key),row=>{
      if(row&&bucket(row.size)===n)rows.push(row);
      if(!--left)done(rows,old);
    });
  }
}
function currentGroup(n,commit) {
  return transact((io,disabled)=>{
    receive(io.data.get(stateKey),idx=>{
      if(!idx||idx.disabled!==disabled||disabled!==off)return;
      groupRows(io,n,(rows,old)=>{
        io.result={rows};
        if(!commit)return;
        commitGroup(io,{n,old,rows},idx);
      });
    });
  },commit?'readwrite':'readonly');
}
function commitGroup(io,{n,old,rows},idx) {
  const group=measure(rows);
  for(const key of old.live)if(!group.live.has(key))io.data.delete(key);
  for(const k of Object.keys(group.stats))idx.stats[k]+=group.stats[k]-old.stats[k];
  io.data.put(group,[baseKey,n]);
  io.data.put(idx,stateKey);
  io.result.stats=idx.stats;
  const remaining=off ? rows.some(r=>r.pool) :
    targets(rows,'size').length||targets(rows,'fp').length;
  if(!remaining)io.data.delete(IDBKeyRange.bound([queueKey,n],[queueKey,n,[]]));
  else dirty=true;
}
async function incremental(todo,id) {
  off=todo.disabled;
  stats=todo.stats;
  if(!off&&!ready()){message='等待旧图续期';return;}
  for(const n of todo.ids){
    await yieldToImages();
    if(!canRun(id))return;
    if(!await runGroup(n,id)){dirty=true;return;}
  }
  message=off?'已还原 · 去重关闭':dirty?'处理新增图片':'自动去重 · 已完成';
}
async function runGroup(n,id) {
  let current=await currentGroup(n,false);
  if(!current)return false;
  const work=off?[]:targets(current.rows,'size');
  if(work.length){
    if(!await chunks(work,id,tagBatch))return false;
    current=await currentGroup(n,false);
    if(!current)return false;
  }
  const links=off?current.rows.filter(r=>r.pool):targets(current.rows,'fp');
  if(links.length&&!await chunks(links,id,off?restoreRow:linkRow))return false;
  await yieldToImages();
  if(!canRun(id))return false;
  const final=await currentGroup(n,true);
  if(!final)return false;
  stats=final.stats;
  return true;
}
