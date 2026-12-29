// 只共享已验证的 Blob 或图库给出的内容键。相同网址换图不能复用旧解码。
const contentKeys = new WeakMap(), tasks = new Map(), leases = new Map();
const surfaces = new Map(), frequent = new Map(), queue = [];
const animations = new Map();
let animationBytes=0,animationTimer;
let frequentBytes = 0;
const budget = 16 * 1024 * 1024, capacity = 96, concurrency = 4;
const maxQueued = 48, maxWait = 1000, maxBlob = 3 * 1024 * 1024;
let bytes = 0, running = 0, counters = freshStats();
function freshStats() {
  return {starts:0,joined:0,reused:0,removed:0,big:0,failed:0,direct:0,stale:0};
}
function tag(blob,key) {
  if (blob instanceof Blob && key) contentKeys.set(blob,key);
}
function drop(row) {
  if (row.probe || row.refs || !row.url) return;
  leases.delete(row.url);
  URL.revokeObjectURL(row.url);
  row.url = '';
}
// 首次加载先进入普通区，真正复用后再保护。至少留一半空间给新场景。
function promote(row) {
  if (surfaces.delete(row.key)) frequentBytes += row.cost;
  else frequent.delete(row.key);
  frequent.set(row.key,row);
  while (frequent.size > capacity/2 || frequentBytes > budget/2) {
    const old = frequent.values().next().value;
    frequent.delete(old.key);
    frequentBytes -= old.cost;
    surfaces.set(old.key,old);
  }
}
function retainedCount() {
  return surfaces.size + frequent.size;
}
function removeSurface(row) {
  if (animations.get(row.key) === row) {
    animations.delete(row.key);
    animationBytes -= row.cost;
  } else if (frequent.get(row.key) === row) {
    frequent.delete(row.key);
    frequentBytes -= row.cost;
  } else if (surfaces.get(row.key) === row) surfaces.delete(row.key);
  else return;
  bytes -= row.cost;
  if(row.priority===2 && !animationBytes)trim();
  row.probe = null;
  counters.removed++;
  drop(row);
}
function release(url,broken=false) {
  const row = leases.get(url);
  if (!row) return;
  if (broken) removeSurface(row);
  row.refs--;
  drop(row);
}
// 仅在战斗贴图驻留期间增容，保留普通图原有的 16 MiB 和常用图配额。
function totalMiB(){return animationBytes ? 48 : 32;}
function clearAnimations() {
  clearTimeout(animationTimer);
  for(const row of animations.values())removeSurface(row);
}
function touchAnimation(row) {
  animations.delete(row.key);
  animations.set(row.key,row);
  clearTimeout(animationTimer);
  animationTimer=setTimeout(clearAnimations,45000);
}
function keepAnimation(row) {
  while(animationBytes+row.cost>budget || animations.size>=48) {
    removeSurface(animations.values().next().value);
  }
  animationBytes+=row.cost;
  touchAnimation(row);
}
function keep(row,probe) {
  const pixels = probe.naturalWidth * probe.naturalHeight;
  const cost = pixels * 4 + row.blob.size;
  if (!pixels || cost > budget/2) { counters.big++; return; }
  row.probe = probe;
  row.cost = cost;
  if(row.priority===2)keepAnimation(row);
  else {
    while (bytes-animationBytes+cost>budget || retainedCount()>=capacity) {
      removeSurface(surfaces.values().next().value);
    }
    surfaces.set(row.key,row);
  }
  bytes += cost;
  trim();
}
function imageReady(probe,url) {
  if (typeof probe.decode === 'function') {
    native.set.call(probe,url);
    return probe.decode();
  }
  return new Promise((resolve,reject)=>{
    probe.onload = resolve;
    probe.onerror = reject;
    native.set.call(probe,url);
  });
}
async function start(row) {
  let timer;
  const probe = new Image();
  row.url = URL.createObjectURL(row.blob);
  counters.starts++;
  try {
    const timeout = new Promise((_,reject)=>{timer=setTimeout(reject,5000)});
    const begin = performance.now();
    await Promise.race([imageReady(probe,row.url),timeout]);
    track('预解码执行',begin);
    track('排队及准备',row.start,begin);
    track('解码等待',row.start);
    leases.set(row.url,row);
    if (tasks.get(row.key) === row && row.retain && level < 2) keep(row,probe);
    if (level === 1) shrink();
    return row.url;
  } catch (err) {
    counters.failed++;
    releaseFailed(row);
    throw err;
  } finally {
    clearTimeout(timer);
    probe.onload = probe.onerror = null;
  }
}
function releaseFailed(row) {
  removeSurface(row);
  leases.delete(row.url);
  URL.revokeObjectURL(row.url);
}
function launch(row) {
  running++;
  row.ok = row.fail = null;
  return start(row).finally(()=>{
    running--;
    if (tasks.get(row.key) === row) tasks.delete(row.key);
    pump();
  });
}
// 队列满或超时后让目标元素直接显示现有 Blob，不额外取图。
function direct(row) {
  counters.direct++;
  if (tasks.get(row.key) === row) tasks.delete(row.key);
  row.url = URL.createObjectURL(row.blob);
  leases.set(row.url,row);
  return row.url;
}
let suspended = false, level = 0;
function obsolete(row) {
  return row.valid && !row.valid.some(isCurrent=>isCurrent());
}
function abandon(row) {
  clearTimeout(row.timer);
  if (tasks.get(row.key) === row) tasks.delete(row.key);
  counters.stale++;
  row.ok(null);
}
function arm(row) {
  row.timer = setTimeout(()=>{
    const i = queue.indexOf(row);
    if (i < 0 || suspended) return;
    queue.splice(i,1);
    if (obsolete(row)) return abandon(row);
    row.valid = null;
    try { row.ok(direct(row)); } catch(err) { row.fail(err); }
  },maxWait);
}
function nextRow() {
  let at = 0;
  for (let i=1;i<queue.length;i++) {
    if (queue[i].priority > queue[at].priority) at=i;
  }
  return queue.splice(at,1)[0];
}
function pump() {
  while (!suspended && running<concurrency && queue.length) {
    const row = nextRow();
    clearTimeout(row.timer);
    if (obsolete(row)) { abandon(row); continue; }
    row.valid = null;
    const resolve = row.ok;
    resolve(launch(row));
  }
}
function schedule(row) {
  if (!suspended && running < concurrency) { row.valid=null;return launch(row); }
  if (suspended && (queue.length >= maxQueued || level===2)) {
    tasks.delete(row.key);
    return null;
  }
  if (queue.length >= maxQueued) return direct(row);
  return new Promise((ok,fail)=>{
    Object.assign(row,{ok,fail});
    queue.push(row);
    if (!suspended) arm(row);
  });
}
function acquire(blob,retain,{priority,valid}) {
  const key = contentKeys.get(blob) || blob;
  const existing = frequent.get(key) || surfaces.get(key) || animations.get(key);
  if (existing) {
    counters.reused++;
    if(existing.priority===2)touchAnimation(existing);
    else promote(existing);
    existing.refs++;
    return existing.url;
  }
  const waiting = tasks.get(key);
  if (waiting) {
    waiting.priority = Math.max(priority,waiting.priority);
    if (!valid) waiting.valid=null;
    else waiting.valid?.push(valid);
    waiting.refs++;
    waiting.retain ||= retain;
    counters.joined++;
    return waiting.promise;
  }
  const row = {blob,key,retain,refs:1,start:performance.now(),priority,valid:valid?[valid]:null};
  tasks.set(key,row);
  row.promise = schedule(row);
  return row.promise;
}
// 样式表链接的寿命由原有规则和过期计时器管理，不能撤销可见 IMG 的链接。
async function decoded(result,css=false,options={}) {
  const retain = !css && !result.reason && result.expiry > Date.now() && result.blob.size <= maxBlob;
  const priority = options.priority ?? (css ? 0 : 1);
  const url = await acquire(result.blob,retain,{priority,valid:options.valid});
  if (!css || !url) return url;
  const row = leases.get(url);
  if (row?.refs === 1 && !row.probe) {
    leases.delete(url);
    return url;
  }
  try { return URL.createObjectURL(result.blob); }
  finally { release(url); }
}
function clearSurfaces() {
  clearAnimations();
  for (const row of queue.splice(0)) abandon(row);
  tasks.clear();
  for (const row of surfaces.values()) removeSurface(row);
  for (const row of frequent.values()) removeSurface(row);
}
function shrink() {
  clearAnimations();
  while(bytes>budget/2 || retainedCount()>capacity/2) removeSurface(surfaces.values().next().value);
}
function suspend() {
  suspended=true;
  for(const row of queue) clearTimeout(row.timer);
}
function resume() {
  level=0;
  suspended=false;
  for(const row of queue) { row.start=performance.now();arm(row); }
  pump();
}
function topSurfaces() {
  const largest=[...frequent.values(),...surfaces.values(),...animations.values()]
    .sort((a,b)=>b.cost-a.cost).slice(0,3);
  if (!largest.length) return [];
  return ['驻留解码图前三 · 估算',...largest.map((row,i)=>{
    const type=row.priority===2?'动画':'普通';
    const dimensions=row.probe.naturalWidth+'×'+row.probe.naturalHeight;
    return (i+1)+'. '+type+' '+dimensions+' · '+(row.cost/1048576).toFixed(2)+' MiB';
  })];
}
function decodeRows() {
  return [
    '预解码 '+counters.starts+' · 复用 '+counters.reused+' · 并发合并 '+counters.joined,
    '解码池 '+(retainedCount()+animations.size)+' 张 · 估算 '+(bytes/1048576).toFixed(2)+' / '+(animationBytes?32:16)+' MiB',
    '普通 '+((bytes-animationBytes)/1048576).toFixed(2)+' · 动画 '+(animationBytes/1048576).toFixed(2)+' MiB',
    '常用图 '+frequent.size+' 张 · 估算 '+(frequentBytes/1048576).toFixed(2)+' / 8 MiB',
    ...topSurfaces(),
    '解码中 '+running+' · 排队 '+queue.length+' · 释放 '+counters.removed+' · 取消 '+counters.stale,
    '大图不留存 '+counters.big+' · 预解码失败 '+counters.failed+' · 交给浏览器 '+counters.direct
  ];
}
