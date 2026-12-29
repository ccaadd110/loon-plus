// 按功能替换试验包的片段，正式版不参与变更。构建锚点不唯一时停止。
export function flow(src,patch) {
  const swap=(from,to)=>{src=patch(src,from,to)}
  const section=(start,end,replacement)=>{
    const i=src.indexOf(start),j=src.indexOf(end,i+1)
    if(i<0||j<i)throw Error('找不到片段 '+start)
    swap(src.slice(i,j),replacement)
  }
  swap('  window.__gbfImagesBeta = true;', '  window.__gbfImagesBeta=true;const bootStart=performance.now();')
  swap('  const visual=window.', '  const runtime=window.__gbfRuntime7?.(bootStart);delete window.__gbfRuntime7;\n  const visual=window.')
  swap('  try { observe(); } catch { faults++; }','  try { observe(); } catch { faults++; } runtime?.markInit();')
  swap('if (!asset) { requestTiming(e);','if (!asset) { runtime?.asset(e);requestTiming(e);')
  swap('scheduleRenewal(1200); pool?.schedule();',
    'runtime?.markDb();const upkeep=()=>{if(!bypass&&db){scheduleRenewal(400);pool?.schedule()}};if(runtime)runtime.afterLoad(upkeep);else upkeep();')
  swap('resetTiming();visual?.reset();','resetTiming();visual?.reset();runtime?.resetTransfers();')
  swap(" + ' / 32 MiB',"," + ' / '+(visual?.totalMiB()||32)+' MiB',")
  swap('hotSize > 32 * mb','hotSize > (visual?.totalMiB?.()||32) * mb')
  swap('...duplicateRows()', '...(scanner?.duplicateRows()||[])')
  swap("button('查重',scanImages)", "button('查重',()=>scanner?.scanImages())")
  swap("stopScan(); scan = emptyScan('未开始');", "scanner?.reset();")
  swap("check.hidden = view !== 1;", "check.hidden = view !== 1 || !scanner;")
  swap('scan.running ?', 'scanner?.busy() ?')
  swap('  b.onclick = fn;', '  b.onclick = e=>{const result=fn(e);update(true);return result};')
  swap('  update = () => {\n    const label', '  const paint = () => {\n    const label')
  swap("  };\n  update();\n}\n\n  let mounted", "  };\n  update=runtime?.panel(paint)||paint;\n  document.addEventListener('visibilitychange',()=>{if(!document.hidden)update(true)});\n  update(true);\n}\n  let mounted")
  backgrounds(swap,section)
  share(swap,section)
  return src
}
function backgrounds(swap,section) {
  swap('  const pool = new Map();','')
  swap('  let retained = 0;','')
  swap('    const cached = pool.get(item.key);','    const cached = runtime.get(item.key);')
  section('    if (!result || id !== generation || retained','    return { link, hit:',
    '    if(!result||id!==generation||bypass)return null;\n'+
    '    const link=await picture(result);\n'+
    '    if(!link)return null;\n'+
    '    if(id!==generation||bypass){runtime.release(link);return null;}\n'+
    '    runtime.accept(item.key,{link,expiry:result.expiry,id,size:result.blob.size});\n')
  swap('if (!item || retained >= 16 * mb)', 'if (!item || !runtime)')
  swap('if (!bg || retained >= 16 * mb)', 'if (!bg || !runtime)')
  swap('  visual?.clear();hits.fill(0);','  runtime?.clear();visual?.clear();hits.fill(0);')
  swap("    const link = await api.picture(entry);","    const link = await api.picture(entry);\n    if(!link)return;")
}
function share(swap,section) {
  swap('shared(job.key, job.kind)', 'shared(job.key,job.kind,false,()=>current.get(el)===job)')
  swap('function shared(key, kind)', 'function shared(key,kind,sheet=false,valid)')
  swap('if (pending.has(key)) return pending.get(key);',
    'const prior=pending.get(key);if(prior){runtime?.join(key,sheet?0:kind+1);if(!valid)prior.demand.checks=null;else prior.demand.checks?.push(valid);return prior}\n'+
    '    const demand={sheet,checks:valid?[valid]:null};')
  swap('    pending.set(key, task);','    task.demand=demand;pending.set(key,task);')
  swap('function download(key, sheet = false)', 'function download(key,sheet=false,info)')
  swap('if (res.status !== 200','info?.headers();if (res.status !== 200')
  swap('const blob = await res.blob();','const blob = await res.blob();info?.body(blob.size);')
  swap('const task = lookup(key, kind).finally','const task = lookup(key,kind,demand).finally')
  swap('function lookup(key, kind)', 'function lookup(key,kind,demand)')
  swap('return obtain(key, kind, id);','if(bypass)return null;return obtain(key,kind,{id,demand});')
  swap('function obtain(key, kind, id) {\n    misses++;\n    const result = await download(key);',
    'function obtain(key,kind,{id,demand}) {\n    const sheet=demand.sheet;if(sheet)cssStats.fetches++;else misses++;\n'+
    '    const options={rank:sheet?0:kind+1,valid:()=>id===generation&&!bypass&&(!demand.checks||demand.checks.some(f=>f()))};\n'+
    '    const result=await (runtime?runtime.transfer(key,options,info=>download(key,sheet,info)):download(key,sheet));')
  swap('if (!result || id !== generation) return result;','if(!result || id!==generation || bypass)return result;')
  swap('const record = { blob, expiry, page, fallback:', 'const record = { blob, expiry, page, sheet, fallback:')
  swap('    const cached = await (pending.get(key) || hot.get(key));','    const cached = hot.get(key);')
  section('    cssStats.fetches++;\n    const result = await download(key,true);','  }\n  async function next()',
    '    const result=await shared(key,0,true);\n'+
    '    if(id!==epoch||bypass)return;\n'+
    '    if(!result){failed();return;}\n'+
    '    if(skipReason(result,Date.now())){cssStats.skip++;return;}\n'+
    '    await bindImage(key,result,id);\n')
}
