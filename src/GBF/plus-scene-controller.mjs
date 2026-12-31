import {benefits,sceneOf,perScene,slots,maxImage} from './plus-scene.mjs'
import {sceneBook} from './plus-scene-history.mjs'
import {warmScene} from './plus-warm.mjs'

const settle=35, idleTimeout=120
const current=()=>sceneOf(location.hash)
const visit=name=>({name,keys:new Set()})

// 同一路由内游戏可能重建同一图片几千次。只记录当前进入后真正用到的小图。
function learn(place,key,row) {
  if (!place.name || place.keys.size>=perScene || row.blob.size>maxImage) return
  place.keys.add(key)
}

// 页面不必等所有图片和脚本下载完。先让页面绘制，再在空闲时预热。
function launch(api,activate,sound) {
  function afterDOM() {
    if (window.requestAnimationFrame) window.requestAnimationFrame(activate)
    else activate()
  }
  if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',afterDOM,{once:true})
  else afterDOM()
  api.idle(()=>{activate();sound()})
}

function scheduler(api,info,ui) {
  let token=0, timer, idle, ready=false, sleeping=false, first=true
  const live=()=>!sleeping && !document.hidden && api.live()
  function cancel() {
    token++
    clearTimeout(timer)
    if (idle!=null) window.cancelIdleCallback?.(idle)
    idle=null
  }
  async function run(id) {
    const active=()=>id===token && live()
    if (!active()) return
    if(api.launchBusy?.())return schedule()
    const {place,meter,book}=info,initial=first
    if (!initial && !place.name) return
    first=false
    try {
      const profile=await book.read(place.name)
      if (active()) await info.mode.warm({...api,live:active},{name:place.name,place,profile,initial},meter)
    } catch {if (active()) ui.error()}
    if (active()) ui.refresh()
  }
  function schedule() {
    cancel()
    if (!ready || !live()) return
    const id=token
    timer=setTimeout(()=>{
      const start=()=>run(id)
      if (window.requestIdleCallback) idle=window.requestIdleCallback(start,{timeout:idleTimeout})
      else start()
    },settle)
  }
  function sleep(value) {
    if (sleeping===value) return
    sleeping=value
    schedule()
  }
  launch(api,()=>{
    if (ready) return
    ready=true
    schedule()
  },()=>{if (live()) ui.sound()})
  return {schedule,cancel,sleep,live}
}

// 游戏可在自己的 onload 里立即切页。只为候选图片提前观察成功事件，原加载回调顺序不变。
function observer(info,track) {
  return (img,item,row)=>{
    if (info.place!==row.place) return
    const {name,keys}=info.place
    const first=name && keys.size<info.mode.limit && !keys.has(item.key) && row.blob.size<=maxImage
    if (!first && !info.meter.pending(row.blob)) return
    function loaded() {
      if (img.currentSrc===item.link) track(item.key,row)
    }
    img.addEventListener('load',loaded,true)
    return ()=>img.removeEventListener('load',loaded,true)
  }
}

export function session(api,ui,mode) {
  const book=mode.history(api,ui.error)
  const info={place:mode.visit(current()),meter:benefits(),book,mode}
  const runner=scheduler(api,info,ui)
  const advance=ui.advanced?.({api,info,ui,active:runner.live})
  function depart() {
    book.learn(info.place)
    info.place=mode.visit(current())
  }
  function navigate() {
    if (info.place.name===current()) return
    depart()
    runner.schedule()
    ui.refresh()
  }
  function sleep() {
    runner.sleep(true)
    advance?.pause(true)
    depart()
  }
  function wake() {
    navigate()
    runner.sleep(false)
    advance?.pause(false)
  }
  function track(key,row) {
    if (info.place!==row.place || !runner.live()) return
    const early=advance?.used(key,row)
    const credited=info.meter.used(key,row)
    const changed=mode.observe(info.place,key,credited?{...row,credited}:row)
    if (changed || credited || early) ui.refresh()
  }
  function clear() {
    runner.cancel()
    advance?.clear()
    book.clear()
    info.place=mode.visit(current())
    info.meter=benefits()
    ui.refresh()
  }
  function rows() {
    const extra=mode.summary?.(info.place,book)||[]
    return ['预热场景 · '+(slots[info.place.name]||'其他'),...info.meter.rows(),...extra,...(advance?.rows()||[])]
  }
  const pause=value=>value?sleep():wake()
  return {navigate,sleep,wake,pause,track,clear,rows,watch:observer(info,track),release:()=>{info.meter.release();advance?.release()},
    place(){navigate();return info.place},details:()=>info.meter.details()}
}

export function attachScenes(kit,support) {
  attach(kit,support,{limit:perScene,visit,observe:learn,history:sceneBook,warm:warmScene})
}

export function attach(kit,support,mode) {
  kit.sceneLimit=mode.limit
  kit.start=api=>{
    const refresh=()=>{api.refresh();kit.notify?.('assets')}
    api.launchBusy=kit.waitForLaunch
    const view=session(api,{...support,refresh,advanced:kit.advanced},mode)
    kit.place=view.place
    kit.sceneRows=view.rows
    kit.sceneDetails=view.details
    kit.pause=value=>{kit.sleeping=value;view.pause(value)}
    kit.release=view.release
    kit.resetScenes=view.clear
    kit.shown=view.track
    kit.watch=view.watch
    for (const name of ['hashchange','popstate']) window.addEventListener(name,view.navigate,true)
    window.addEventListener('pagehide',view.sleep)
    window.addEventListener('pageshow',view.wake)
    document.addEventListener('visibilitychange',()=>document.hidden?view.sleep():view.wake())
  }
}
