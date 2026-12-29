let noteCss = () => {}, releaseCss = () => {}, fillCss = () => {};
function hookStyleSheets(api) {
  const groups = new Map(), observed = new Set(), activeLinks = new Map();
  const queue = new Set();
  let busy = false, requested = 0, used = 0, epoch = 0, full = false;
  let loading;
  function isKnown(link) {
    return link instanceof HTMLLinkElement && link.rel === 'stylesheet' &&
      link.href.startsWith(cdn + '/') &&
      /^[/]assets(?:_en)?[/][0-9]+[/]css[/]common[/]index[.]css$/.test(new URL(link.href).pathname);
  }
  function indexRule(rule) {
    if (rule.type !== 1 || !rule.style) return;
    const style = rule.style;
    const original = api.get.call(style,'background-image');
    const item = api.cssUrl(original);
    if (!item || item.kind || style.getPropertyPriority('background-image')) return;
    if (!groups.has(item.key)) groups.set(item.key, []);
    groups.get(item.key).push({style,original});
  }
  function install(link) {
    if (!isKnown(link) || !link.sheet || groups.size || bypass) return;
    try {
      for (const rule of link.sheet.cssRules) indexRule(rule);
      cssStats.rules = groups.size;
      const keys = groups.keys();
      loading = Promise.all([prepare(keys),prepare(keys)]);
      for (const key of observed) schedule(key);
      update();
    } catch { failed(); }
  }
  function failed() { cssStats.failed++; update(); }
  async function prepare(keys) {
    const id = epoch;
    for (const key of keys) {
      if (id !== epoch || bypass || used >= 8 * mb) return;
      try { await fromLocal(key); } catch { failed(); }
    }
  }
  function fallback(event) {
    const link = event.target;
    if (!isKnown(link) || !link.hasAttribute('data-gbf-sheet')) return;
    const normal = link.cloneNode(false);
    normal.removeAttribute('crossorigin');
    normal.removeAttribute('data-gbf-sheet');
    link.replaceWith(normal);
    failed();
  }
  function restore(key) {
    const item = activeLinks.get(key);
    if (!item) return;
    clearTimeout(item.timer);
    for (const row of groups.get(key)) {
      if (api.get.call(row.style,'background-image') === item.style) {
        api.write.call(row.style,'background-image',row.original);
      }
    }
    URL.revokeObjectURL(item.link);
    used -= item.size;
    activeLinks.delete(key);
    cssStats.prepared = activeLinks.size;
    update();
  }
  function apply(key, entry, link) {
    const style = 'url("' + link + '")';
    let applied = false;
    for (const row of groups.get(key)) {
      if (api.get.call(row.style,'background-image') !== row.original) continue;
      api.write.call(row.style,'background-image',style);
      applied = true;
    }
    if (!applied) { URL.revokeObjectURL(link); return; }
    used += entry.blob.size;
    const timer = setTimeout(() => restore(key), Math.min(entry.expiry - Date.now(), 2147483647));
    activeLinks.set(key,{link,style,timer,size:entry.blob.size});
    cssStats.prepared = activeLinks.size;
    update();
  }
  async function fromLocal(key) {
    const id = epoch;
    if (!db) await ready;
    if (!db || bypass || id !== epoch) return;
    const q = db.transaction('pictures').objectStore('pictures').get(key);
    const entry = await new Promise(resolve => {
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => resolve(null);
    });
    if (usable(entry)) await bindImage(key, entry, id);
  }
  async function bindImage(key, entry, id) {
    if (used + entry.blob.size > 8 * mb || activeLinks.has(key)) return;
    const link = await api.picture(entry);
    if (bypass || id !== epoch || !usable(entry) || used + entry.blob.size > 8 * mb) {
      URL.revokeObjectURL(link);
      return;
    }
    apply(key,entry,link);
  }
  function schedule(key) {
    if (!groups.has(key) || bypass || activeLinks.has(key)) return;
    queue.add(key);
    cssStats.left = queue.size;
    wake();
  }
  function wake() {
    if (busy || !queue.size || document.hidden) return;
    busy = true;
    setTimeout(next,full ? 0 : 1100);
  }
  async function copyUsed(key,id) {
    if (activeLinks.has(key) || id !== epoch || bypass || !db) return;
    const cached = await (pending.get(key) || hot.get(key));
    if (usable(cached)) return bindImage(key,cached,id);
    if (id !== epoch || writeBlocked || used >= 8 * mb) return;
    if (requested >= (full ? 40 : 16) || (!full && navigator.connection?.saveData)) return;
    requested++;
    const result = await download(key,true);
    if (id !== epoch || bypass) return;
    if (!result) { failed(); return; }
    if (skipReason(result,Date.now())) { cssStats.skip++; return; }
    const entry = {blob:result.blob,expiry:result.expiry,page,sheet:true,fallback:!!result.fallback};
    await bindImage(key,entry,id);
    if (id === epoch && activeLinks.has(key)) save(key,entry,0);
  }
  async function next() {
    await loading;
    if (!queue.size || document.hidden) { busy = false; return; }
    const key = queue.values().next().value;
    try { await copyUsed(key,epoch); } catch { failed(); }
    queue.delete(key);
    cssStats.left = queue.size;
    update();
    setTimeout(next,100);
  }
  noteCss = key => {
    if (bypass || observed.has(key) || observed.size >= 256) return;
    observed.add(key);
    schedule(key);
  };
  fillCss = () => {
    full = true;
    for (const key of groups.keys()) schedule(key);
    update();
  };
  releaseCss = () => {
    epoch++;
    full = false;
    queue.clear();
    observed.clear();
    cssStats.left = 0;
    for (const key of activeLinks.keys()) restore(key);
  };
  document.addEventListener('visibilitychange',wake);
  document.addEventListener('load', event => install(event.target), true);
  document.addEventListener('error', fallback, true);
}
