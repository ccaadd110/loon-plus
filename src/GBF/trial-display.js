// 只作用于 B3 已接管、尚无已解码旧图的元素。保留原 alt、尺寸和可访问性信息。
window.__gbfDisplay5 = function(native,trim,cool) {
  const style = document.createElement('style');
  style.textContent = 'img[data-b3-pending]{opacity:0!important;font-size:0!important;color:transparent!important}';
  (document.head || document.documentElement).append(style);
  const stats = new Map();
  function mark(el) {
    if (!el.naturalWidth) el.setAttribute('data-b3-pending','');
  }
  function reveal(el) {
    el.removeAttribute('data-b3-pending');
  }
  function track(stage,start,end=performance.now()) {
    const ms = end-start;
    if (!Number.isFinite(ms) || ms < 0) return;
    const data = stats.get(stage) || {n:0,total:0,peak:0};
    data.n++;
    data.total += ms;
    data.peak = Math.max(ms,data.peak);
    stats.set(stage,data);
  }
  function line(name) {
    const data = stats.get(name);
    return name+' '+(data ? data.n+' 次 · '+(data.total/data.n).toFixed(1)+' / '+Math.round(data.peak)+' ms':'—');
  }
  // 同批 IMG 只取一次样。两帧之间浏览器有一次绘制机会，不代表 GPU 用时。
  let pendingFrame=null;
  function cancelFrame() {
    if (pendingFrame!==null) cancelAnimationFrame(pendingFrame);
    pendingFrame=null;
  }
  function frame() {
    if (document.hidden || suspended || pendingFrame!==null) return;
    if (typeof requestAnimationFrame!=='function' || typeof cancelAnimationFrame!=='function') return;
    const started=performance.now();
    pendingFrame=requestAnimationFrame(()=>{
      pendingFrame=requestAnimationFrame(()=>{
        pendingFrame=null;
        if (!document.hidden && !suspended) track('显示等待估算',started);
      });
    });
  }
  function rows() {
    return ['图片耗时 · 平均 / 最慢 (ms)',line('本地读图'),line('取图含传输'),
      line('解码等待'),line('排队及准备'),line('预解码执行'),
      line('IMG 赋值至载入'),line('显示等待估算'),
      '显示按批采样至第二帧，非 GPU 耗时',
      ...decodeRows(),'取图可能由浏览器缓存提供'];
  }
  /* decoder */
  const shortBreak=30000,longBreak=180000;
  let hiddenAt=null,lightTimer,deepTimer;
  const retries=new Set();
  function retry(fn) {
    if (suspended) retries.add(fn);
    else fn();
  }
  function age() {
    if(hiddenAt===null) return;
    const elapsed=Date.now()-hiddenAt;
    if(elapsed>=longBreak && level<2) {
      level=2;
      clearSurfaces();
      cool?.();
    } else if(elapsed>=shortBreak && level<1) {
      level=1;
      shrink();
    }
  }
  function hide() {
    if(hiddenAt!==null)return;
    cancelFrame();
    hiddenAt=Date.now();
    suspend();
    lightTimer=setTimeout(age,shortBreak);
    deepTimer=setTimeout(age,longBreak);
  }
  function wake() {
    if(document.hidden || hiddenAt===null)return;
    clearTimeout(lightTimer);
    clearTimeout(deepTimer);
    age();
    hiddenAt=null;
    resume();
    const callbacks=[...retries];
    retries.clear();
    callbacks.forEach(fn=>fn());
  }
  document.addEventListener('visibilitychange',()=>document.hidden?hide():wake());
  window.addEventListener('pagehide',hide);
  window.addEventListener('pageshow',wake);
  if(document.hidden)hide();
  const urls = [new Set(),new Set()];
  const maxKeys = 50000;
  function seen(item) {
    const set = urls[item.kind];
    if (set.size <= maxKeys) set.add(item.key);
  }
  function count(kind) {
    const n = urls[kind].size;
    return n > maxKeys ? maxKeys+'+' : n;
  }
  function reset() {
    cancelFrame();
    stats.clear();
    counters = freshStats();
  }
  function clear() {
    clearSurfaces();
    urls.forEach(group=>group.clear());
    reset();
  }
  return {mark,reveal,decoded,track,frame,rows,reset,release,tag,seen,count,clear,clearSurfaces,retry,totalMiB,used:()=>bytes};
};
