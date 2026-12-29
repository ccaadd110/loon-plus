// 只在回环测试站点使用；核对底层记录，不依赖界面显示的数字。
async function testBurst(box){
  window.dispatchEvent(new Event('pageshow'));
  for(let i=0;i<5;i++){
    box.remove();
    await new Promise(ok=>setTimeout(ok,12));
  }
  await until(()=>box.isConnected && box.getBoundingClientRect().width>0);
  if(document.querySelectorAll('#gbf-cache-beta').length!==1)throw Error('multiple panels');
}
async function inspectPool() {
  const db=await request(indexedDB.open('gbf-images-beta-v2'));
  const tx=db.transaction(['pictures','meta','usage']);
  const table=tx.objectStore('usage');
  const [rows,meta,keys,usage]=await Promise.all([
    request(tx.objectStore('pictures').getAll()),request(tx.objectStore('meta').getAll()),
    request(table.getAllKeys()),request(table.get('total'))]);
  const pools=keys.filter(k=>String(k).startsWith('b3blob:'));
  const blobs=new Map();
  if(pools.length){
    const t=db.transaction('usage').objectStore('usage');
    await Promise.all(pools.map(async k=>blobs.set(k,await request(t.get(k)))));
  }
  db.close();
  let refs=0,logical=0;
  for(const [i,r] of rows.entries()){
    if(r.pool)refs++;
    if(r.pool!==meta[i].pool||!!r.pool===!!r.blob)throw Error('bad pool link');
    const payload=r.blob||blobs.get(r.pool);
    if(!payload||payload.size!==meta[i].size||r.expiry!==meta[i].expiry)throw Error('invalid content');
    logical+=payload.size;
  }
  if(logical!==usage.bytes||rows.length!==usage.count)throw Error('incorrect accounting');
  return {count:rows.length,refs,pools:pools.length};
}
async function checkMerged(shadow,info){
  const click=name=>[...shadow.querySelectorAll('button')].find(x=>x.textContent===name).click();
  click('存储');
  await until(()=>info().includes('自动去重 · 已完成')&&info().includes('已合并 2089 份'));
  const r=await inspectPool();
  if(r.count!==2090||r.refs!==2090||r.pools!==1)throw Error('not merged '+JSON.stringify(r));
  click('概览');
}
async function rollbackPool(shadow,info){
  const click=name=>[...shadow.querySelectorAll('button')].find(x=>x.textContent===name).click();
  if(shadow.querySelector('section').hidden)shadow.querySelector('button').click();
  click('存储');
  click('还原独立图片');
  await until(()=>info().includes('已还原 · 去重关闭'));
  const r=await inspectPool();
  if(r.count!==2090||r.refs||r.pools)throw Error('rollback failed');
  await checkLibrary();
}
