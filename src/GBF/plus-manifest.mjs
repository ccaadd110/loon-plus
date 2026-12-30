// 只读已经交给页面的素材清单。拒绝相对路径推测、其他站点、带登录参数的地址和非图片项。
const staticList=/^[/]assets(?:_en)?[/](?:[0-9]+[/])?js[/](?:model[/])?manifest[/]([a-z0-9_./-]+)[.]js$/i
const source=value=>typeof value==='string'?value:value?.src

export function listed(api,value) {
  try {
    const src=source(value)
    if (typeof src!=='string'||src.length>512||!src.includes('/assets')) return
    if (value.type && value.type!=='image') return
    const key=src.startsWith('//')?'https:'+src:src
    if (!key.startsWith(api.cdn+'/') || !api.accept(key)) return
    return key
  } catch {}
}

function listOf(data) {
  if (Array.isArray(data)) return data
  return Array.isArray(data?.manifest)?data.manifest:[]
}

export function extract(api,data) {
  const found=new Set()
  const list=listOf(data)
  for (let i=0;i<Math.min(list.length,128) && found.size<32;i++) {
    const url=listed(api,list[i])
    if (url) found.add(url)
  }
  return found
}

// 限定在刚加载的公开 manifest 模块。只读已定义的静态数组，不调用构造函数或 defaults 函数。
export function declared(cdn,url,defined) {
  if (!defined||!url.startsWith(cdn+'/')) return
  const match=staticList.exec(new URL(url).pathname)
  if (!match) return
  for (const prefix of ['model/manifest/','manifest/']) {
    const mod=defined[prefix+match[1]]
    const source=mod?.prototype?.defaults??mod
    if (Array.isArray(source?.manifest)) return source.manifest
  }
}

export function manifests(api,receive) {
  const seen=new WeakSet()
  function deliver(data) {
    if (!api.live()) return
    const items=extract(api,data)
    if (items.size) receive(items)
  }
  function install() {
    const prototype=window.createjs?.LoadQueue?.prototype
    const load=prototype?.loadManifest
    if (typeof load!=='function'||seen.has(load)) return
    function collect(...args) {
      const value=Reflect.apply(load,this,args)
      try {deliver(args[0])} catch {}
      return value
    }
    seen.add(collect)
    prototype.loadManifest=collect
  }
  function inspect(src) {
    const defined=window.requirejs?.s?.contexts?._?.defined
    const data=declared(api.cdn,src,defined)
    if (data) deliver(data)
  }
  function loaded(event) {
    if (event.target?.tagName!=='SCRIPT') return
    try {
      install()
      const src=event.target.src
      if (src.includes('/manifest/')) setTimeout(()=>{try {inspect(src)} catch {}},0)
    } catch {}
  }
  function scan() {
    try {
      install()
      for (const item of Array.from(document.scripts).slice(-80)) {
        if (item.src.includes('/manifest/')) inspect(item.src)
      }
    } catch {}
  }
  document.addEventListener('load',loaded,true)
  scan()
  return {scan,install}
}
