// 只在悬浮窗启用时安装。保留分类、时间和计数，不保留 DOM、地址或操作内容。
// 由构建器装入独立作用域，bridge 只提供刷新和同源分类。
const {update,kindOf}=bridge;
const quiet=160, limit=5000, frameGap=50, historySize=20;
const now=()=>performance.now();
const round=Math.round;
const ms=v=>Number.isFinite(v)?round(v)+' ms':'—';
const average=s=>s.n?ms(s.sum/s.n)+' / '+ms(s.max):'—';
const bucket=()=>({n:0,sum:0,max:0});
function add(s,v) {
  s.n++;
  s.sum+=v;
  s.max=Math.max(s.max,v);
}
function route() {
  const path=location.hash.slice(1).toLowerCase();
  if (/^(?:result|raid_result|battle_result|quest[/]result)/.test(path)) return '结算';
  if (/^(?:quest[/]assist|assist|rescue)/.test(path)) return '救援';
  if (/^(?:raid|multiraid|battle|raid_multi|coopraid)/.test(path)) return '战斗';
  if (/^mypage/.test(path)) return '主页';
  return '其他';
}
let action,observer,raf,previous,stats,requests,epoch;
function empty() {
  return {interrupt:0,expired:0,last:null,pages:new Map(),gap:bucket(),tasks:bucket(),
    frames:0,zh:translationMeter(),script:bucket()};
}
function cancel() {
  observer?.disconnect();
  if(raf!=null)cancelAnimationFrame(raf);
  raf=previous=action=null;
}
function reset() {
  cancel();
  epoch=now();
  stats=empty();
  requests=[];
}
reset();
epoch=0;
function interrupt() {
  if(action)stats.interrupt++;
  cancel();
}
function changed() {
  if(!action)return;
  action.dirty=true;
  action.last=now();
}
function observeBody() {
  if(!document.body||typeof MutationObserver!=='function')return;
  observer??=new MutationObserver(changed);
  observer.observe(document.body,{subtree:true,childList:true,characterData:true,
    attributes:true,attributeFilter:['src','hidden']});
}
function start(tap,stamp) {
  if(document.hidden||typeof requestAnimationFrame!=='function')return;
  interrupt();
  const current=now();
  const start=stamp>0&&stamp<=current&&stamp>=epoch&&current-stamp<limit?stamp:current;
  action={start,tap,page:route(),last:start,waiting:0,dirty:false};
  previous=start;
  observeBody();
  raf=requestAnimationFrame(frame);
}
let lastTouch=-Infinity;
function click(e) {
  if(!e.isTrusted||e.target?.id==='gbf-cache-beta'||!document.body?.contains(e.target))return;
  if(e.type==='pointerup'){
    if(e.pointerType!=='touch'||!e.isPrimary)return;
    start(true,e.timeStamp);
    lastTouch=now();
  }else if(now()-lastTouch>420)start(true,e.timeStamp);
}
function navigate() {
  const page=route();
  if(action?.nav!=null&&action.page===page&&now()-action.nav<50)return;
  if(!action?.tap||action.nav!=null)start(false);
  if(!action)return;
  action.page=page;
  action.nav=action.last=now();
  // 路由自身不能证明页面已经绘制，等待真实节点变化。
  action.settled=null;
}
function recordFrame(t) {
  const delta=t-previous;
  previous=t;
  stats.frames++;
  if(delta>=frameGap)add(stats.gap,delta);
  // 下一帧到达才视为有过绘制机会，不把连续动画当作每次都已稳定。
  if(action.paintPending){
    action.first??=t;
    action.settled=t;
  }
  action.paintPending=action.dirty;
  action.dirty=false;
}
function frame() {
  if(!action||document.hidden)return interrupt();
  const t=now();
  if(action.nav==null&&action.page!==route())navigate();
  recordFrame(t);
  if(t-action.start>=limit){
    stats.expired++;
    finish(false);
  }else if(!action.waiting&&!action.paintPending&&action.settled!=null&&t-action.last>=quiet){
    finish(true);
  }else raf=requestAnimationFrame(frame);
}
function finish(stable) {
  const a=action;
  const end=stable?Math.max(a.settled,a.last):undefined;
  stats.last={tap:a.tap,page:a.page,first:a.first-a.start,total:end-a.start,
    nav:end-a.nav,stable};
  if(stable&&a.nav!=null){
    if(!stats.pages.has(a.page))stats.pages.set(a.page,bucket());
    add(stats.pages.get(a.page),end-a.nav);
  }
  cancel();
  update();
}
function begin() {
  const a=action;
  if(!a)return;
  a.waiting++;
  return ()=>{
    if(a!==action)return;
    a.waiting--;
    a.last=now();
    if(!a.dirty&&!a.paintPending)a.settled=null;
  };
}
function actionRows() {
  const a=stats.last;
  const rows=['操作与切页 · 估算'];
  if(a){
    rows.push((a.tap?'点击':'切页')+' → '+a.page+' · 首次变化 '+ms(a.first),
      '趋稳 '+(a.stable?ms(a.total):'5 秒内未确认')+' · 路由后 '+ms(a.nav));
  }else rows.push('等待点击或切页');
  rows.push('观察中 '+Number(!!action)+' · 中断 '+stats.interrupt+' · 未确认 '+stats.expired,
    'DOM 变化后两帧，静默 '+quiet+' ms 确认','页内切换 · 次数 · 均值 / 最慢');
  for(const [name,s] of stats.pages)rows.push(name+' '+s.n+' · '+average(s));
  if(!stats.pages.size)rows.push('暂无切页样本');
  return rows;
}
function request(start,duration,type) {
  if(!Number.isFinite(start)||start<epoch||document.hidden)return;
  requests.push({start,end:start+duration,type});
  if(requests.length>historySize)requests.shift();
}
function waterfall() {
  const rows=['同源接口瀑布 · 最近 '+requests.length+' 次'];
  if(!requests.length)return rows;
  const sorted=requests.slice().sort((a,b)=>a.start-b.start);
  const base=sorted[0].start;
  let end=base,busy=0,parallel=0;
  for(const r of sorted){
    if(r.start<end)parallel++;
    busy+=Math.max(0,r.end-Math.max(r.start,end));
    end=Math.max(end,r.end);
  }
  rows.push('重叠 '+parallel+' · 非重叠 '+(sorted.length-1-parallel)+'（首条除外）',
    '覆盖 '+ms(busy)+' · 间隔 '+ms(end-base-busy),
    '末 6 条 · 相对首条开始 / 结束');
  for(const r of sorted.slice(-6))rows.push(r.type+' +'+round(r.start-base)+' / +'+ms(r.end-base));
  rows.push('时间重叠仅供参考，不能判定依赖');
  return rows;
}
// 原生 load 捕获到 2.9.5 交还 onload 的墙钟时间，包含异步等待。
const loads=new WeakMap();
let attached=false,zhLoaded,zhFailed=false;
function handoff(original) {
  const group=stats;
  return function(...args){
    const event=args[0],sample=loads.get(event);
    if(sample&&group===stats&&!document.hidden)group.zh.finish(sample);
    loads.delete(event);
    return Reflect.apply(original,this,args);
  };
}
function send(target,xhr,args) {
  if(!kindOf(xhr)||typeof xhr.onload!=='function')return Reflect.apply(target,xhr,args);
  const original=xhr.onload;
  const wrapped=handoff(original);
  xhr.onload=wrapped;
  try {
    const result=Reflect.apply(target,xhr,args);
    const handler=xhr.onload;
    if(typeof handler==='function'&&handler!==wrapped&&handler!==original) {
      try{xhr.onload=stats.zh.handler(handler,received);}catch{}
    }
    return result;
  } finally {if(xhr.onload===wrapped)xhr.onload=original;}
}
function translation(input) {
  if(attached&&!document.hidden)return stats.zh.open(input);
}
function attach() {
  if(attached||!window.BLHXFY||!window.blhxfy||zhLoaded==null)return;
  const proto=window.XMLHttpRequest?.prototype;
  if(!proto)return;
  try{
    const body=Function.prototype.toString.call(proto.send);
    if(!body.includes('.onload=this.onload,this.onload=')||!body.includes('.sent=performance.now()'))return;
    proto.send=new Proxy(proto.send,{apply:send});
    attached=true;
  }catch{}
}
function scriptEvent(e) {
  if(e.target?.id!=='gbf-zh-295'||e.target.tagName!=='SCRIPT')return;
  if(e.type==='error'){zhFailed=true;return;}
  zhLoaded=now();
  attach();
}
function observe(type,receive) {
  try{
    if(!PerformanceObserver.supportedEntryTypes?.includes(type))return false;
    const watcher=new PerformanceObserver(list=>{
      if(document.hidden)return;
      for(const e of list.getEntries())if(e.startTime>=epoch)receive(e);
    });
    watcher.observe({type});
    return true;
  }catch{return false;}
}
function scripts(entry) {
  const src=document.getElementById('gbf-zh-295')?.src;
  if(!src)return;
  for(const s of entry.scripts||[]){
    if(s.sourceURL===src&&Number.isFinite(s.duration))add(stats.script,s.duration);
  }
}
const tasks=observe('longtask',e=>add(stats.tasks,e.duration));
const attribution=observe('long-animation-frame',scripts);
document.addEventListener('load',scriptEvent,true);
document.addEventListener('error',scriptEvent,true);
document.addEventListener('DOMContentLoaded',attach,{once:true});
function healthRows() {
  const rows=['前台帧间隔 · 操作期间 '+stats.frames+' 帧',
    '≥'+frameGap+' ms '+stats.gap.n+' 次 · 最长 '+ms(stats.gap.n?stats.gap.max:null),
    '主线程长任务 '+(tasks?stats.tasks.n+' 次 · 累计 '+ms(stats.tasks.sum):'不支持，参考帧间隔')];
  if(!document.getElementById('gbf-zh-295'))return rows.concat('汉化未注入');
  rows.push('汉化脚本加载完成时刻 '+(zhFailed?'失败':ms(zhLoaded)),
    '汉化 XHR 交回 '+(attached?stats.zh.total.n+' 次 · 均/慢 '+average(stats.zh.total):'未接入'),
    ...(attached?stats.zh.rows():[]),
    '含异步等待，仅统计带回调的接口',
    '长帧中汉化脚本 '+(attribution?stats.script.n+' 段 · '+ms(stats.script.sum):'浏览器未提供执行归因'));
  return rows;
}
document.addEventListener('pointerup',click,{capture:true,passive:true});
document.addEventListener('click',click,true);
window.addEventListener('hashchange',navigate,true);
window.addEventListener('pagehide',interrupt);
document.addEventListener('visibilitychange',()=>{if(document.hidden)interrupt();});
function received(e){
  if(!attached||e?.type!=='load'||document.hidden)return;
  // 捕获监听与 onload 在不同内核的先后顺序可能不同，两个入口共用同一份计时。
  if(!loads.has(e))loads.set(e,stats.zh.mark());
  return loads.get(e);
}
const monitorPanel={request,begin,reset,received,translation,rows:()=>[...actionRows(),...healthRows(),...waterfall()]};
