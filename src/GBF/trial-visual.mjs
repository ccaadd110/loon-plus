export function visuals(src,patch) {
  const swap=(from,to)=>{src=patch(src,from,to)}
  swap("  const complete = Object", "  const visual=window.__gbfDisplay5?.(native,trimHot,cool); delete window.__gbfDisplay5;\n  const complete = Object")
  swap("    current.delete(el);\n    if (job","    current.delete(el);\n    if(job)visual?.reveal(el);\n    if (job")
  swap("    current.set(el, job);","    current.set(el, job);\n    visual?.mark(el);")
  swap("    const link = URL.createObjectURL(result.blob);\n    function dispose()",
    "    const valid=()=>current.get(el)===job;\n"+
    "    const link = visual ? await visual.decoded(result,false,{priority:job.kind?2:1,valid}) : URL.createObjectURL(result.blob);\n"+
    "    if(!link){visual.retry(()=>{if(valid()&&!assign(el,job.value))native.set.call(el,job.value)});return;}\n"+
    "    function release(broken){if(visual)visual.release(link,broken);else URL.revokeObjectURL(link);}\n"+
    "    if(current.get(el)!==job){release();return;}\n    function dispose(broken)")
  swap('      URL.revokeObjectURL(link);\n      job.dispose', '      release(broken);\n      job.dispose')
  swap('      dispose();\n      event.stopImmediatePropagation()', '      dispose(true);\n      event.stopImmediatePropagation()')
  swap('  function show(el, job, result)', '  async function show(el, job, result)')
  swap('      show(el, job, result);','      return show(el, job, result);')
  swap('      job.dispose = null;', '      visual?.reveal(el); job.dispose = null;')
  swap('  function picture(result) {','  function picture(result) {\n    if(visual)return visual.decoded(result,true);')
  swap('    const job = { ...item, value };','    const job = { ...item, value, gen:generation };')
  swap('    native.set.call(el, link);','    const assigned=performance.now();native.set.call(el, link);')
  swap('      recordReuse(result, job.key);',"      if(job.gen!==generation)return;visual?.track('IMG 赋值至载入',assigned);visual?.frame();visual?.seen(job);recordReuse(result, job.key);")
  swap('      recordReuse(result.source, item.key);','      visual?.seen(item);recordReuse(result.source, item.key);')
  swap("    if (cached && cached.id === generation && cached.expiry > Date.now()) {",
    "    if (cached && cached.id === generation && cached.expiry > Date.now()) {visual?.seen(item);")
  swap("    const label = '图 ' + hits[0] + ' · 动 ' + hits[1]", "    const label = '图 ' + count(0) + ' · 动 ' + count(1)")
  swap('function overview() {','function count(k){return visual?.count(k)??hits[k]}\nfunction overview() {')
  swap("    '普通图片 / 动画贴图',","    '普通图片 / 动画贴图','本页独立网址  '+count(0)+' / '+count(1),")
  swap("  hits.fill(0);","  visual?.clear();hits.fill(0);")
  swap('  const size = entry.blob.size;\n  if (hot.has(key))','  if(document.hidden||bypass)return;\n  const size = entry.blob.size;\n  if (hot.has(key))')
  swap('  while (hotSize > 32 * mb || hot.size > 256) {',
    '  trimHot();\n}\nfunction trimHot(){\n  while (hotSize > 32 * mb - (visual?.used()||0) || hot.size > 256) {')
  swap("    '本页热缓存  ' + volume(hotSize)", "    '热图与解码池估算  ' + volume(hotSize+(visual?.used()||0))")
  swap("window.addEventListener('pagehide', flush);",
    "function cool(){hot.clear();hotSize=0;runtime?.clear()}\nwindow.addEventListener('pagehide',flush);")
  swap('if (bypass) releaseCss();','if (bypass){releaseCss();visual?.clearSurfaces();cool()}')
  swap('      const blob = await res.blob();',"      const blob = await res.blob();visual?.track('取图含传输',start);")
  swap('    ...latencyRows(),','    ...latencyRows(),...(visual?.rows()||[]),...(runtime?.rows()||[]),')
  swap('    resetTiming();','    resetTiming();visual?.reset();')
  swap("    const token = 'var(--gbf-loading-' + (++serial) + ')';",
    "    const prev=get.call(style,'background-image');\n    const token='var(--gbf-loading-'+(++serial)+(prev.toLowerCase().startsWith('url(')?', '+prev:'')+')';")
  swap("let quota = 4, last = 0;", "let quota = 4, last = 0, retry;")
  swap("if (quota <= 0) return;", "if(quota<=0){clearTimeout(retry);retry=setTimeout(resume,1100);return;}")
  swap("    quota = 4;\n    mount();","    clearTimeout(retry);quota = 4;\n    mount();")
  swap("  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', panel, { once:true });\n  else panel();",
    "  let mounted=false;function ensurePanel(){if(!mounted&&document.documentElement){panel();mounted=true;}}\n"+
    "  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ensurePanel,{once:true});else ensurePanel();\n"+
    "  window.addEventListener('pageshow',ensurePanel,{once:true});")
  return src
}
