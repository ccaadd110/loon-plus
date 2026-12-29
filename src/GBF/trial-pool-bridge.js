// 读取网址和它的共享内容时持有同一个只读事务，避免清理或更新夹在两次读取中。
function pictureAt(key,timed=true,batch) {
  if (!timed || !runtime) return readPicture(key,timed,batch);
  return runtime.local(key,k=>readPicture(k,true,batch));
}
function readPicture(key,timed,batch) {
  if (timed) pool?.foreground();
  const start = performance.now();
  return new Promise((ok,fail)=>{
    const tx=batch?.tx || db.transaction(['pictures','usage']);
    if(batch && !batch.tx){batch.tx=tx;cssStats.batches++;}
    tx.addEventListener('abort',()=>fail(tx.error));
    const q=tx.objectStore('pictures').get(key);
    q.onsuccess=()=>{
      const value=q.result;
      if (!value?.pool) return ok(value);
      const content=tx.objectStore('usage').get(value.pool);
      content.onsuccess=()=>{
        visual?.tag(content.result,value.pool);
        ok({...value,blob:content.result});
      };
    };
  }).finally(()=>{if(timed) visual?.track('本地读图',start);});
}
const pool=window.__gbfPool4?.({
  conn:()=>db,update:()=>update(),volume,
  ready:()=>!bypass && renewalState==='已检查'
});
delete window.__gbfPool4;
let writeRevision=0;
