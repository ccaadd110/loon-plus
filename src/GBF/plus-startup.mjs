import {ms,missing} from './plus-phases.mjs'

const clock=()=>performance.now()
const tick=40,limit=3000
export function blocked(s,time) {
  if(!s||s.closed||s.candidate||s.write||time-s.route>=limit)return false
  s.delayed=(s.delayed||0)+1
  return true
}

// 定时器的预期唤醒时刻至实际回调。主动截断至首次调用，避免把后续卡顿算进来。
export function delays(s) {
  const events=s.ticks=[]
  s.firstTick=clock()
  let due=s.firstTick+tick
  function poll() {
    if(s.closed||s.write||document.hidden)return
    const now=clock()
    if(now>due)events.push({from:due,to:now})
    if(s.calls.length||now-s.route>=30000){s.due=Infinity;return}
    due=now+tick
    s.due=due
    s.poll=setTimeout(poll,tick)
  }
  s.due=due
  s.poll=setTimeout(poll,tick)
}
export function lateness(s,end) {
  if(!Number.isFinite(end)||!s.ticks)return Array(4).fill(missing)
  if(s.firstTick>end)return Array(4).fill(missing)
  const events=[...s.ticks,{from:s.due,to:end}]
  let count=0,max=0,from,to
  for(const e of events) {
    const overlap=Math.min(end,e.to)-e.from
    if(overlap>=50)count++
    if(overlap<=max)continue
    max=overlap
    from=e.from
    to=e.from+overlap
  }
  return [ms(max),count,ms(from-s.begin),ms(to-s.begin)]
}
function langScript(doc,event) {
  const tag=event.target
  if(tag?.id!=='gbf-zh-295'||tag.tagName!=='SCRIPT')return
  doc.loaded=clock()
  try {
    const res=performance.getEntriesByName(tag.src,'resource').at(-1)
    if(res?.responseEnd>0)doc.download=res.responseEnd
  } catch {}
}
function attribution(s,entry) {
  const tag=document.getElementById('gbf-zh-295')
  if(!tag||!s||s.write||s.candidate)return
  for(const item of entry.scripts||[]){
    if(item.sourceURL!==tag.src||item.startTime<s.begin)continue
    s.zhWork=(s.zhWork||0)+item.duration
  }
}
export function startup(state,observe) {
  const doc=state.doc={}
  document.addEventListener('readystatechange',()=>{
    if(document.readyState==='interactive')doc.interactive=clock()
  })
  document.addEventListener('DOMContentLoaded',()=>{doc.dom=clock()},{once:true})
  document.addEventListener('load',e=>langScript(doc,e),true)
  return observe('long-animation-frame',entry=>attribution(state.current,entry))
}
export function translated(s,sync,total) {
  if(!s||s.closed||s.candidate)return
  if(Number.isFinite(total))s.zhTotal=Math.max(s.zhTotal||0,total)
  if(!Number.isFinite(sync))return
  s.zhCalls=ms((s.zhCalls||0)+1)
  s.zhSync=Math.max(s.zhSync||0,sync)
}
export function startupNumbers(s) {
  const d=s.source===1?s.doc||{}:{}
  const windowStart=Math.max(d.download,d.interactive)
  const window=d.loaded>=windowStart?ms(d.loaded-windowStart):missing
  return [ms(d.download),ms(d.loaded),window,ms(s.zhWork),s.zhCalls||0,ms(s.zhSync),ms(s.zhTotal),
    ms(d.interactive),ms(d.dom),...lateness(s,s.calls[0]?.from),ms(s.delayed||0),ms(s.round?.slices??s.slices??0),0]
}
