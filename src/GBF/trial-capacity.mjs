export function capacity(code,patch,read){
  let src=code
  const swap=(from,to)=>{src=patch(src,from,to)}
  swap('const limit = 1024 * mb;', 'const limit = 2048 * mb;')
  swap('const maxFiles = 20000;', 'const maxFiles = 50000;')
  swap(' / 20000',' / 50000')
  src=src.replaceAll(' / 1 GiB',' / 2 GiB').replace(/\b8 \* mb/g,'16 * mb')
  const old=src.slice(src.indexOf('function evict('),src.indexOf('function prune('))
  const stamp=src.slice(src.indexOf('function refreshTime('),src.indexOf('function flush()'))
  swap(old,read('trial-evict.js')+'\n')
  swap(stamp,'')
  swap('refreshTime(tx.objectStore(\'meta\'), key, row.used);',"refreshTime(tx.objectStore('meta'),key,row);")
  swap("    '复用图量","    ...(usage.count>20000 || usage.bytes>1024*mb?['超过正式版容量，回退后可能淘汰旧图']:[]),\n    '复用图量")
  return src
}
