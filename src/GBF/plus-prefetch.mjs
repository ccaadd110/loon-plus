import {permitted,pull,capacity,newVisit,supported} from './plus-wifi.mjs'
import {result} from './plus-db.mjs'
import {listed} from './plus-manifest.mjs'

const delay=80,maxRetries=16,gateTimeout=1200,transferTimeout=3600
function available(ctx,key) {
  const {api}=ctx
  if (!listed(api,key)||api.present(key)) return false
  return !performance.getEntriesByName(key,'resource').length
}

async function allow(ctx,task) {
  const {api,send,stats}=ctx
  if (!supported(ctx.network)) return false
  const q=api.db.transaction('meta').objectStore('meta').get(task.key)
  if (await result(q) || !task.live() || !available(ctx,task.key)) return false
  const timer=setTimeout(()=>task.controller.abort(),gateTimeout)
  let ok=false
  try {ok=await permitted(send,task.signal)} catch {}
  finally {clearTimeout(timer)}
  if (!task.current()) return false
  if (!ok) {
    task.visit.denied=true
    task.visit.queue.clear()
    stats.data.gate='未获 Wi-Fi 确认'
    return false
  }
  stats.data.gate='Wi-Fi 已确认'
  return task.live() && !api.busy() && available(ctx,task.key)
}

async function attempt(ctx,task) {
  const {stats}=ctx
  let timer
  try {
    if (!await allow(ctx,task)) return
    timer=setTimeout(()=>task.controller.abort(),transferTimeout)
    task.transfer=pull(ctx,task.key,task)
    const row=await task.transfer
    if (!row && task.current()) stats.data.ignored++
    return row
  } catch {
    if (task.current()) stats.data.failed++
  } finally {
    clearTimeout(timer)
    task.controller.abort()
  }
}

function work(ctx,visit,key) {
  const controller=new AbortController(),signal=controller.signal
  const current=ctx.valid(visit),reset=ctx.wasCleared()
  const live=()=>current() && !signal.aborted && supported(ctx.network)
  const task={visit,key,controller,signal,current,live,reset}
  task.done=attempt({...ctx,active:live},task)
  return task
}

function queue(list,keys) {
  const before=list.queue.size
  for (const key of keys) {
    if (list.seen.size>=64 || list.queue.size>=24) break
    if (!list.seen.has(key)) list.queue.add(key)
  }
  return list.queue.size-before
}

function state(ctx) {
  if (!supported(ctx.network)) ctx.stats.data.gate='当前网络或省流限制'
  let visit=newVisit(),epoch=0
  ctx.valid=v=>()=>visit===v && ctx.active()
  ctx.wasCleared=()=>{const id=epoch;return ()=>id!==epoch}
  function change(reason) {
    if (reason==='clear') epoch++
    if (!supported(ctx.network)) ctx.stats.data.gate='当前网络或省流限制'
    const previous=visit
    visit=newVisit()
    if (reason==='pause') {
      visit.count=previous.count
      visit.bytes=previous.bytes
    }
  }
  function allowed() {
    return ctx.active() && !visit.denied && capacity(ctx.stats,visit) && supported(ctx.network)
  }
  return {change,allowed,current:()=>visit}
}

export function prefetch(config) {
  const ctx={...config}
  const {api,stats,refresh}=ctx,scope=state(ctx)
  let timer,task,retries=0
  function schedule() {
    if (timer||task||!scope.allowed()||!scope.current().queue.size) return
    timer=setTimeout(run,delay)
  }
  function run() {
    timer=null
    const visit=scope.current()
    if (!scope.allowed()||!visit.queue.size) return
    if (api.launchBusy?.())return schedule()
    if (api.busy()) {
      if (++retries<=maxRetries) schedule()
      return
    }
    retries=0
    const key=visit.queue.values().next().value
    visit.queue.delete(key);visit.seen.add(key)
    if (!available(ctx,key)) return schedule()
    const item=task=work(ctx,visit,key)
    item.done.then(()=>{
      if (task!==item) return
      stats.drop(key)
      task=null
      schedule()
      refresh()
    })
  }
  function need(key) {
    scope.current().queue.delete(key)
    const match=task?.key===key && !!task.transfer
    stats.need(key,match)
    if (match) return task.done
  }
  function add(keys) {
    if (!scope.allowed()) return
    stats.data.candidates+=queue(scope.current(),keys)
    schedule()
  }
  function stop(reason='route') {
    clearTimeout(timer)
    timer=null;retries=0
    scope.change(reason)
    if (task) {stats.drop(task.key);task.controller.abort();task=null}
  }
  return {add,stop,need}
}
