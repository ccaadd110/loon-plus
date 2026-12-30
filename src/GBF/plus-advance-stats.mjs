const group=()=>({count:0,used:0,lead:0})
const init=()=>({next:group(),sheet:group(),wifi:group(),late:0,joined:0,read:0,served:0,
  battles:0,total:0,last:null,abandoned:0,candidates:0,requested:0,failed:0,ignored:0,gate:'待命'})
const size=n=>(n/1024).toFixed(1)+' KiB'
const ms=n=>Math.round(n)+' ms'
const label=(title,g)=>title+' '+g.used+' / '+g.count+' · '+(g.used?ms(g.lead/g.used):'—')

function describe(data) {
  const avg=data.battles?ms(data.total/data.battles):'—'
  return [
    '提前就绪并用到 / 准备 · 平均提前量',
    '提前量为等待使用的时间，不等于节省耗时',
    label('下一场景',data.next),label('大动画',data.sheet),label('Wi-Fi 新图',data.wifi),
    '需求赶上预取 '+data.late+' 次 · 合并使用 '+data.joined+' 次',
    '预取已读 '+size(data.read)+' · 暂未用到 '+size(Math.max(0,data.read-data.served)),
    '按读到的图体估算，含浏览器缓存，非计费流量',
    '清单候选 '+data.candidates+' · 开始预取 '+data.requested+' 张',
    'Wi-Fi 预取 · '+data.gate+' · 跳过 '+data.ignored+' · 异常 '+data.failed,
    '进入战斗至攻击按钮可见 · 估算',
    '上次 '+(data.last==null?'—':ms(data.last))+' · 平均 '+avg,
    '有效 '+data.battles+' 场 · 中断或未识别 '+data.abandoned+' 场'
  ]
}

function credit(event,row,data) {
  const {ticket,key,now}=event
  if (ticket.goal && ticket.goal===row.place?.name && !row.place.state) {
    row.place.round.arrived.set(key,row.blob.size)
  }
  const g=data[ticket.source]
  if (ticket.source==='wifi') data.served+=row.blob.size
  if (ticket.late) data.joined++
  else {
    g.used++
    g.lead+=Math.max(0,(ticket.demand??now())-ticket.ready)
  }
}

export function advanceStats(now=()=>performance.now()) {
  const data=init(),tickets=new Map(),waiting=new Set()
  let identities=new WeakMap()
  function need(key,loading=false) {
    const ticket=tickets.get(key)
    if (ticket && ticket.demand==null) ticket.demand=now()
    if (!loading || waiting.has(key)) return
    waiting.add(key)
    data.late++
  }
  function prepare(source,key,blob) {
    data[source].count++
    const entry={ready:now(),source,late:waiting.delete(key)}
    identities.set(blob,entry)
    tickets.delete(key)
    tickets.set(key,entry)
    if (tickets.size>256) tickets.delete(tickets.keys().next().value)
    return entry
  }
  function use(key,row) {
    const ticket=tickets.get(key)
    if (!ticket || identities.get(row.blob)!==ticket || !row.memory) return false
    tickets.delete(key)
    credit({ticket,key,now},row,data)
    return true
  }
  function battle(duration) {
    if (duration===null) {data.abandoned++;return}
    data.battles++
    data.total+=duration
    data.last=duration
  }
  function unused(key,row) {
    const ticket=tickets.get(key)
    return !!ticket && !ticket.late && ticket.demand==null && identities.get(row.blob)===ticket
  }
  function claim(key,scene,row) {
    const ticket=tickets.get(key)
    if (!unused(key,row) || ticket.goal!==scene || ticket.claimed || row.expiry<=Date.now()) return false
    ticket.claimed=true
    return true
  }
  const rows=()=>describe(data)
  function release() {identities=new WeakMap();tickets.clear();waiting.clear()}
  function reset() {release();Object.assign(data,init())}
  return {data,need,prepare,use,battle,unused,claim,rows,release,reset,drop:key=>waiting.delete(key)}
}
