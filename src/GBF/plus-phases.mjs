// 时间相对本次进场。缺测用 30000，避免把缓存命中、缺字段和 0 ms 混为一谈。
export const missing=30000
export const ms=n=>Number.isFinite(n)?Math.min(29999,Math.max(0,Math.round(n))):missing
const start=/[/](?:raid_multi|multiraid|raid)[/]start(?:[.]json)?(?:[/]|$)/i
const groups=[/[/](?:normal_attack|attack|attack_result)(?:[._/]|$)/i,
  /[/](?:ability|skill)(?:[._/]|$)/i,/[/](?:result(?:_?multi)?|raid_result|battle_result|quest_result)(?:[._/]|$)/i,
  /[/](?:assist|rescue)(?:[._/]|$)/i,start]
export function phase(path) {
  return groups.findIndex(pattern=>pattern.test(path))+1
}
const cdns=['https://prd-game-a-gbf.akamaized.net','https://prd-game-a-granbluefantasy.akamaized.net']
export function classify(e,origin) {
  const u=new URL(e.name)
  const path=u.pathname
  if (u.origin!==origin && !cdns.includes(u.origin)) return
  if (/[/](?:cjs|manifest|animation|raid[/]effect)[/]/i.test(path)) return 'anim'
  if (e.initiatorType==='script'||/[.]m?js$/i.test(path)) return 'js'
  if (u.origin!==origin || !['fetch','xmlhttprequest'].includes(e.initiatorType)) return
  if (/^[/](?:assets(?:_en)?|css|js|img|sound|fonts?)[/]|[.](?:ico|css|png|jpe?g|gif|webp|svg|mp[34]|woff2?)$/i.test(path)) return
  return phase(path)
}
export function resource(e,origin) {
  const kind=classify(e,origin)
  if (kind===undefined || !Number.isFinite(e.startTime)) return
  const from=e.startTime,to=e.responseEnd||from+e.duration
  if (!Number.isFinite(to)||to<from) return
  return {kind,from,to,sent:e.requestStart||undefined,head:e.responseStart||undefined}
}
function covered(list,begin,end) {
  let last=begin,sum=0
  for(const r of list) {
    if (r.from>=end) break
    const to=Math.min(end,r.to)
    sum+=Math.max(0,to-Math.max(last,r.from))
    last=Math.max(last,to)
  }
  return ms(sum)
}
function assets(list,begin,end) {
  const max=list.reduce((m,r)=>Math.max(m,Math.min(end,r.to)-Math.max(begin,r.from)),0)
  return [ms(list.length),covered(list,begin,end),ms(max)]
}
const earlier=(a,b)=>a.from-b.from
const numeric=r=>typeof r.kind==='number'
function before(rows,session,first) {
  if (!first) return Array(6).fill(missing)
  const {begin,tasks}=session,end=first.from
  const relevant=rows.filter(x=>['js','anim','task','document'].includes(x.kind))
  const sum=covered(relevant,begin,end)
  const part=k=>covered(relevant.filter(x=>x.kind===k),begin,end)
  const gap=rows.filter(r=>r.kind==='gap'&&r.from<end).reduce((m,r)=>Math.max(m,Math.min(end,r.to)-Math.max(begin,r.from)),0)
  return [part('js'),part('anim'),sum,ms(end-begin-sum),ms(gap),tasks?part('task'):missing]
}
function initial(calls,apis) {
  const first=calls[0]
  if (!first) return apis[0]
  // 只有同一类且接近调用时刻的候选唯一时才关联；不保存 URL 或参数。
  const matches=apis.filter(r=>r.kind===first.kind && Math.abs(r.from-first.from)<=20)
  if (matches.length!==1) return
  if (calls.slice(1).some(r=>r.kind===first.kind&&Math.abs(r.from-matches[0].from)<=20)) return
  return matches[0]
}
function extra(calls,apis,first) {
  const trigger=calls[0]||first
  return [trigger?.kind??missing,calls.find(c=>c.kind===5)?.from,apis.find(c=>c.kind===5)?.to,
    ms(first?.sent-first?.from),calls[0]?.open]
}
function navigation(s,trigger) {
  const doc=s.rows.find(r=>r.kind==='document')
  const after=trigger?.from-doc?.to
  return [ms(doc?.head),ms(doc?.to),ms(s.installed-s.begin),ms(after)]
}
export function phases(s,end) {
  const {begin,route,source,probe,stage,canvas}=s,at=t=>ms(t-begin)
  const rows=s.rows.filter(r=>r.to>=begin && r.from<=end).sort(earlier)
  const calls=s.calls.filter(c=>c.from>=begin&&c.from<=end)
  const apis=rows.filter(r=>numeric(r)&&r.from>=begin)
  const first=initial(calls,apis),trigger=calls[0]||first
  const data=k=>assets(rows.filter(r=>r.kind===k),begin,end)
  const last=apis.filter(r=>r.to<=end).reduce((v,r)=>Math.max(v,r.to),-Infinity)
  const intro=[source,at(end),at(route),at(probe),at(calls[0]?.from),at(first?.from),
    at(first?.sent),at(first?.head),at(first?.to),calls.filter(c=>!c.finished).length]
  const [kind,call,done,wait,open]=extra(calls,apis,first)
  const tail=[kind,at(call),at(done),wait,open>=begin?at(open):missing,...navigation(s,trigger)]
  return {intro:[...intro,...data('js'),...data('anim'),...before(rows,s,trigger),
    at(stage),at(canvas),ms(end-last),s.lost],tail}
}
export function cycle() {
  const groups=Array.from({length:4},()=>({n:0,sum:0,max:0}))
  const times=[missing,missing]
  function record(row,marks) {
    const bucket=groups[row.kind-1]
    if(!bucket || bucket.n>=2048)return
    const dt=row.to-row.from
    bucket.n++
    bucket.sum+=dt
    bucket.max=Math.max(bucket.max,dt)
    const i=row.kind-3
    if(row.from>=marks[i]) times[i]=Math.min(times[i],ms(row.to-marks[i]))
  }
  function numbers() {
    return [...groups.flatMap(v=>[v.n,ms(v.sum/v.n),ms(v.n?v.max:NaN)]),...times]
  }
  return {record,numbers}
}
