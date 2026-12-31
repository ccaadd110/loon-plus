import {probe} from './plus-entry.mjs'
import {quota} from './plus-adaptive.mjs'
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
  ctx.probe?.begin(start)
  let timer,done=false
  function finish(value) {
    if (done) return
    done=true
    clearTimeout(timer)
    stats.battle(value)
    ctx.probe?.end(value,ctx.info?.place.round)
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

// 结算或主页只复用已学过的救援图，不按文件名猜测下一次操作。
async function future(ctx,scene) {
  if (scene!=='fight' && scene!=='rescue') return {known:[]}
  const {api,info,active}=ctx
  const {state,images}=await info.book.read(scene)
  if (!active() || api.busy()) return {known:[]}
  const budget={count:state.amount,bytes:quota(state)}
  const cold=images.slice(0,state.amount).filter(row=>!api.present(row.url))
  return {budget,known:await metadata(api,cold.slice(0,24))}
}

async function shortlist(ctx,scene) {
  const {api,active}=ctx
  const {known,budget}=await future(ctx,scene)
  if (!active() || api.busy()) return
  const rows=scene==='rescue'?[]:await recentImages({...api,live:()=>active()&&!api.busy()})
  return choose(api,{known,rows,budget,scene:scene==='animation'?'fight':scene,now:Date.now()})
}

// 只为已学习的本地小图腾位。绝不动持久图库、前台已用图或正被请求的图。
export function reclaim(api,stats,sizeInfo) {
  const {size,keep}=sizeInfo
  if (api.hot.size<256 || api.busy()) return false
  const needed=size-api.free()
  for (const [key,row] of api.hot) {
    if (keep.has(key) || row.blob.size<needed) continue
    if (row.expiry>Date.now() && !stats.unused(key,row)) continue
    api.drop(key)
    return true
  }
  return false
}

// 切页只取消剩余队列，允许已经发出的这一次本地读图入热缓存。
function space(api,row,source) {
  return !api.present(row.url) && api.room()-row.size>=(source==='sheet'?1048576:0)
}
async function warmOne(ctx,row,source) {
  const {api,retain,stats}=ctx
  if (!space(api,row,source)) return
  const entry=await api.read(row.url)
  if (!retain() || !space(api,row,source) || !api.valid(entry)) return
  if (entry.blob.size!==row.size) return
  if (!api.remember(row.url,entry)) return
  const ticket=stats.prepare(source,row.url,entry.blob)
  if (source==='next') ticket.goal=ctx.goal
}

async function yieldForeground(api,active) {
  for (let i=0;i<40 && api.busy() && active();i++) await quiet()
  return active() && !api.busy()
}

async function stage(ctx,goal) {
  const {api,active}=ctx
  if (api.launchBusy?.() || !await yieldForeground(api,active)) return
  const list=await shortlist(ctx,goal)
  if (!list) return
  const groups=goal==='animation'?[]:[[list.small,'next']]
  groups.push([list.large,'sheet'])
  for (const [items,source] of groups) {
    for (const item of items) {
      if (!active() || api.busy()) return
      await warmOne({...ctx,goal},item,source)
      await quiet()
    }
  }
}

function schedule(context) {
  let epoch=0,generation=0,stopProbe,waiting=new Set()
  function cancel(reason) {
    epoch++
    if (reason!=='route') generation++
    for (const timer of waiting) clearTimeout(timer)
    waiting.clear()
    stopProbe?.()
    stopProbe=null
  }
  function start(goal) {
    const id=epoch,session=generation
    const active=()=>epoch===id && context.active()
    const retain=()=>session===generation && context.active()
    const ctx={...context,active,retain}
    function queue(what,delay) {
      if (!active()) return
      const timer=setTimeout(async()=>{
        waiting.delete(timer)
        if (!active()) return
        if (ctx.api.launchBusy?.())return queue(what,100)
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
    runner.cancel(reason)
    net.stop(reason)
    if (suspended || !ctx.active()) return
    runner.start(prediction(location.hash))
    net.restart()
  }
  function pause(value) {
    if (value===suspended) return
    suspended=value
    if(value)ctx.probe.suspend?.()
    navigate('pause')
  }
  function release() {
    runner.cancel('release')
    guard.clear()
    ctx.stats.release()
  }
  function clear() {
    runner.cancel()
    net.stop('clear')
    guard.clear()
    ctx.stats.reset()
    ctx.probe.reset()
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
  const send=kit.report?row=>kit.report(row,active):null
  kit.probe=probe(send,ui.refresh,kit.timeline)
  const ctx={api,info,stats,active,enabled,probe:kit.probe,refresh:ui.refresh,error:ui.error}
  api.claim=stats.claim
  api.reclaim=(size,keep)=>reclaim(api,stats,{size,keep})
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
    return [...stats.rows(),...kit.probe.rows(),'常用小图保护 '+guard.count(api.hot)+' 张 · 上限 64 张 / 8 MiB']
  }
  return {...control,used,rows}
}

export function advance(kit) {
  kit.advanced=settings=>{
    try {return attach(kit,settings)}
    catch {settings.ui.error()}
  }
}
