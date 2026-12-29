// 维持数据库版本 1。pictures 保存独立记录或引用，usage 里按摘要保存共享 Blob。
// 写事务内只用 IDB 事件。哈希在事务外计算，提交前核对网址、原版本和当前模式。
const prefix = 'b3blob:', switchKey = 'b3-pool-off';
function receive(q, fn) {
  q.onsuccess = () => fn(q.result);
}
function transact(fn,mode='readwrite') {
  return new Promise((ok,fail) => {
    const tx = conn().transaction(['meta','pictures','usage'],mode);
    const io = {meta:tx.objectStore('meta'),pic:tx.objectStore('pictures'),data:tx.objectStore('usage')};
    tx.oncomplete = () => ok(io.result);
    tx.onabort = () => fail(tx.error);
    receive(io.data.get(switchKey),off => fn(io,!!off));
  });
}
function sharedSummary(io,rows,keys) {
  const live = new Set();
  let copies = 0, saved = 0, bytes = 0;
  for (const r of rows) {
    if (r.pool && live.has(r.pool)) { copies++; saved += r.size; }
    if (r.pool) live.add(r.pool);
    bytes += r.size;
  }
  // 旧版标签可能覆盖或移除某个网址。用同一事务中的真实引用决定回收。
  for (const k of keys) {
    if (typeof k === 'string' && k.startsWith(prefix) && !live.has(k)) io.data.delete(k);
  }
  return {copies,saved,bytes:bytes-saved,files:rows.length-copies};
}
function inventory(publish=false) {
  return transact((io,off) => {
    receive(io.meta.getAll(),rows => {
      receive(io.data.getAllKeys(),keys => {
        const measured=sharedSummary(io,rows,keys);
        if(publish && (off?!rows.some(r=>r.pool):!targets(rows,'fp').length&&!targets(rows,'size').length)){
          initialise(io,rows,measured,off);
          io.data.delete(rangeFor(queueKey));
        } else if(publish)dirty=true;
        io.result={rows,off,stats:measured};
      });
    });
  });
}
function unchanged(row,prior) {
  return row && row.rev === prior.rev && row.size === prior.size &&
    row.expiry === prior.expiry && row.pool === prior.pool && row.fp === prior.fp;
}
function convertBatch(batch,off,apply) {
  return transact((io,current) => {
    io.result = current === off;
    if (current !== off) return;
    for (const prior of batch) {
      receive(io.meta.get(prior.url),row => {
        if (unchanged(row,prior)) apply(io,row,prior);
      });
    }
  });
}
async function fingerprint(row,picture) {
  if (!picture || picture.pool || picture.blob?.size !== row.size) return;
  const bytes = await picture.blob.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256',bytes);
  const hex = Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  row.next = prefix + picture.blob.type + ':' + row.size + ':' + hex;
  row.sourcePage = picture.page;
}
async function tagBatch(batch) {
  const table=conn().transaction('pictures').objectStore('pictures');
  const jobs=batch.map(row=>new Promise((ok,fail)=>{
    const q=table.get(row.url);
    q.onerror=()=>fail(q.error);
    receive(q,value=>fingerprint(row,value).then(ok,fail));
  }));
  await Promise.all(jobs);
  return convertBatch(batch,false,(io,row,prior)=>{
    receive(io.pic.get(row.url),p=>{
      if (!prior.next || p?.page !== prior.sourcePage || !p?.blob || p.expiry !== row.expiry) return;
      row.fp = prior.next;
      io.meta.put(row);
    });
  });
}
function linkRow(io,row) {
  receive(io.pic.get(row.url),p=>{
    if (!p?.blob || p.pool || p.blob.size !== row.size) return;
    receive(io.data.get(row.fp),existing=>{
      if (existing && (existing.size !== row.size || existing.type !== p.blob.type)) throw Error();
      if (!existing && !io.written?.has(row.fp)) {
        (io.written ||= new Set()).add(row.fp);
        io.data.put(p.blob,row.fp);
      }
      const {blob,...rest}=p;
      io.pic.put({...rest,pool:row.fp},row.url);
      io.meta.put({...row,pool:row.fp});
    });
  });
}
function restoreRow(io,row) {
  receive(io.pic.get(row.url),p=>{
    if (!p || p.pool !== row.pool) throw Error();
    receive(io.data.get(row.pool),blob=>{
      if (!blob || blob.size !== row.size) throw Error();
      delete row.pool;
      delete row.fp;
      delete p.pool;
      io.pic.put({...p,blob},row.url);
      io.meta.put(row);
    });
  });
}
