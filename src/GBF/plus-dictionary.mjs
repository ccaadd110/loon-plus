import {metadata,validBlob} from './plus-assets.mjs'

const maxBytes=1048576,maxFiles=8,maxFollowers=3
const asResponse=row=>new Response(row.blob,{headers:{'content-type':row.type}})

function shareable(res,item) {
  if (!res || res.redirected || res.status!==200 || res.url!==item.key) return false
  return !!metadata(item,key=>res.headers.get(key))
}

function hotFiles(io) {
  const hot=new Map()
  let bytes=0,memory=0
  function clear(reset=false) {
    hot.clear()
    bytes=0
    if (reset) memory=0
  }
  function drop(key) {
    bytes-=hot.get(key).blob.size
    hot.delete(key)
  }
  function put(row,item) {
    if (!validBlob(row,item) || row.blob.size>maxBytes) return
    if (hot.has(item.key)) drop(item.key)
    hot.set(item.key,row)
    bytes+=row.blob.size
    while (bytes>maxBytes || hot.size>maxFiles) drop(hot.keys().next().value)
  }
  function local(item) {
    const row=hot.get(item.key)
    if (!row) return
    if (!validBlob(row,item)) return drop(item.key)
    hot.delete(item.key)
    hot.set(item.key,row)
    const response=asResponse(row)
    io.hit(item)
    memory++
    return response
  }
  return {hot,clear,put,local,bytes:()=>bytes,hits:()=>memory}
}

// 不预先下载字典。只接收通过原缓存检查的版本化译文，切后台和清除时释放引用。
export function dictionary(io) {
  const cache=hotFiles(io),pending=new Map()
  let epoch=0,joined=0
  function clear(reset=false) {
    epoch++
    pending.clear()
    cache.clear(reset)
    if (reset) joined=0
  }
  async function follow(job,item,run) {
    job.followers++
    try {
      const res=await job.promise
      if (job.epoch===epoch) {
        const row=cache.hot.get(item.key)
        const copy=validBlob(row,item)?asResponse(row):shareable(res,item)&&res.clone()
        if (copy) {
          io.hit(item)
          joined++
          return copy
        }
      }
    } catch {}
    return run()
  }
  async function use(item,run) {
    const key=item.key
    const cached=cache.local(item)
    if (cached) return cached
    const id=epoch
    const start=()=>run(row=>{if (id===epoch) cache.put(row,item)})
    const prior=pending.get(key)
    if (prior && prior.followers<maxFollowers) return follow(prior,item,start)
    if (prior || pending.size>=maxFiles) return start()
    const job={promise:start(),epoch,followers:0}
    pending.set(key,job)
    try {return await job.promise}
    finally {if (pending.get(key)===job) pending.delete(key)}
  }
  const info=()=>'译文内存复用 '+cache.hits()+' · 并发合并 '+joined+' · '+Math.ceil(cache.bytes()/1024)+' KiB'
  return {use,clear,info,bytes:cache.bytes}
}
