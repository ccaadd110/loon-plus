import {prediction,choose,protection} from './plus-prediction.mjs'
import {advanceStats} from './plus-advance-stats.mjs'
import {prefetch} from './plus-prefetch.mjs'
import {manifests} from './plus-manifest.mjs'
import {metadata} from './plus-warm.mjs'
import {recentImages} from './plus-assets.mjs'

const transferIdle=260,probeInterval=120,probeLimit=30000
const enemyHp='.prt-enemy-info .txt-hp-percent,.prt-enemy-hp .txt-percent,.prt-enemy-area .txt-hp-percent'
const attack='.btn-attack-start,.btn-attack,.btn-attack-button,[data-action="attack"]'
const ending='.prt-win,.prt-victory,.btn-result,.prt-result,.prt-raid-finish,.prt-battle-finish'
const quiet=()=>new Promise(ok=>setTimeout(ok,24))

function visible(selector) {
  const items=document.querySelectorAll(selector)
  for (const target of items) {
    if (!target.isConnected || !target.getClientRects().length) continue
    const style=getComputedStyle(target)
    if (style.visibility==='visible' && Number(style.opacity)>0 && target.offsetWidth>0) return true
  }
  return false
}

// 只采信界面上可见的百分比，不从伤害数字推断剩余血量。无法识别时等按钮出现后再空闲准备。
export function finishSoon() {
  if (visible(ending)) return true
  for (const el of document.querySelectorAll(enemyHp)) {
    if (!el.getClientRects().length) continue
    const text=el.textContent.trim()
    if (!/^[0-9]{1,3}([.][0-9]+)? *%$/.test(text)) continue
    const hp=parseFloat(text)
    if (hp>20 && hp<=100) return false
  }
  return true
}

// 不读战斗响应，不触发任何操作。未识别、切后台等情况不计为 0 毫秒。
export function readiness(ctx,complete) {
  const start=performance.now(),{stats,active,refresh}=ctx
  let timer,done=false
  function finish(value) {
    if (done) return
    done=true
    clearTimeout(timer)
    stats.battle(value)
    refresh()
  }
  function poll() {
    const elapsed=performance.now()-start
    if (!active() || elapsed>=probeLimit) return finish(null)
    if (visible(ending)) {finish(null);complete(0);return}
    if (visible(attack)) {finish(elapsed);complete(2500);return}
    timer=setTimeout(poll,probeInterval)
  }
  timer=setTimeout(poll,probeInterval)
  return ()=>finish(null)
}

async function shortlist(ctx,scene) {
  const {api,info,active}=ctx
  const learned=scene==='fight'?(await info.book.read('fight')).images:[]
  if (!active() || api.busy()) return
  const known=await metadata(api,learned.slice(0,24))
  if (!active() || api.busy()) return
  const rows=await recentImages({...api,live:()=>active()&&!api.busy()})
  return choose(api,{known,rows,scene:scene==='animation'?'fight':scene,now:Date.now()})
}

async function warmOne(ctx,row,source) {
  const {api,active,stats}=ctx
  if (api.present(row.url)||row.size>api.room()) return
  const entry=await api.read(row.url)
  if (!active() || api.present(row.url) || !api.valid(entry)) return
  if (entry.blob.size!==row.size || row.size>api.room()) return
  if (api.remember(row.url,entry)) stats.prepare(source,row.url,entry.blob)
}

async function yieldForeground(api,active) {
  for (let i=0;i<40 && api.busy() && active();i++) await quiet()
  return active() && !api.busy()
}

async function stage(ctx,goal) {
  const {api,active}=ctx
  if (!await yieldForeground(api,active)) return
  const list=await shortlist(ctx,goal)
  if (!list) return
  const groups=goal==='animation'?[]:[[list.small,'next']]
  groups.push([list.large,'sheet'])
  for (const [items,source] of groups) {
    for (const item of items) {
      if (!active() || api.busy()) return
      await warmOne(ctx,item,source)
      await quiet()
    }
  }
}

function schedule(context) {
  let epoch=0,stopProbe,waiting=new Set()
  function cancel() {
    epoch++
    for (const timer of waiting) clearTimeout(timer)
    waiting.clear()
    stopProbe?.()
    stopProbe=null
  }
  function start(goal) {
    const id=epoch
    const active=()=>epoch===id && context.active()
    const ctx={...context,active}
    function queue(what,delay) {
      if (!active()) return
      const timer=setTimeout(async()=>{
        waiting.delete(timer)
        if (!active()) return
        if (what==='result' && !finishSoon()) return queue('result',900)
        try {await stage(ctx,what)} catch {if (active()) ctx.error()}
        if (active()) ctx.refresh()
      },delay)
      waiting.add(timer)
    }
    if (goal==='result') {
      queue('animation',transferIdle)
      stopProbe=readiness(ctx,delay=>queue('result',delay))
    } else if (goal) queue(goal,transferIdle)
  }
  return {start,cancel}
}

function network(ctx,enabled) {
  const {stats}=ctx
  if (!enabled) {
    stats.data.gate='已关闭'
    return {stop(){},restart(){},need:key=>stats.need(key)}
  }
  const network=navigator.connection
  const http=prefetch({...ctx,network,send:window.fetch.bind(window)})
  const installed=manifests(ctx.api,http.add)
  network?.addEventListener?.('change',()=>http.stop('pause'))
  return {...http,restart:()=>{try {installed.install()} catch {}}}
}

function events(ctx,net,guard) {
  const runner=schedule(ctx)
  let suspended=false
  function navigate(reason) {
    runner.cancel()
    net.stop(reason)
    if (suspended || !ctx.active()) return
    runner.start(prediction(location.hash))
    net.restart()
  }
  function pause(value) {
    if (value===suspended) return
    suspended=value
    navigate('pause')
  }
  function release() {
    guard.clear()
    ctx.stats.release()
  }
  function clear() {
    runner.cancel()
    net.stop('clear')
    guard.clear()
    ctx.stats.reset()
    if (!ctx.enabled) ctx.stats.data.gate='已关闭'
  }
  // 相同的一次片段跳转可能同时派发 popstate 与 hashchange。只处理一次，避免重复计时。
  window.addEventListener('hashchange',()=>navigate('route'),true)
  runner.start(prediction(location.hash))
  return {clear,pause,release}
}

function attach(kit,settings) {
  const {api,info,ui,active}=settings
  const stats=advanceStats(),guard=protection(),enabled=!!kit.wifi
  const ctx={api,info,stats,active,enabled,refresh:ui.refresh,error:ui.error}
  const net=network(ctx,enabled),control=events(ctx,net,guard)
  kit.need=net.need
  kit.victim=guard.victim
  const accounted=new WeakSet()
  function used(key,row) {
    if (accounted.has(row)) return false
    accounted.add(row)
    const changed=guard.seen(key,row.blob)
    return stats.use(key,row)||changed
  }
  function rows() {
    return [...stats.rows(),'常用小图保护 '+guard.count(api.hot)+' 张 · 上限 64 张 / 8 MiB']
  }
  return {...control,used,rows}
}

export function advance(kit) {
  kit.advanced=settings=>{
    try {return attach(kit,settings)}
    catch {settings.ui.error()}
  }
}
