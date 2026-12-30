// 只保留统计值和粗分类，不记录链接、查询串、请求内容或响应内容。
let recent = [], live = [], fadeTimer, warnEnd=0, dangerEnd=0;
const clock=()=>globalThis.performance?.now?.()??Date.now();
const typical=s=>{
  const values=s.map(x=>x.ms).sort((a,b)=>a-b);
  const n=values.length;
  return Math.round((values[n>>1]+values[(n-1)>>1])/2);
};
function gameType(path) {
  if (/ability|skill/i.test(path)) return '技能';
  if (/assist|rescue/i.test(path)) return '救援';
  if (/raid|battle|attack|summon/i.test(path)) return '战斗';
  return '其他';
}
function apiPath(e) {
  if (!['fetch','xmlhttprequest'].includes(e.initiatorType)) return;
  if (!e.name.startsWith(location.origin + '/')) return;
  const path = new URL(e.name).pathname;
  if (/^\/(?:assets(?:_en)?|css|js|img|sound|fonts?)\/|\.(?:m?js|map|css|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|mp[34]|m4a|wav|ogg|webm|wasm)$/i.test(path)) return;
  return path;
}
function phases(e) {
  const {requestStart:a,responseStart:b,responseEnd:c}=e;
  if(!(a>0&&b>=a&&c>=b&&Number.isFinite(c)))return '分段耗时不可见';
  return '请求至首字节 '+Math.round(b-a)+' ms · 接收 '+Math.round(c-b)+' ms';
}
function ignoreTiming(e) {
  if (e.responseStatus === 0 || e.responseStatus >= 400 || e.deliveryType === 'cache') return true;
  return e.transferSize === 0 && (e.encodedBodySize || e.decodedBodySize);
}
function requestTiming(e) {
  const path = apiPath(e);
  if (!path || !Number.isFinite(e.duration) || e.duration <= 0) return;
  if (ignoreTiming(e)) return;
  const ms = Math.max(1, Math.round(e.duration));
  speed.api[0]++;
  speed.api[1] = Math.max(speed.api[1],ms);
  recent.push({ms,type:gameType(path),phases:phases(e)});
  if (recent.length > 20) recent.shift();
  addLive(e,ms);
  return true;
}
function addLive(e,ms) {
  const time=clock();
  const end=e.responseEnd>0 && e.responseEnd<=time?e.responseEnd:time;
  if (ms>=800) warnEnd=Math.max(warnEnd,end+8000);
  if (ms>=1500) dangerEnd=Math.max(dangerEnd,end+8000);
  live.push({ms,until:end+30000});
  live.sort((a,b)=>a.until-b.until);
  if (live.length>5) live.shift();
  expire();
}
function expire() {
  clearTimeout(fadeTimer);
  const t=clock();
  live=live.filter(e=>e.until>t);
  if (!live.length) return;
  const stop=dangerEnd>t?dangerEnd:warnEnd>t?warnEnd:Infinity;
  fadeTimer=setTimeout(()=>{expire();update();},Math.ceil(Math.min(stop,live[0].until)-t));
}
function resetTiming() {
  recent = [];
  live = [];
  warnEnd=dangerEnd=0;
  clearTimeout(fadeTimer);
}
function latencyLabel() {
  if (!live.length) return ' · —';
  const t=clock();
  const alert=dangerEnd>t?'很慢 · ':warnEnd>t?'偏慢 · ':'';
  return ' · '+alert+'近'+live.length+'次中位 '+typical(live)+'ms';
}
// 同一批合格的请求样本，只保存分类与数字，不保存路径。
function slowRows() {
  const slow=recent.filter(e=>e.ms>=800);
  const worst=recent.reduce((a,b)=>b.ms>a.ms?b:a);
  function ratio(type) {
    const n=recent.filter(e=>e.type===type).length;
    const count=slow.filter(e=>e.type===type).length;
    return type+' '+count+'/'+n;
  }
  return [
    '≥800 ms '+slow.length+'/'+recent.length+' · ≥1500 ms '+slow.filter(e=>e.ms>=1500).length,
    '慢请求 / 样本（最近 20 次内）',
    ratio('技能')+' · '+ratio('救援'),ratio('战斗')+' · '+ratio('其他'),
    '最慢分类 '+worst.type+' · '+worst.phases
  ];
}
function milestone(value) {
  return Number.isFinite(value)&&value>0 ? Math.round(value)+' ms':'—';
}
function paintGap(end,paint) {
  if(!(end>0 && paint>0))return '文档接收完至首绘 —';
  if(paint<end)return '首绘早于文档接收完';
  return '文档接收完至首绘 '+Math.round(paint-end)+' ms';
}
function navigationRows() {
  const unknown=['导航分段未报告'];
  if(typeof performance==='undefined')return unknown;
  try {
    const nav=performance.getEntriesByType?.('navigation')?.[0];
    if(!nav)return unknown;
    const fcp=performance.getEntriesByName?.('first-contentful-paint','paint')?.[0]?.startTime;
    return [
      '首屏 · 整页导航（不含页内切换）',
      '请求前 '+milestone(nav.requestStart),phases(nav),
      paintGap(nav.responseEnd,fcp),
      '可交互 '+milestone(nav.domInteractive)+' · DOM 就绪 '+milestone(nav.domContentLoadedEventEnd),
      '加载事件结束 '+milestone(nav.loadEventEnd),
      '里程碑从导航开始计时，阶段可重叠'
    ];
  } catch {return unknown;}
}
function latencyRows() {
  const n = recent.length;
  if (!n) return ['等待游戏接口请求',...navigationRows()];
  const last = recent[n-1];
  const sorted = recent.map(x=>x.ms).sort((a,b)=>a-b);
  const median = typical(recent);
  return [
    '上次 ' + last.type + ' ' + last.ms + ' ms',
    last.phases,
    '浮窗显示近 30 秒最后 5 次的中位数',
    '慢请求提示 8 秒 · 黄 ≥800 ms · 红 ≥1500 ms',
    '最近 ' + n + ' 次 · 中位 ' + median + ' ms',
    '最慢 ' + sorted[n-1] + ' ms · 含传输时间',
    ...slowRows(),'按接口路径分类 · 缓存可能影响耗时',
    ...navigationRows()
  ];
}
