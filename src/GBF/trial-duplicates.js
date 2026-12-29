// 只读当前站点的 B3 快照，先排除大小唯一的记录，再分批算指纹。
function emptyScan(status) {
  return {status,groups:0,copies:0,bytes:0,checked:0,total:0,skipped:0,running:false};
}
let scan = emptyScan('未开始');
function duplicateRows() {
  const s = scan;
  return [
    '图片查重 · ' + s.status + ' ' + s.checked + '/' + s.total,
    '重复 ' + s.groups + ' 组 · 多余 ' + s.copies + ' 张',
    '重复图量 ' + volume(s.bytes) + ' · 跳过 ' + s.skipped,
    '仅本次检查，不删除图片'
  ];
}
async function countCopy(blob,seen,s) {
  const digest = await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
  const key = blob.size + ':' + new Uint8Array(digest).join('.');
  const count = seen.get(key) || 0;
  seen.set(key,count+1);
  if (!count) return;
  if (count === 1) s.groups++;
  s.copies++;
  s.bytes += blob.size;
}
function snapshot(req) {
  return new Promise((ok,fail) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => fail(req.error);
  });
}
async function candidates(s) {
  const rows = await snapshot(db.transaction('meta').objectStore('meta').getAll());
  const sizes = new Map();
  for (const r of rows) sizes.set(r.size,(sizes.get(r.size)||0)+1);
  const work = rows.filter(r=>sizes.get(r.size)>1);
  s.total = rows.length;
  s.checked = rows.length-work.length;
  return work;
}
function nextSlice(work) {
  const list = [];
  let size = 0;
  while (work.length && list.length < 10 && size < 2*mb) {
    const row = work.pop();
    list.push(row);
    size += row.size;
  }
  return list;
}
async function checkSlice(batch,seen,s) {
  const table = db.transaction('pictures').objectStore('pictures');
  const entries = await Promise.all(batch.map(r=>snapshot(table.get(r.url))));
  for (const [i,entry] of entries.entries()) {
    if (!s.running) return;
    const blob = entry?.blob;
    if (!usableBlob(blob) || blob.size !== batch[i].size) s.skipped++;
    else await countCopy(blob,seen,s);
    s.checked++;
  }
  update();
}
function stopScan() {
  if (!scan.running) return;
  scan.running = false;
  scan = {...scan,running:false,status:'已停止'};
  update();
}
async function scanImages() {
  if (scan.running) return stopScan();
  if (!db || document.hidden) return;
  const s = scan = emptyScan('检查中');
  s.running = true;
  update();
  try {
    const work = await candidates(s);
    const seen = new Map();
    while (work.length && s === scan) {
      await checkSlice(nextSlice(work),seen,s);
      await new Promise(ok=>setTimeout(ok,20));
    }
    s.status = '已完成';
  } catch { s.status = '失败，请重试'; }
  s.running = false;
  update();
}
document.addEventListener('visibilitychange',()=>{ if (document.hidden) stopScan(); });
