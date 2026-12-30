window.__gbfPool4 = function(options) {
  'use strict';
  const {conn,update,volume,ready}=options;
  /* pool-idb */
  /* pool-buckets */
  let busy=false, dirty=false, timer, off=false, stamp=0, changing=false;
  let message='等待', stats=null;
  const redraw=()=>update();
  // 只在事务之间让路。连续读图时限制等待，避免后台任务永远得不到执行。
  let quietAt=0;
  function foreground(){
    quietAt=performance.now()+120;
  }
  async function yieldToImages(){
    if(off || document.hidden)return;
    const until=performance.now()+500;
    while(performance.now()<quietAt && performance.now()<until && !document.hidden) {
      await new Promise(done=>setTimeout(done,40));
    }
    if(!document.hidden && typeof window.requestIdleCallback==='function') {
      await new Promise(done=>window.requestIdleCallback(()=>done(),{timeout:120}));
    }
  }
  function rows() {
    const info=[message];
    if (stats) info.push('已合并 '+stats.copies+' 份 · 节省 '+volume(stats.saved),
      '图片内容 '+stats.files+' 份 · '+volume(stats.bytes));
    info.push('2 GiB 按还原前的独立图片总量限制','停用测试前先还原独立图片');
    return info;
  }
  function targets(all,field) {
    const counts=new Map();
    for (const row of all) counts.set(row[field],(counts.get(row[field])||0)+1);
    return all.filter(r=>!r.pool && counts.get(r[field])>1 &&
      (field==='size' ? !r.fp : r.fp?.startsWith(prefix)));
  }
  function take(work) {
    const batch=[];
    let size=0;
    while(work.length && batch.length<24 && size<2*1024*1024) {
      const item=work.pop();
      size+=item.size;
      batch.push(item);
    }
    return batch;
  }
  function canRun(id) {
    return id===stamp && conn() && !document.hidden && (off||ready());
  }
  async function chunks(work,id,op) {
    const total=work.length;
    while (work.length) {
      await yieldToImages();
      if (!canRun(id)) return false;
      const batch=take(work);
      const result = op===tagBatch ? await tagBatch(batch) : await convertBatch(batch,off,op);
      if (!result) { dirty=true; return false; }
      message=(off?'还原中':op===tagBatch?'核对图片':'合并中')+' '+(total-work.length)+'/'+total;
      redraw();
      await new Promise(ok=>setTimeout(ok,16));
    }
    return true;
  }
  async function process(id) {
    await yieldToImages();
    if(id!==stamp || document.hidden)return;
    const todo=await pendingGroups();
    if (id!==stamp) return;
    if (todo) return incremental(todo,id);
    let inv=await inventory();
    if (id!==stamp) return;
    off=inv.off;
    stats=inv.stats;
    if (!off && !ready()) {message='等待旧图续期';return;}
    if (!off) {
      const work=targets(inv.rows,'size');
      if (work.length) {
        if (!await chunks(work,id,tagBatch)) return;
        inv=await inventory();
      }
    }
    if (!canRun(id) || off!==inv.off) return;
    const list=off?inv.rows.filter(r=>r.pool):targets(inv.rows,'fp');
    if (list.length) {
      if (!await chunks(list,id,off?restoreRow:linkRow)) return;
    }
    inv=await inventory(true);
    if (id!==stamp || off!==inv.off) return;
    stats=inv.stats;
    if (off && inv.rows.some(r=>r.pool)) throw Error();
    message=off?'已还原 · 去重关闭':'自动去重 · 已完成';
  }
  function failed() {
    message='操作暂停 · 请检查空间后重试';
    dirty=false;
  }
  async function start() {
    timer=null;
    if (!conn() || document.hidden || busy || changing) return;
    if(!off&&options.hold?.()){timer=setTimeout(start,200);return;}
    busy=true;
    dirty=false;
    try { await process(stamp); } catch { failed(); }
    busy=false;
    if (dirty) schedule();
    redraw();
  }
  function schedule() {
    dirty=true;
    if (!timer && !busy && !changing) timer=setTimeout(start,500);
  }
  async function toggle() {
    if (changing || !conn()) return;
    changing=true;
    stamp++;
    try {
      const target=!off;
      await transact(io=>{dropIndex(io);io.data.put(target,switchKey);});
      off=target;
      message=off?'准备还原':'准备合并';
    } catch { failed(); }
    changing=false;
    schedule();
    redraw();
  }
  function reset() {
    stamp++;
    off=false;
    stats=null;
    message='等待';
    schedule();
  }
  function sync(button) {
    button.textContent=off?'启用自动去重':'还原独立图片';
    button.disabled=!conn() || changing || (off && busy);
  }
  document.addEventListener('visibilitychange',schedule);
  window.addEventListener('pageshow',schedule);
  return {rows,sync,toggle,schedule,reset,change,foreground};
};
