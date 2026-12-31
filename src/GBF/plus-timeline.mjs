import {ms,phase,resource,phases,cycle} from './plus-phases.mjs'
import {startup,delays,blocked,translated,startupNumbers} from './plus-startup.mjs'
import {segment,measure,paused,preload} from './plus-launch.mjs'
import {quick} from './plus-quick.mjs'
import {sceneOf} from './plus-scene.mjs'

const clock=()=>performance.now()
const finish=/^#(?:result(?:_?multi)?|raid_result|battle_result|quest[/]result)(?:[/?]|$)/i
const duration=10000,cap=1024
function collect(s,key,row) {
  if (s[key].length<cap) s[key].push(row)
  else s.lost=ms(s.lost+1)
}

function observe(type,receive) {
  function consume(entries) {
    for (const e of entries) {
      try {receive(e)} catch {}
    }
  }
  try {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return
    const observer=new PerformanceObserver(list=>consume(list.getEntries()))
    observer.observe({type,buffered:true})
    return ()=>consume(observer.takeRecords())
  } catch {}
}

function watch(s) {
  let previous=clock(),sample=-Infinity
  function frame() {
    const now=clock()
    if(s.closed||s.end!==undefined||document.hidden||now-s.route>=30000)return
    if (now-previous>=50)collect(s,'rows',{kind:'gap',from:previous,to:now})
    previous=now
    if(now-sample>=60){
      sample=now
      markers(s,now)
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
function markers(s,now) {
  if(s.stage===undefined&&document.querySelector('.prt-raid,.prt-stage,.prt-enemy-area,.prt-battle,.prt-raid-stage'))s.stage=now
  if(s.canvas===undefined&&document.querySelector('canvas'))s.canvas=now
}

// 匿名随机数只在一场内合并增量，旧场和新场互不覆盖。
function stamp() {
  return Array.from(crypto.getRandomValues(new Uint16Array(2)),v=>v%29999+1)
}
function freeze(s) {
  if(s.warm)return
  const r=s.round||{}
  s.warm=[ms(Math.min(duration,clock()-s.end)),r.prepared||0,r.used||0,(r.byCount||0)+(r.bySize||0)]
  s.slices=s.round?.slices
  s.round=null
  clearTimeout(s.timer)
}
function save(s) {
  clearTimeout(s.pending)
  s.pending=null
  if(s.closed||!s.write||s.revision>=29999)return
  const {intro,tail}=phases(s,s.end)
  const warm=s.warm||[0,...s.base.slice(18,21)]
  const row=[...s.base,...s.id,++s.revision,...intro,...warm,...s.stats.numbers(),...tail,...startupNumbers(s)]
  row.push(...segment(s,row))
  s.hop?.remember(row,row[64]?4:row[61]?3:2)
  s.write(row)
}
function queue(s,urgent) {
  if(!s.write||s.closed)return
  if(s.pending&&!urgent)return
  clearTimeout(s.pending)
  s.pending=setTimeout(()=>save(s),urgent?450:8000)
}
function ready(s,data) {
  if(!s||s.closed||s.write||s.candidate||s.probe===undefined)return
  clearTimeout(s.poll)
  s.end=clock()
  s.calls=s.calls.map(c=>({...c}))
  if(s.source===1&&!s.rows.some(r=>r.kind==='document'))documentTiming(s)
  markers(s,s.end)
  Object.assign(s,data,{id:stamp(),revision:0})
  s.timer=setTimeout(()=>{freeze(s);save(s)},duration)
  save(s)
}
function after(s,row) {
  if(row.from<s.begin||row.from>s.marks[1]+duration)return
  if(row.from<s.end && row.to>s.end){
    collect(s,'rows',row)
    queue(s,true)
  }
  if(row.kind>=1&&row.kind<=4&&row.from>=s.end) {
    s.stats.record(row,s.marks)
    queue(s,row.kind>=3)
  }
}
function stale(s) {
  if(s.candidate)return clock()-s.begin>3000
  if(!s.write)return clock()-s.route>30000
  return clock()-s.marks[1]>duration
}
function hooks(state) {
  const flushZh=startup(state,observe)
  const take=observe('resource',e=>{
    state.quick.record(e,location.origin)
    if(state.hop?.active()){
      const item=resource(e,location.origin)
      if(item)state.hop.record(item)
      return
    }
    const s=state.current
    if(!s||s.closed||stale(s))return
    measure(s,e)
    const row=resource(e,location.origin)
    if(!row||row.to<s.begin)return
    if(s.write)after(s,row)
    else collect(s,'rows',row)
  })
  const tasks=observe('longtask',e=>{
    const s=state.current
    if(s&&!s.write&&!stale(s))collect(s,'rows',{kind:'task',from:e.startTime,to:e.startTime+e.duration})
  })
  state.tasks=!!tasks
  state.flush=()=>{take?.();tasks?.();flushZh?.()}
}
function fresh(begin) {
  return {begin,launch:[],calls:[],rows:[],lost:0,marks:[],stats:cycle()}
}
function documentTiming(s) {
  s.installed??=clock()
  try {
    const nav=performance.getEntriesByType('navigation')[0]
    if(nav?.responseEnd>0)collect(s,'rows',{kind:'document',head:nav.responseStart||undefined,from:0,to:nav.responseEnd})
  } catch {}
}
function start(state,initial) {
  const now=clock(),prior=state.current
  const tap=prior?.candidate&&now-prior.begin<=3000
  const route=initial?0:now
  const s=tap?prior:fresh(route)
  if(!tap)close(state)
  state.current=Object.assign(s,{candidate:false,route,tasks:state.tasks,source:initial?1:tap?2:3})
  state.hop?.stop()
  s.hop=state.hop
  s.doc=state.doc
  s.hints=()=>state.kit.hints||0
  delays(s)
  if(initial)documentTiming(s)
  watch(s)
}
function close(state,discard=false) {
  const s=state.current
  if(!s)return
  clearTimeout(s.timer)
  clearTimeout(s.poll)
  if(discard){clearTimeout(s.pending);s.pending=null}
  if(!discard&&s.write&&!s.warm){freeze(s);save(s)}
  else if(s.pending)save(s)
  s.closed=true
  state.current=null
}
function navigate(state,initial=false) {
  state.flush()
  const scene=sceneOf(location.hash)
  if(scene==='fight'&&!document.hidden){state.quick.stop();return start(state,initial)}
  const s=state.current
  if(!s?.write){
    close(state)
    const at=initial?0:clock()
    state.hop?.resume(location.hash,at)
    const mode=initial?performance.getEntriesByType?.('navigation')[0]?.type:''
    const skip=state.hop?.active()||document.hidden
    return state.quick.visit(location.hash,at,{skip,initial,mode})
  }
  state.quick.stop()
  return nextStage(state,s,scene)
}
function nextStage(state,s,scene) {
  const index=finish.test(location.hash)?0:scene==='rescue'?1:-1
  if(index<0||s.marks[index]!==undefined){
    close(state)
    return state.hop?.stop()
  }
  freeze(s)
  s.marks[index]=clock()
  save(s)
}
function trusted(e) {
  return e.isTrusted&&!document.hidden&&!e.target?.closest?.('#gbf-cache-beta')
}
function listen(state) {
  function touch(e) {
    if(!trusted(e))return
    const s=state.current
    if(s&&!s.candidate&&s.marks[1]===undefined)return
    if(s?.candidate&&clock()-s.begin<300)return
    close(state)
    state.current={...fresh(clock()),candidate:true}
  }
  document.addEventListener('pointerup',touch,true)
  document.addEventListener('click',touch,true)
  window.addEventListener('hashchange',()=>navigate(state),true)
  function hide(){state.quick.stop();close(state)}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)hide()},true)
  window.addEventListener('pagehide',hide,true)
}
export function timeline(kit) {
  const state={hop:kit.hop,kit,quick:quick(kit,()=>!document.hidden&&!kit.sleeping)}
  try {preload(kit)} catch {}
  kit.waitForLaunch=()=>paused(state.current,clock())
  hooks(state)
  listen(state)
  navigate(state,true)
  function sent(meta,from) {
    const s=state.current
    if(!s||s.write||s.closed||stale(s))return
    const call={kind:meta.kind,open:meta.open,from}
    collect(s,'calls',call)
    return call
  }
  function begin(probe) {
    if(state.current&&!state.current.candidate)state.current.probe=probe
  }
  function finish(data) {
    state.flush()
    ready(state.current,data)
  }
  kit.timeline={phase,quick:state.quick,sent,begin,finish,reset:()=>{state.quick.stop();close(state,true)},
    hold:()=>blocked(state.current,clock()),
    sync:(sync,total)=>translated(state.current,sync,total),
    clear:()=>state.hop?.stop()}
}
