// 正式版和 beta.1 的 fallback 标记相同。用 beta.1 首次构建时间限定旧写入，
// 避免把已享受 7/30 天的新图当成旧图。后续默认期限直接写入版本标记。
const legacyLifetime = 1800000;
const legacyCutoff = Date.parse('2026-12-29T04:13:46Z');
const renewalKey = 'b3-renew-2';
const batchSize = 12;
let renewalState = '等待', renewed = 0, renewTimer;
function legacyTime(expiry, now) {
  if (!Number.isSafeInteger(expiry)) return false;
  const start = expiry - legacyLifetime;
  return start <= Math.min(now,legacyCutoff) && start > now - 30 * 86400000;
}
function renewalExpiry(key, entry, now) {
  if (entry?.fallback !== true || entry.ttlVersion != null) return 0;
  if (!legacyTime(entry.expiry,now) || !usableBlob(entry.blob)) return 0;
  if (!key.startsWith(cdn + '/') || target(key)?.key !== key) return 0;
  const expiry = entry.expiry - legacyLifetime + imageTTL(key);
  return expiry > now ? expiry : 0;
}
function usableBlob(blob) {
  return blob instanceof Blob && blob.size > 0 && blob.size <= 3 * mb && format.test(blob.type);
}
function renewForUse(key,entry) {
  const expiry = renewalExpiry(key,entry,Date.now());
  if (!expiry || bypass || !db) return entry;
  // 先在本次读取复用原 Blob，后台事务重新核对最新版本，不阻塞首屏。
  if (!writeBlocked) runRenewal(key);
  return {...entry,expiry,ttlVersion:2};
}
function renewRow(tx, row, progress) {
  const pictures = tx.objectStore('pictures');
  const readPicture = pictures.get(row.url);
  readPicture.onsuccess = () => {
    const entry = readPicture.result;
    const expiry = renewalExpiry(row.url,entry,Date.now());
    if (!expiry || row.expiry !== entry.expiry || row.size !== entry.blob.size) return;
    if (row.used < entry.expiry - legacyLifetime) return;
    pictures.put({...entry,expiry,ttlVersion:2},row.url);
    tx.objectStore('meta').put({...row,expiry});
    progress.count++;
    tx.objectStore('usage').put(progress,renewalKey);
  };
}
function renewBatch(tx, progress, key) {
  if (!key && progress.done) return;
  const next = progress.after ? IDBKeyRange.lowerBound(progress.after,true) : null;
  const range = key ? IDBKeyRange.only(key) : next;
  const rows = tx.objectStore('meta').getAll(range,key ? 1 : batchSize);
  rows.onsuccess = () => {
    if (!key) {
      const batch = rows.result;
      progress.done = batch.length < batchSize;
      progress.after = progress.done ? null : batch[batch.length-1].url;
      tx.objectStore('usage').put(progress,renewalKey);
    }
    for (const row of rows.result) {
      if (legacyTime(row.expiry,Date.now())) renewRow(tx,row,progress);
    }
  };
}
function renewalError() {
  renewalState = '暂缓，刷新重试';
  faults++;
  update();
}
function runRenewal(key) {
  if (!db || bypass || writeBlocked || (!key && document.hidden)) return;
  const id = generation;
  try {
    const tx = db.transaction(stores,'readwrite');
    const q = tx.objectStore('usage').get(renewalKey);
    let progress;
    q.onsuccess = () => {
      progress = q.result || {count:0};
      renewBatch(tx,progress,key);
    };
    tx.onabort = () => { if (id === generation) renewalError(); };
    tx.oncomplete = () => {
      if (id !== generation) return;
      renewed = progress.count;
      renewalState = progress.done ? '已检查' : '检查中';
      if (!key && !progress.done) scheduleRenewal(40);
      update();
    };
  } catch { renewalError(); }
}
function scheduleRenewal(delay) {
  clearTimeout(renewTimer);
  renewTimer = setTimeout(() => runRenewal(),delay);
}
function resetRenewal() {
  clearTimeout(renewTimer);
  renewed = 0;
  renewalState = '等待';
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && renewalState !== '已检查') scheduleRenewal(400);
});
