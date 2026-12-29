function newSpeed() {
  return {read:[0,0], fetch:[0,0], api:[0,0], memory:0, slow:0, reuse:0, expired:0};
}
let speed = newSpeed(), baseline = [0,0,0], comparison = false;
let estimate = '未报告', protection = '未报告', view = 0;
function elapsed(row, start) {
  row[0]++;
  row[1] = Math.max(row[1], Math.round(performance.now() - start));
  update();
}
function volume(value) {
  if (!Number.isFinite(value)) return '未知';
  if (value >= mb*1024) return (value/mb/1024).toFixed(2) + ' GiB';
  if (value < mb) return (value/1024).toFixed(1) + ' KiB';
  return (value/mb).toFixed(2) + ' MiB';
}
async function storageInfo() {
  flush();
  refreshUsage();
  try {
    const data = await navigator.storage.estimate();
    estimate = volume(data.usage) + ' / ' + volume(data.quota);
  } catch { estimate = '未报告'; }
  try { protection = await navigator.storage.persisted() ? '已开启' : '未开启'; }
  catch { protection = '未报告'; }
  update();
}
function overview() {
  return [
    '普通图片 / 动画贴图',
    '本页命中  ' + hits.join(' / '), '来自旧页面  ' + old.join(' / '),
    '本页写入  ' + saves.join(' / '), '资源记录  ' + seen.join(' / '),
    '接管 模板 ' + routed[0] + ' · 背景 ' + routed[1],
    '背景简写 ' + cssStats.short + ' · 补期限写入 ' + cssStats.fallback,
    '样式表 识别/本地就绪/新存/失败',
    [cssStats.rules,cssStats.prepared,cssStats.stored,cssStats.failed].join(' / '),
    'CSS 跳过 ' + cssStats.skip + ' · 待处理 ' + cssStats.left,
    '浏览器图片 本地/联网/未知', delivery.join(' / '),
    '未命中 ' + misses + ' · 跳过 ' + skips + ' · 异常 ' + faults,
    '已存 ' + volume(usage.bytes) + ' / 1 GiB'
  ];
}
function storageRows() {
  return [
    'B3 图片  ' + volume(usage.bytes) + ' / 1 GiB',
    '文件  ' + usage.count + ' / 20000',
    '累计复用  ' + usage.hits + ' 次',
    '复用图量（节流上限） ' + volume(usage.reused),
    '累计淘汰  ' + usage.evicted + ' 项',
    '本页热缓存  ' + volume(hotSize) + ' / 32 MiB',
    '站点占用 / 估算配额', estimate,
    '站点持久保护  ' + protection,
    '普通图 ≤7 天 · 版本图 ≤30 天',
    '受响应期限和系统可用空间限制'
  ];
}
function timingRow(label, pair) {
  return label + ' ' + pair[0] + ' 次 · 最慢 ' + (pair[0] ? pair[1] + ' ms' : '—');
}
function speedRows() {
  const paint = performance.getEntriesByName('first-contentful-paint','paint')[0];
  return [
    comparison ? '从开始对比起' : '本页至今',
    '本页浮标恢复 ' + repairs + ' 次',
    'B3 复用 ' + speed.reuse + ' · 其中内存 ' + speed.memory,
    '读到过期 ' + speed.expired + ' · 等待超时 ' + speed.slow,
    timingRow('读库', speed.read), timingRow('取图', speed.fetch),
    timingRow('同源 XHR/Fetch',speed.api),
    '整页首次绘制 ' + (paint ? Math.round(paint.startTime)+' ms' : '未报告'),
    '浏览器普通图 本地/联网/未知',
    delivery.map((value,i) => value - baseline[i]).join(' / '),
    '取图可能由浏览器缓存提供',
    '—— 本页累计 ——',
    (mob ? 'Mobage' : 'GBF') + ' · IMG 元素 ' + document.images.length + ' · 子框架 ' + frames.length,
    '未匹配图片 ' + (Array.from(outside, ([k,n]) => k + ' ' + n).join(' / ') || '0'),
    'IMG / CSS / Fetch / 其他', sources.join(' / '), diagnostic()
  ];
}
function button(label, fn) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.onclick = fn;
  return b;
}
function actions(details) {
  const persist = button('申请持久保护',async () => {
    if (!confirm('申请保护整个游戏站点的数据？即使退出测试也可能保留此权限。')) return;
    try { protection = await navigator.storage.persist() ? '已开启' : '未获准'; }
    catch { protection = '不可用'; }
    update();
  });
  const pause = button('暂停 B3', () => {
    bypass = !bypass;
    if (bypass) releaseCss();
    pause.textContent = bypass ? '继续 B3' : '暂停 B3'; update();
  });
  const purge = button('清空 B3', () => {
    if (confirm('清除 0.3 系列本地图片和累计统计？建议先关闭其他游戏标签。')) { releaseCss(); clear(); }
  });
  const tidy = button('清过期', () => { cleanup(); storageInfo(); });
  const compare = button('开始对比', () => {
    speed = newSpeed();
    baseline = delivery.slice();
    comparison = true;
    details.hidden = true;
    update();
  });
  const fill = button('补齐 CSS', () => fillCss());
  details.append(fill, pause, purge, tidy, persist, compare, button('收起', () => { details.hidden = true; }));
  return () => {
    fill.hidden = view !== 0;
    fill.disabled = bypass || !db || writeBlocked || cssStats.rules <= cssStats.prepared;
    purge.hidden = tidy.hidden = view !== 1;
    persist.hidden = view !== 1 || !navigator.storage?.persist || protection === '已开启';
    compare.hidden = view !== 2;
  };
}
function panelTitle() {
  const status = writeBlocked ? '空间不足，暂停写入' : state;
  return '0.3.7 GBF_MODE · ' + (bypass ? '暂停' : status);
}
function reportText() {
  return [
    'GBF B3 ' + panelTitle(),
    '', '【概览】', ...overview(),
    '', '【存储】', ...storageRows(),
    '', '【诊断】', ...speedRows()
  ].join(String.fromCharCode(10));
}
function addCopy(nav) {
  const manual = document.createElement('textarea');
  manual.readOnly = true;
  manual.rows = 4;
  manual.setAttribute('aria-label','全部统计，长按复制');
  manual.style.cssText = 'width:100%;box-sizing:border-box;font:16px/1.4 system-ui;user-select:text;-webkit-user-select:text';
  manual.onclick = () => manual.select();
  const hint = document.createElement('small');
  hint.textContent = '请长按下方文字，全选后复制';
  let timer;
  function reset() {
    clearTimeout(timer);
    manual.hidden = hint.hidden = true;
    manual.value = '';
    copy.textContent = '复制全部';
  }
  const copy = button('复制全部', async () => {
    reset();
    const report = reportText();
    copy.disabled = true;
    try {
      await navigator.clipboard.writeText(report);
      copy.textContent = '已复制';
      timer = setTimeout(reset, 1800);
    } catch {
      manual.value = report;
      hint.hidden = manual.hidden = false;
      manual.focus();
      manual.select();
      manual.setSelectionRange(0,report.length);
    } finally { copy.disabled = false; }
  });
  copy.style.cssText = 'float:right;background:#216e65;margin-right:0';
  hint.style.cssText = 'clear:both;font-size:12px';
  nav.append(copy,document.createElement('br'),hint,manual);
  reset();
  return reset;
}
let repairs = 0;
function keepPanel(box) {
  const root = document.documentElement, css = box.style.cssText;
  let quota = 4, last = 0;
  function mount() {
    if (document.hidden) return;
    const changed = box.style.cssText !== css;
    if (box.parentNode === root && !box.hidden && !changed) return;
    const now = Date.now();
    if (now - last > 1000) quota = 4;
    last = now;
    if (quota <= 0) return;
    quota--;
    repairs++;
    if (changed) box.style.cssText = css;
    box.hidden = false;
    if (box.parentNode !== root) root.append(box);
  }
  function resume() {
    quota = 4;
    mount();
  }
  root.append(box);
  const guard = new MutationObserver(mount);
  guard.observe(root,{childList:true});
  guard.observe(box,{attributeFilter:['style','hidden']});
  for (const type of ['pageshow','hashchange','popstate','visibilitychange']) {
    window.addEventListener(type,resume,true);
  }
}
function panel() {
  /* panel option */
  const box = document.createElement('div');
  box.id = 'gbf-cache-beta';
  box.style.cssText = 'all:initial;display:block!important;visibility:visible!important;position:fixed;right:5px;top:16%;z-index:2147483647';
  const shadow = box.attachShadow({mode:'open'});
  const style = document.createElement('style');
  style.textContent = 'button,section{font:13px/1.55 system-ui;color:white;background:#153553f5;padding:6px 8px;border:0;border-radius:10px}section{margin-top:4px;width:min(245px,83vw);max-height:62vh;overflow:auto;overscroll-behavior:contain;white-space:pre-line}button{cursor:pointer}section button{background:#326183;margin:4px 4px 4px 0;padding:5px 7px}button.active{background:#56d9c1;color:#102b3d}nav{position:sticky;top:-6px;background:#153553}';
  const details = document.createElement('section');
  const text = document.createElement('div');
  const nav = document.createElement('nav');
  details.hidden = true;
  const tab = button('', () => {
    details.hidden = !details.hidden;
    resetCopy();
    if (!details.hidden) storageInfo();
    update();
  });
  const tabs = ['概览','存储','诊断'].map((label,i) => button(label, () => {
    view = i;
    resetCopy();
    details.scrollTop = 0;
    if (view === 1) storageInfo();
    update();
  }));
  nav.append(...tabs);
  const resetCopy = addCopy(nav);
  details.append(nav,text);
  const sync = actions(details);
  shadow.append(style, tab, details);
  keepPanel(box);
  update = () => {
    const label = '图 ' + hits[0] + ' · 动 ' + hits[1];
    if (tab.textContent !== label) tab.textContent = label;
    if (details.hidden) return;
    tabs.forEach((b,i) => b.className = i === view ? 'active' : '');
    sync();
    text.textContent = [panelTitle(), ...[overview,storageRows,speedRows][view]()].join(String.fromCharCode(10));
  };
  update();
}
