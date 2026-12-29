// 测试版保持正式版的原始输入不变，构建时把普通图、CSS 和查重接到同一读取入口。
export function integrate(src,patch,read) {
  const swap=(from,to)=>{src=patch(src,from,to)}
  swap("    const q = db.transaction('pictures').objectStore('pictures').get(key);","")
  swap("    q.onsuccess = () => done(renewForUse(key,q.result));\n    q.onerror = () => { faults++; done(null); };",
    "    pictureAt(key).then(entry=>done(renewForUse(key,entry)),()=>{ faults++;done(null); });")
  swap('  /* panel option */','')
  swap('function newSpeed()',read('trial-pool-bridge.js')+'\nfunction newSpeed()')
  swap("    scheduleRenewal(1200);","    scheduleRenewal(1200); pool?.schedule();")
  swap("      renewed = progress.count;","      if(progress.done && renewalState!=='已检查')pool?.schedule();\n      renewed = progress.count;")
  swap("    saves[kind]++;","    pool?.schedule(); saves[kind]++;")
  swap('meta.put({url:key, size,','pool?.change(tx,q.result,{url:key,size});meta.put({rev:page + ++writeRevision,url:key, size,')
  swap("  tx.objectStore('pictures').delete(row.url);","  pool?.change(tx,row,null); tx.objectStore('pictures').delete(row.url);")
  swap("writeJob(prune, () => { writeBlocked = false; });","writeJob(prune, () => { writeBlocked = false; pool?.schedule(); });")
  swap("  resetRenewal();","  pool?.reset(); resetRenewal();")
  swap("else scheduleRenewal(400);","else {scheduleRenewal(400);pool?.schedule();}")
  swap("'B3 图片  '","'合并前  '")
  swap("'已存 ' + volume(usage.bytes)","'网址总量 ' + volume(usage.bytes)")
  swap("'文件  ' + usage.count + ' / 20000', ...duplicateRows(),",
    "'网址  ' + usage.count + ' / 20000', ...(pool?.rows() || ['合并模块未加载']), ...duplicateRows(),")
  swap('  details.append(check,',"  const revert=button('还原独立图片',()=>pool?.toggle());\n  details.append(revert,check,")
  swap("    check.hidden = view !== 1;", "    revert.hidden = view!==1 || !pool; pool?.sync(revert);\n    check.hidden = view !== 1;")
  return src
}
