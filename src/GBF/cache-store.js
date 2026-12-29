const stores = ['pictures','meta','usage'];
const maxFiles = 20000;
const hot = new Map(), touches = new Map();
let hotSize = 0, flushTimer, writeBlocked = false;
function emptyUsage() { return {count:0, bytes:0, hits:0, reused:0, evicted:0}; }
let usage = emptyUsage();
function setupStore(db) {
  db.createObjectStore('pictures');
  db.createObjectStore('usage');
  const meta = db.createObjectStore('meta', {keyPath:'url'});
  meta.createIndex('expiry','expiry');
  meta.createIndex('used','used');
}
function open() {
  const req = indexedDB.open(name, 1);
  const timeout = setTimeout(() => {
    if (!db && state === '启动中') state = '存储等待中';
    finishOpen();
    update();
  }, 120);
  req.onupgradeneeded = () => setupStore(req.result);
  req.onerror = () => { state = '存储不可用'; finishOpen(); update(); };
  req.onblocked = () => { state = '请关闭旧标签'; finishOpen(); update(); };
  req.onsuccess = () => {
    db = req.result;
    clearTimeout(timeout);
    finishOpen();
    db.onversionchange = () => { db.close(); db = null; state = '请刷新'; update(); };
    db.onclose = () => { db = null; state = '存储断开'; update(); };
    state = '就绪';
    refreshUsage();
    update();
  };
}
function refreshUsage() {
  if (!db) return;
  const q = db.transaction('usage').objectStore('usage').get('total');
  q.onsuccess = () => { usage = q.result || emptyUsage(); update(); };
}
function remember(key, entry) {
  const size = entry.blob.size;
  if (hot.has(key)) hotSize -= hot.get(key).blob.size;
  hot.delete(key);
  hot.set(key, entry);
  hotSize += size;
  while (hotSize > 32 * mb || hot.size > 256) {
    const first = hot.keys().next().value;
    hotSize -= hot.get(first).blob.size;
    hot.delete(first);
  }
}
function read(key) {
  const recent = hot.get(key);
  if (recent && recent.expiry > Date.now()) return {...recent, memory:true};
  return new Promise(resolve => {
    const start = performance.now();
    const q = db.transaction('pictures').objectStore('pictures').get(key);
    const timer = setTimeout(() => { speed.slow++; done(null); }, 100);
    let finished = false;
    function done(entry) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      elapsed(speed.read, start);
      resolve(entry);
    }
    q.onsuccess = () => done(q.result);
    q.onerror = () => { faults++; done(null); };
  });
}
function writeJob(task, complete, fields = stores) {
  const tx = db.transaction(fields,'readwrite');
  const counter = tx.objectStore('usage');
  const q = counter.get('total');
  let totals;
  q.onsuccess = () => {
    totals = q.result || emptyUsage();
    try { task(tx, totals, () => counter.put(totals, 'total')); }
    catch { tx.abort(); }
  };
  tx.oncomplete = () => { usage = totals; complete(); update(); };
  tx.onabort = () => {
    if (tx.error?.name === 'QuotaExceededError') writeBlocked = true;
    faults++;
    update();
  };
}
function drop(tx, row, totals) {
  tx.objectStore('pictures').delete(row.url);
  tx.objectStore('meta').delete(row.url);
  totals.bytes -= row.size;
  totals.count--;
  totals.evicted++;
}
function exceeds(totals) { return totals.count > maxFiles || totals.bytes > limit; }
function evict(tx, totals, finish) {
  if (!exceeds(totals)) { finish(); return; }
  const q = tx.objectStore('meta').index('used').openCursor();
  q.onsuccess = () => {
    const cursor = q.result;
    if (!exceeds(totals)) { finish(); return; }
    if (!cursor) { tx.abort(); return; }
    drop(tx, cursor.value, totals);
    cursor.continue();
  };
}
function prune(tx, totals, finish) {
  const range = IDBKeyRange.upperBound(Date.now());
  const q = tx.objectStore('meta').index('expiry').openCursor(range);
  q.onsuccess = () => {
    if (!q.result) { evict(tx, totals, finish); return; }
    drop(tx, q.result.value, totals);
    q.result.continue();
  };
}
function cleanup() {
  if (!db) return;
  writeJob(prune, () => { writeBlocked = false; });
}
function save(key, entry, kind) {
  if (writeBlocked) return;
  const size = entry.blob.size;
  const id = generation;
  flush();
  writeJob((tx, totals, finish) => {
    const meta = tx.objectStore('meta');
    const q = meta.get(key);
    q.onsuccess = () => {
      totals.bytes += size - (q.result?.size || 0);
      if (!q.result) totals.count++;
      meta.put({url:key, size, expiry:entry.expiry, used:Date.now()});
      tx.objectStore('pictures').put(entry, key);
      if (exceeds(totals)) prune(tx, totals, finish);
      else finish();
    };
  }, () => {
    if (id !== generation) return;
    saves[kind]++;
    if (entry.fallback) cssStats.fallback++;
    if (entry.sheet) cssStats.stored++;
  });
}
function touch(key, size) {
  const row = touches.get(key) || {hits:0, bytes:0};
  row.used = Date.now();
  row.bytes += size;
  row.hits++;
  touches.set(key, row);
  if (!flushTimer) flushTimer = setTimeout(flush, 800);
}
function refreshTime(meta, key, time) {
  const q = meta.get(key);
  q.onsuccess = () => {
    if (q.result && q.result.used < time) meta.put({...q.result, used:time});
  };
}
function flush() {
  clearTimeout(flushTimer);
  flushTimer = null;
  if (!db || !touches.size || writeBlocked) return;
  const batch = Array.from(touches);
  touches.clear();
  try {
    writeJob((tx, totals, finish) => {
      for (const [key, row] of batch) {
        totals.hits += row.hits;
        totals.reused += row.bytes;
        refreshTime(tx.objectStore('meta'), key, row.used);
      }
      finish();
    }, () => {}, ['meta','usage']);
  } catch { faults++; }
}
function resetSession() {
  generation++;
  pending.clear();
  touches.clear();
  hot.clear();
  hotSize = 0;
  hits.fill(0);
  old.fill(0);
  saves.fill(0);
  writeBlocked = false;
  usage = emptyUsage();
  update();
}
function clear() {
  if (!db) return;
  resetSession();
  const tx = db.transaction(stores,'readwrite');
  for (const store of stores) tx.objectStore(store).clear();
  tx.oncomplete = () => { usage = emptyUsage(); update(); };
  tx.onabort = () => { faults++; refreshUsage(); update(); };
}
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
