import {metadata, validBlob} from './plus-assets.mjs'

// 只重用已就绪的跨域静态音频。原生 XHR 负责 load、abort 和 responseType。
// 不等待磁盘，不接管 Range、定制请求头、同步请求或带凭据的请求。
function memory() {
  const entries = new Map()
  let bytes = 0
  function forget(key) {
    if (!entries.has(key)) return
    bytes -= entries.get(key).blob.size
    entries.delete(key)
  }
  function add(row) {
    if (document.hidden || row.blob.size > 1048576) return
    forget(row.key)
    entries.set(row.key,row)
    bytes += row.blob.size
    while (bytes > 4194304 || entries.size > 32) forget(entries.keys().next().value)
  }
  function get(item) {
    const row = entries.get(item.key)
    if (!validBlob(row,item)) { forget(item.key); return }
    add(row)
    return row
  }
  return {add,get,clear(){ entries.clear(); bytes=0 }}
}

function eligible(xhr, state, body) {
  if (!state || state.custom || xhr.withCredentials || body != null) return false
  return xhr.readyState === 1 && ['arraybuffer','blob'].includes(xhr.responseType)
}

function listen(xhr, event, fn) {
  xhr.addEventListener(event, fn, {once:true, capture:true})
  return () => xhr.removeEventListener(event, fn, true)
}

function redirect(xhr, row, opts) {
  const type = xhr.responseType, timeout = xhr.timeout
  const url = URL.createObjectURL(row.blob)
  function open(target) {
    opts.open.call(xhr,'GET',target,true)
    xhr.responseType=type
    xhr.timeout=timeout
  }
  try { open(url) } catch {
    URL.revokeObjectURL(url)
    open(row.key)
    return
  }
  const loaded = listen(xhr,'load',()=>{
    if (xhr.status===200) opts.hit(row)
  })
  const end = listen(xhr,'loadend',()=>{
    loaded()
    URL.revokeObjectURL(url)
    if (xhr.status !== 200) opts.stop()
  })
  return () => { end(); loaded(); URL.revokeObjectURL(url) }
}

function saveSound(xhr, state, io) {
  if (xhr.status!==200 || xhr.responseURL!==state.item.key) return
  const meta = metadata(state.item,h=>h==='set-cookie'?null:xhr.getResponseHeader(h))
  if (!meta) return
  const blob = xhr.responseType==='blob' ? xhr.response : new Blob([xhr.response],{type:meta.type})
  if (!(blob instanceof Blob) || !blob.size || blob.size>meta.limit) return
  io.store(meta,blob,state.epoch)
}

// 先用一字节本地数据验证当前 WebView 是否允许读取 blob:。失败就不替换请求。
function verifyLocal(xhr,ready) {
  const url = URL.createObjectURL(new Blob(['x']))
  const close=()=>URL.revokeObjectURL(url)
  try {
    xhr.open('GET',url,true)
    xhr.responseType='arraybuffer'
    xhr.timeout=1000
    listen(xhr,'loadend',()=>{
      close()
      if (xhr.status===200 && xhr.response?.byteLength===1) ready()
    })
    xhr.send()
  } catch { close() }
}

export function soundCache(io) {
  const mem=memory()
  const proto=window.XMLHttpRequest?.prototype
  if (!proto || !URL.createObjectURL) return mem
  const {open,send,setRequestHeader}=proto
  const states=new WeakMap()
  let verified=false, tested=false
  function verify() {
    if (tested) return
    tested=true
    try { verifyLocal(new XMLHttpRequest(),()=>{verified=true}) } catch {}
  }
  function remember(row) { mem.add(row); verify() }
  const hooks={open,hit:io.hit,stop:()=>{verified=false; io.error()}}
  function prepare(xhr,state) {
    const ready=verified && mem.get(state.item)
    if (ready) return redirect(xhr,ready,hooks)
    const remove=listen(xhr,'load',()=>{
      try { saveSound(xhr,state,io) } catch { io.error() }
    })
    const end=listen(xhr,'loadend',remove)
    return () => { remove(); end() }
  }
  proto.open=function(...args) {
    states.get(this)?.cancel?.()
    states.delete(this)
    const result=Reflect.apply(open,this,args)
    if (args[0]!=='GET' || args[2]===false || args[3]!=null || args[4]!=null) return result
    const item=io.classify(args[1])
    if (item && item.kind!=='zh') states.set(this,{item,epoch:io.epoch()})
    return result
  }
  proto.setRequestHeader=function(...args) {
    const state=states.get(this)
    if (state) state.custom=true
    return Reflect.apply(setRequestHeader,this,args)
  }
  proto.send=function(...args) {
    const state=states.get(this)
    if (!eligible(this,state,args[0]) || state.cancel) return Reflect.apply(send,this,args)
    try { state.cancel=prepare(this,state) } catch { io.error() }
    try { return Reflect.apply(send,this,args) } catch (err) { state.cancel?.(); throw err }
  }
  return {add:remember,clear:mem.clear}
}
