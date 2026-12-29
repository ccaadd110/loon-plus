// 在主程序和修复模块间只传递已存在的 B3 入口。
export function repairs(src,patch){
  const swap=(from,to)=>{src=patch(src,from,to)}
  swap("  const set = img.setAttribute, remove = img.removeAttribute;",
    "  const set = img.setAttribute, remove = img.removeAttribute;\n"+
    "  const fix=window.__gbfRepair4?.({current,assign,target,native,update:()=>update()});delete window.__gbfRepair4;")
  swap('  function hook() {','  function hook() {\n    fix?.install();')
  swap('    current.delete(el);\n    if(job)','    current.delete(el);fix?.forget(el);\n    if(job)')
  swap('  function assign(el, value) {\n    cancel(el);',
    '  function assign(el,value,repair=false) {\n    cancel(el);\n'+
    '    const original=fix?.resolve(value);if(original){value=original;repair=true;}')
  swap("    const job = { ...item, value, gen:generation };",
    "    const job = { ...item, value, gen:generation,repair };fix?.stamp(el,job);")
  swap('    const assigned=performance.now();native.set.call(el, link);',
    '    fix?.record(link,job.key);const assigned=performance.now();native.set.call(el, link);')
  swap('visual?.frame();visual?.seen(job);','visual?.frame();fix?.loaded(job);visual?.seen(job);')
  swap('      native.set.call(el, job.value);','      if(fix)fix.fallback(el,job.key);else native.set.call(el, job.value);')
  swap('      native.set.call(el, value);\n    });',
    '      if(fix)fix.fallback(el,job.key);else native.set.call(el, value);\n    });')
  swap('    if (value !== output) populate(el);',
    "    if (value !== output) populate(el);\n    if(value.includes('data-b3-src'))fix?.hydrate(el);")
  swap('    if (html !== value) populate(fragment);',
    "    if (html !== value) populate(fragment);\n    if(typeof value==='string'&&value.includes('data-b3-src'))fix?.hydrate(fragment);")
  swap('...latencyRows(),...(visual?.rows()||[]),','...latencyRows(),...(fix?.rows()||[]),...(visual?.rows()||[]),')
  swap('runtime?.resetTransfers();','runtime?.resetTransfers();fix?.reset();')
  return src
}
