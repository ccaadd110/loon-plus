// 测试专用数据库。模拟网址替换、清理、暂停、恢复和跨标签并发。
const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
const req=q=>new Promise((ok,fail)=>{q.onsuccess=()=>ok(q.result);q.onerror=fail});
const check=(cond,label)=>{if(!cond)throw Error(label)};
let fixture,controller,ready=true,interrupted=false;
const fields=['pictures','meta','usage'];
function runBatch(op){
  const tx=fixture.transaction(fields,'readwrite');
  op(tx.objectStore('pictures'),tx.objectStore('meta'),tx.objectStore('usage'));
  return new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=fail});
}
function put(p,m,i,value){
  const url='image/'+i,blob=new Blob([value],{type:'image/png'}),expiry=600+i;
  p.put({page:'page'+value,expiry,blob},url);
  m.put({url,expiry,size:blob.size,used:i});
  controller?.change(m.transaction,null,{url,size:blob.size});
}
function makeController(){
  return window.__gbfPool4({conn:()=>fixture,volume:String,ready:()=>ready,update(){
    if(!interrupted&&controller.rows()[0].includes('合并中')){
      interrupted=true;
      ready=false;
    }
  }});
}
async function inspect(){
  const tx=fixture.transaction(fields);
  const data=tx.objectStore('usage');
  const [pics,meta,keys]=await Promise.all([req(tx.objectStore('pictures').getAll()),
    req(tx.objectStore('meta').getAll()),req(data.getAllKeys())]);
  const pools=keys.filter(k=>String(k).startsWith('b3blob:'));
  const blobs=new Map();
  if(pools.length){
    const source=fixture.transaction('usage').objectStore('usage');
    await Promise.all(pools.map(async k=>blobs.set(k,await req(source.get(k)))));
  }
  const payloads={};
  for(const [i,p] of pics.entries()){
    check(p.pool===meta[i].pool&&p.expiry===meta[i].expiry,'inconsistent row');
    const blob=p.blob||blobs.get(p.pool);
    check(!!blob&&blob.size===meta[i].size,'missing payload');
    payloads[meta[i].url]=await blob.text();
  }
  return {linked:pics.filter(r=>r.pool).length,stored:pools.length,payloads};
}
async function settle(off=false){
  controller.schedule();
  await wait(650);
  for(let i=0;i<150;i++){
    if(controller.rows()[0].includes(off?'已还原':'已完成'))return inspect();
    await wait(40);
  }
  throw Error(controller.rows()[0]);
}
async function run(){
  const q=indexedDB.open('b3-dedup-fixture',1);
  q.onupgradeneeded=()=>fields.forEach(k=>q.result.createObjectStore(k,k==='meta'?{keyPath:'url'}:undefined));
  fixture=await req(q);
  await runBatch((p,m)=>{for(let i=0;i<60;i++)put(p,m,i,i===59?'ABC':'XYZ')});
  controller=makeController();
  controller.schedule();
  for(let i=0;i<150&&!interrupted;i++)await wait(30);
  await wait(80);
  const partial=await inspect();
  check(partial.linked===24&&partial.stored===1,'expected one committed batch');
  ready=true;
  controller=makeController();
  makeController().schedule();
  const full=await settle();
  check(full.linked===59&&full.stored===1&&full.payloads['image/59']==='ABC','resume');
  let sweeps=0;
  const old=IDBObjectStore.prototype.getAll;
  IDBObjectStore.prototype.getAll=function(...args){
    if(this.name==='meta'&&this.transaction.mode==='readwrite')sweeps++;
    return old.apply(this,args);
  };
  await runBatch((p,m)=>put(p,m,1,'ABC'));
  const replaced=await settle();
  check(replaced.stored===2&&replaced.payloads['image/0']==='XYZ'&&replaced.payloads['image/1']==='ABC','replace');
  await runBatch((p,m)=>{p.delete('image/1');m.delete('image/1');controller.change(m.transaction,{url:'image/1',size:3})});
  const afterOne=await settle();
  check(afterOne.stored===2&&afterOne.payloads['image/59']==='ABC','kept other reference');
  await runBatch((p,m)=>{p.delete('image/59');m.delete('image/59');controller.change(m.transaction,{url:'image/59',size:3})});
  check((await settle()).stored===1,'collect only final reference');
  check(sweeps===0,'incremental update scanned the entire store');
  IDBObjectStore.prototype.getAll=old;
  await controller.toggle();
  const restored=await settle(true);
  check(!restored.linked&&!restored.stored&&restored.payloads['image/0']==='XYZ','rollback');
  controller=makeController();
  check(!(await settle(true)).linked,'rollback persists');
  await controller.toggle();
  check((await settle()).linked===58,'reenable');
}
run().then(()=>document.getElementById('result').textContent='PASS')
.catch(e=>document.getElementById('result').textContent=e.message)
.finally(()=>fetch('/done'));
