import {classify, metadata, safeOptions, warmImages} from './plus-assets.mjs'
import {depot} from './plus-depot.mjs'
import {within} from './plus-db.mjs'
import {soundCache} from './plus-audio.mjs'

function requestItem(input, init) {
  try {
    const value = input instanceof URL ? input.href : input
    if (typeof value!=='string' || value.length>512) return
    const zh=value.includes('/blhxfy/data/') && !!document.getElementById('gbf-zh-295')
    const item=classify(value,location.origin,zh)
    if (item && safeOptions(init)) return item
  } catch {}
}

// 分块限量读取副本。原调用始终收到原始响应，缓存失败不阻塞游戏。
async function copyBody(response, meta) {
  const stream = response.clone().body
  if (!stream?.getReader) return
  const reader = stream.getReader(), chunks=[]
  let size=0
  for (;;) {
    const chunk=await reader.read()
    if (chunk.done) break
    size+=chunk.value.byteLength
    if (size>meta.limit) {
      reader.cancel().catch(()=>{})
      return
    }
    chunks.push(chunk.value)
  }
  const blob=new Blob(chunks,{type:meta.type})
  if (meta.kind==='zh') {
    const head=await blob.slice(0,128).text()
    if (head.trimStart().startsWith('<')) return
    if (new URL(meta.key).pathname.endsWith('.json')) JSON.parse(await blob.text())
  }
  return blob
}

function fetchCache(io) {
  const original=window.fetch
  if (!original) return
  let copying=0
  async function retain(res,item,epoch) {
    if (res.status!==200 || res.redirected || res.url!==item.key || copying>=3) return
    const meta=metadata(item,key=>res.headers.get(key))
    if (!meta) return
    copying++
    try {
      const blob=await copyBody(res,meta)
      if (blob?.size) io.store(meta,blob,epoch)
    } finally { copying-- }
  }
  async function use(item,init,next) {
    const epoch=io.epoch()
    const hit=await within(io.read(item),18)
    if (init?.signal?.aborted) return next()
    if (hit && epoch===io.epoch()) {
      try {
        const res=new Response(hit.blob,{headers:{'content-type':hit.type}})
        io.hit(hit)
        return res
      } catch { io.error() }
    }
    const response=await next()
    retain(response,item,epoch).catch(io.error)
    return response
  }
  window.fetch=function(...args) {
    const item=requestItem(args[0],args[1])
    if (!item) return Reflect.apply(original,this,args)
    return use(item,args[1],()=>Reflect.apply(original,this,args))
  }
}

function resourceCounters() {
  return {voice:[0,0],se:[0,0],zh:[0,0],warm:0,warmBytes:0,errors:0}
}
function format(n) { return (n/1048576).toFixed(2)+' MiB' }

function usageSummary(kit,files) {
  kit.usage=async()=>{
    const [sound,zh]=await files.usage()
    return ['语音与音效  '+format(sound.bytes)+' / 64 MiB  ·  '+sound.count+' 份',
      '汉化数据  '+format(zh.bytes)+' / 16 MiB  ·  '+zh.count+' 份']
  }
}

export function resources(kit,scenes) {
  const files=depot()
  let stats=resourceCounters(), audio
  const error=()=>{ stats.errors++ }
  const hit=item=>{ stats[item.kind][0]++ }
  function store(meta,blob,epoch) {
    files.save(meta,blob,epoch).then(ok=>{
      if (!ok || epoch!==files.epoch()) return
      if (meta.kind!=='zh') audio?.add({...meta,blob})
      stats[meta.kind][1]++
    }).catch(error)
  }
  async function warmSound() {
    const epoch=files.epoch()
    let bytes=0
    for (const item of await files.recent()) {
      if (document.hidden || epoch!==files.epoch() || bytes+item.size>3145728) break
      const entry=await files.read(item)
      if (!entry || epoch!==files.epoch()) continue
      bytes+=entry.blob.size
      audio?.add(entry)
    }
  }
  const sound=()=>warmSound().catch(error)
  if (scenes) scenes(kit,{error,sound})
  else kit.warm=api=>{
    if (document.hidden || !api.live()) return
    warmImages(api,stats).catch(error)
    sound()
  }
  kit.assetRows=()=>[
    '资源增强 · 本页命中 / 新存',
    '语音 '+stats.voice.join(' / ')+' · 音效 '+stats.se.join(' / '),
    '译文 '+stats.zh.join(' / ')+' · 异常 '+stats.errors,
    ...(kit.sceneRows?.()||['本地预热 '+stats.warm+' 张 · '+format(stats.warmBytes)])
  ]
  usageSummary(kit,files)
  kit.clearAssets=async()=>{
    audio?.clear()
    await files.clear()
    stats=resourceCounters()
  }
  const io={classify:requestItem,store,read:files.read,epoch:files.epoch,hit,error}
  fetchCache(io)
  audio=soundCache(io)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)audio.clear()})
  window.addEventListener('pagehide',()=>audio.clear())
}
