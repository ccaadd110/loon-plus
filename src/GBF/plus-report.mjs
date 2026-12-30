import {lifetime} from './plus-history.mjs'

function two(n) {return String(n).padStart(2,'0')}
export function stamp(t) {
  const d=new Date(t)
  return [d.getFullYear(),two(d.getMonth()+1),two(d.getDate())].join('-')
}
export function clock(t) {
  const d=new Date(t)
  return two(d.getHours())+':'+two(d.getMinutes())
}

// 使用设备本地日历。跨月、跨年和夏令时不靠固定毫秒数推算日期。
export function period(unit,offset=0,now=Date.now()) {
  if (unit==='all') return {from:now-lifetime,to:now+1,title:'近 180 天',back:false}
  const current=new Date(now)
  const y=current.getFullYear(),m=current.getMonth(),d=current.getDate()
  const edge=i=>unit==='day'?+new Date(y,m,d+i):+new Date(y,m+i,1)
  const from=edge(offset), to=edge(offset+1)
  const title=stamp(from).slice(0,unit==='day'?10:7)
  return {from:Math.max(now-lifetime,from),to,title,back:from>now-lifetime}
}

export function duration(ms) {
  if (ms==null) return '—'
  if (ms<60000) return (ms/1000).toFixed(1)+' 秒'
  return Math.floor(ms/60000)+' 分 '+Math.floor(ms/1000)%60+' 秒'
}

export function metrics() { return {count:0,ms:0,timed:0,complete:0} }
function include(total,row) {
  total.count++
  if (row.items?.complete) total.complete++
  if (!row.duration) return
  total.timed++
  total.ms+=row.duration
}

export function rates(total) {
  if (!total.timed) return {mean:'—',hourly:'—'}
  return {mean:duration(total.ms/total.timed),hourly:(3600000*total.timed/total.ms).toFixed(1)}
}

export function questOf(row) {
  return row.mode+' · '+(row.name || (row.quest?'副本 '+row.quest:'未识别副本'))
}

function rememberRare(summary,row,loot) {
  if (!row.items || !loot) return
  const rare=row.items.entries.filter(v=>loot.rare.has(v.key))
  if (rare.length && summary.rare.length<100) summary.rare.push({at:row.at,title:questOf(row),rare})
}

function register(groups,key,title) {
  if (!groups.has(key)) groups.set(key,{key,title,...metrics()})
  return groups.get(key)
}

export function report(options,loot) {
  const total=metrics(), groups=new Map(), dates=new Map(), items=new Map()
  const summary={total,groups,dates,items,rare:[],last:[]}
  function accept(row) {
    const title=questOf(row)
    const id=row.mode+'/'+(row.quest || row.name || '-')
    const group=register(groups,id,title)
    include(group,row)
    if (options.filter && id!==options.filter) return
    include(total,row)
    const date=stamp(row.at)
    include(register(dates,date,date),row)
    if (summary.last.length<30) summary.last.push({at:row.at,title,ms:row.duration})
    loot?.summarizeLoot(items,row.items)
    rememberRare(summary,row,loot)
  }
  return {accept,summary}
}
