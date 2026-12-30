// 只读已完成的同源 JSON。筛选前只看路径，绝不自行发请求或读取请求体。
const maxBody = 2097152
const jsonType = /^application[/](?:[a-z0-9.-]+[+])?json(?:[ ;]|$)/i

export function samePath(input, base) {
  try {
    const url=new URL(typeof input==='string' ? input : input.url || input.href,base)
    if (url.origin===base && !url.username && !url.password) return url.pathname
  } catch {}
}

function accepted(state,response,get) {
  const url=response.responseURL || response.url
  if (response.status!==200 || state.path!==samePath(url,location.origin)) return false
  if (Number(get('content-length'))>maxBody) return false
  return jsonType.test(get('content-type') || '')
}

async function readJSON(response) {
  const reader=response.clone().body?.getReader?.()
  if (!reader) return
  const decoder=new TextDecoder()
  let size=0, text=''
  for (;;) {
    const part=await reader.read()
    if (part.done) break
    size+=part.value.byteLength
    if (size>maxBody) {
      reader.cancel().catch(()=>{})
      return
    }
    text+=decoder.decode(part.value,{stream:true})
  }
  return JSON.parse(text+decoder.decode())
}

function fetchHook(begin) {
  const original=window.fetch
  if (!original) return
  let active=0
  async function onResponse(response,state) {
    if (active>=4 || response.redirected) return
    if (!accepted(state,response,h=>response.headers.get(h))) return
    active++
    try {
      const now=Date.now()
      const body=await readJSON(response)
      if (body) state.deliver(body,now)
    } finally { active-- }
  }
  window.fetch=function(...args) {
    const job=Reflect.apply(original,this,args)
    try {
      const state=begin(args[0])
      if (state) job.then(r=>onResponse(r,state)).catch(()=>{})
    } catch {}
    return job
  }
}

function observeXHR(xhr,state) {
  if (!accepted(state,xhr,h=>xhr.getResponseHeader(h))) return
  if (xhr.responseType==='json') return state.deliver(xhr.response,Date.now())
  if (xhr.responseType && xhr.responseType!=='text') return
  const text=xhr.responseText
  if (text && text.length<=maxBody) state.deliver(JSON.parse(text),Date.now())
}

function xhrHook(begin) {
  const proto=window.XMLHttpRequest?.prototype
  if (!proto) return
  const open=proto.open
  const listeners=new WeakMap()
  proto.open=function(...args) {
    const prior=listeners.get(this)
    if (prior) this.removeEventListener('load',prior,true)
    listeners.delete(this)
    const result=Reflect.apply(open,this,args)
    try {
      const state=begin(args[1])
      if (!state) return result
      const loaded=()=>{try { observeXHR(this,state) } catch {}}
      listeners.set(this,loaded)
      this.addEventListener('load',loaded,{once:true,capture:true})
    } catch {}
    return result
  }
}

// 地图与战绩在同时开启时合用一对监听器。默认关闭时不打包这两个入口。
export function observe(kit, filter) {
  if (kit.filters) { kit.filters.push(filter); return }
  const filters=kit.filters=[filter]
  let serial=0
  function begin(input) {
    const path=samePath(input,location.origin)
    if (!path) return
    for (const match of filters) {
      const deliver=match(path,++serial)
      if (deliver) return {path,deliver}
    }
  }
  fetchHook(begin)
  xhrHook(begin)
}
