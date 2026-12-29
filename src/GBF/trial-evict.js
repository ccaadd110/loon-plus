// 只从最久未用的 64 项里选，复用越多优先级越高，最多额外保护两天。
function rank(row) {
  return row.used + Math.min(8,row.heat || 0)*21600000;
}
function evict(tx,totals,finish) {
  if (!exceeds(totals)) { finish(); return; }
  const q=tx.objectStore('meta').index('used').getAll(null,64);
  q.onsuccess=()=>{
    if (!q.result.length) { tx.abort(); return; }
    const candidates=q.result.sort((a,b)=>rank(a)-rank(b));
    for (const row of candidates) {
      if (!exceeds(totals)) break;
      drop(tx,row,totals);
    }
    evict(tx,totals,finish);
  };
}
function refreshTime(meta,key,hit) {
  const q=meta.get(key);
  q.onsuccess=()=>{
    const r=q.result;
    if (!r || hit.used<r.used) return;
    const age=Math.floor((hit.used-r.used)/86400000);
    const heat=Math.max(0,(r.heat||0)-age)+hit.hits;
    meta.put({...r,used:hit.used,heat:Math.min(8,heat)});
  };
}
