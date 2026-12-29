(() => {
  'use strict';
  if (window !== window.top || window.__gbfImagesBeta) return;
  window.__gbfImagesBeta = true;
  const name = 'gbf-images-beta-v2';
  const mob = GBF_MOBAGE_ORIGIN;
  const cdn = GBF_ASSET_ORIGIN;
  const outside = new Map();
  function assetSite(u) {
    if (u.origin === location.origin) return '同站';
    return /^(?:prd-game-[a-z0-9-]{1,24}[.]akamaized[.]net|game-a[0-9]*[.]granbluefantasy[.]jp|gbf[.]game[.]mbga[.]jp)$/.test(u.hostname) ? u.hostname : '其他';
  }
  function excluded(e) {
    if (e.initiatorType !== 'img' && !/[.](?:png|jpe?g|webp|gif|avif)(?:[?#]|$)/i.test(e.name)) return;
    let u;
    try { u = new URL(e.name); } catch { return; }
    const site = assetSite(u);
    const type = /^[/]assets(?:_en)?[/]/.test(u.pathname) ? ' 素材' : ' 其他路径';
    const k = site + type;
    if (outside.size < 6 || outside.has(k)) outside.set(k, (outside.get(k) || 0) + 1);
  }
  const format = /^image[/](?:png|jpeg|webp)$/i;
  const mb = 1024 * 1024;
  const limit = 1024 * mb;
  const page = crypto.randomUUID ? crypto.randomUUID() : String(Math.random());
  const hits = [0, 0], old = [0, 0], saves = [0, 0], seen = [0, 0];
  const routed = [0, 0], sources = [0, 0, 0, 0];
  const cssStats = {short:0, rules:0, prepared:0, stored:0, failed:0, fallback:0, left:0, skip:0};
  /* metrics */
  /* sheets */
  /* markup */
  const current = new WeakMap(), pending = new Map();
  const img = HTMLImageElement.prototype;
  const native = Object.getOwnPropertyDescriptor(img, 'src');
  const complete = Object.getOwnPropertyDescriptor(img, 'complete');
  const set = img.setAttribute, remove = img.removeAttribute;
  let db, generation = 0, misses = 0, skips = 0, faults = 0;
  let state = '启动中', update = () => {}, bypass = false;
  let finishOpen;
  const ready = new Promise(resolve => { finishOpen = resolve; });
  function active() { return !bypass && (db || state === '启动中'); }
  /* store */
  async function download(key, sheet = false) {
    const start = performance.now();
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 5000);
    try {
      const res = await fetch(key, { credentials:'omit', priority:sheet?'low':'auto', redirect:'error', referrerPolicy:'no-referrer', signal:abort.signal });
      if (res.status !== 200 || !format.test(res.headers.get('Content-Type')?.split(';')[0])) return null;
      const rules = policy(res.headers, Date.now(), key);
      const blob = await res.blob();
      return { blob, ...rules, page, fresh: true };
    } finally { clearTimeout(timer); if (!sheet) elapsed(speed.fetch, start); }
  }
  async function lookup(key, kind) {
    const id = generation;
    if (!db) await ready;
    if (!db || bypass || id !== generation) return null;
    const entry = await read(key);
    if (id !== generation) return null;
    if (usable(entry)) {
      remember(key, entry);
      return { blob: entry.blob, previous: entry.page !== page, expiry: entry.expiry, id, memory:entry.memory };
    }
    if (entry && entry.expiry <= Date.now()) speed.expired++;
    return obtain(key, kind, id);
  }
  function usable(entry) {
    return entry && entry.expiry > Date.now() && entry.blob instanceof Blob && format.test(entry.blob.type);
  }
  function recordReuse(result, key) {
    if (result.fresh || result.counted || result.id !== generation) return;
    result.counted = true;
    touch(key, result.blob.size);
    speed.reuse++;
    if (result.memory) speed.memory++;
  }
  async function obtain(key, kind, id) {
    misses++;
    const result = await download(key);
    if (!result || id !== generation) return result;
    const { blob, expiry } = result;
    const reason = skipReason(result, Date.now());
    if (reason) { skips++; skipped[reason]++; update(); return result; }
    const record = { blob, expiry, page, fallback:!!result.fallback };
    remember(key, record);
    try { save(key, record, kind); } catch { faults++; }
    return result;
  }
  function shared(key, kind) {
    if (pending.has(key)) return pending.get(key);
    const task = lookup(key, kind).finally(() => { if (pending.get(key) === task) pending.delete(key); });
    pending.set(key, task);
    return task;
  }
  function target(value) {
    if (typeof value !== 'string' || value.length > 512 || !value.includes('assets')) return null;
    let url;
    try { url = new URL(value, document.baseURI); } catch { return null; }
    if (url.origin !== cdn && !(mob && url.origin === location.origin)) return null;
    if (url.hash || url.username || url.password) return null;
    if (!/^[/]assets(?:_en)?[/](?:[0-9]+[/])?img[/](?:sp|sprite)[/][a-z0-9_./-]+[.](?:png|jpe?g|webp)$/i.test(url.pathname)) return null;
    if (url.search && !/^[?](?:(?:v|ver|version|t|_)=)?[0-9a-f.-]{1,48}$/i.test(url.search)) return null;
    return { key:url.href, kind: url.pathname.includes('/sp/cjs/') ? 1 : 0 };
  }
  function cancel(el) {
    const job = current.get(el);
    current.delete(el);
    if (job && job.dispose) job.dispose();
  }
  function show(el, job, result) {
    const link = URL.createObjectURL(result.blob);
    function dispose() {
      el.removeEventListener('load', loaded);
      el.removeEventListener('error', rejected, true);
      URL.revokeObjectURL(link);
      job.dispose = null;
    }
    function loaded() {
      if (el.currentSrc && el.currentSrc !== link) return;
      dispose();
      recordReuse(result, job.key);
      if (!result.fresh) hits[job.kind]++;
      if (result.previous) old[job.kind]++;
      update();
    }
    function rejected(event) {
      dispose();
      event.stopImmediatePropagation();
      current.delete(el);
      faults++;
      native.set.call(el, job.value);
      update();
    }
    job.dispose = dispose;
    job.ready = true;
    el.addEventListener('load', loaded);
    el.addEventListener('error', rejected, true);
    native.set.call(el, link);
  }
  function assign(el, value) {
    cancel(el);
    const item = target(value);
    if (!item || !active() || el.srcset || el.crossOrigin === 'use-credentials') return false;
    const job = { ...item, value };
    current.set(el, job);
    shared(job.key, job.kind).then(result => {
      if (current.get(el) !== job) return;
      if (!result) throw Error();
      show(el, job, result);
    }).catch(() => {
      if (current.get(el) !== job) return;
      cancel(el);
      faults++;
      update();
      native.set.call(el, value);
    });
    return true;
  }
  function hook() {
    if (complete?.configurable) Object.defineProperty(img, 'complete', {
      ...complete,
      get() {
        const job = current.get(this);
        return job && !job.ready ? false : complete.get.call(this);
      }
    });
    Object.defineProperty(img, 'src', {
      ...native,
      get() { return current.get(this)?.key || native.get.call(this); },
      set(v) { if (!assign(this, v)) native.set.call(this, v); }
    });
    img.setAttribute = function(k, v) {
      if (String(k).toLowerCase() === 'src' && assign(this, v)) return;
      return set.call(this, k, v);
    };
    img.removeAttribute = function(k) {
      if (String(k).toLowerCase() === 'src') cancel(this);
      return remove.call(this, k);
    };
  }
  function requestTiming(e) {
    if (!e.name.startsWith(location.origin + '/')) return;
    if (!['fetch','xmlhttprequest'].includes(e.initiatorType)) return;
    speed.api[0]++;
    speed.api[1] = Math.max(speed.api[1],Math.round(e.duration));
  }
  function observe() {
    if (!window.PerformanceObserver) return;
    const watcher = new PerformanceObserver(list => {
      for (const e of list.getEntries()) {
        const asset = target(e.name);
        if (!asset) { requestTiming(e); excluded(e); continue; }
        seen[asset.kind]++;
        if (asset.kind) continue;
        const source = ({img:0,css:1,fetch:2})[e.initiatorType] ?? 3;
        sources[source]++;
        if (source === 1) noteCss(asset.key);
        observeImage(e);
      }
      update();
    });
    watcher.observe({ type: 'resource', buffered:true });
  }
  /* panel */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel, { once:true });
  else panel();
  try { open(); hook(); } catch { state = '功能受限'; finishOpen(); faults++; }
  try { hookMarkup(); } catch { faults++; }
  try { observe(); } catch { faults++; }
})();
