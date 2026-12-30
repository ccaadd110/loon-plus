// 同标签、同源、先战斗再结算或救援。仅以本场随机标记回填 Loon 已存在的记录。
const key='gbf-plus-hop-v1',ttl=600000
const result=/^#(?:result(?:_?multi)?|raid_result|battle_result|quest[/]result)(?:[/?]|$)/i
const assist=/^#(?:quest[/]assist|assist|rescue)(?:[/?]|$)/i
export const destination=hash=>result.test(hash)?3:assist.test(hash)?4:0
const number=n=>Number.isInteger(n)&&n>0&&n<30000

function valid(value,now) {
  if(!Array.isArray(value)||value.length!==5||!value.every(Number.isInteger))return false
  const [end,a,b,rev,stage]=value
  return end>now&&end<=now+ttl&&[a,b,rev].every(number)&&(stage===2||stage===3)
}
function ticket(storage) {
  let timer
  function clear() {
    clearTimeout(timer)
    try {storage.removeItem(key)}catch{}
  }
  function take() {
    try {
      const row=JSON.parse(storage.getItem(key))
      if(valid(row,Date.now()))return row
    } catch {}
    clear()
  }
  function put(row) {
    if(!valid(row,Date.now()))return clear()
    try {
      storage.setItem(key,JSON.stringify(row))
      clearTimeout(timer)
      timer=setTimeout(()=>{take()},row[0]-Date.now()+1)
    }catch{}
  }
  return {take,put,clear}
}
export function handoff(storage,send) {
  const slot=ticket(storage)
  let last=slot.take(),step=0,batch,timer
  function stop() {
    clearTimeout(timer)
    step=0
    last=null
    slot.clear()
  }
  function remember(row,stage) {
    if(stage===4)return stop()
    const [a,b,rev]=row.slice(22,25)
    const same=last&&last[1]===a&&last[2]===b
    last=[same?last[0]:Date.now()+ttl,a,b,rev,stage]
    slot.put(last)
  }
  function resume(hash,at) {
    if(step&&timer)publish()
    const next=destination(hash)
    if(!last||!next||next<=last[4]||!valid(last,Date.now()))return stop()
    step=next
    batch={at,total:0,max:0,n:0}
    slot.put(last)
  }
  function publish() {
    clearTimeout(timer)
    timer=null
    if(!step||!batch.n||!validDuring(last)||document.hidden)return
    const {n,total,max,first}=batch
    const delta=[last[1],last[2],++last[3],step,n,Math.round(total/n),max,first]
    last[4]=step
    if(step===3)slot.put(last)
    else slot.clear()
    send(delta).catch(()=>{})
  }
  function record(row) {
    if(row.kind!==step||!step||row.from<batch.at||row.from-batch.at>10000)return
    if(!batch.n)batch.first=cap(row.to-batch.at)
    batch.n++
    batch.total+=cap(row.to-row.from)
    batch.max=Math.max(batch.max,cap(row.to-row.from))
    clearTimeout(timer)
    timer=setTimeout(publish,120)
  }
  return {remember,resume,record,stop,active:()=>!!step&&validDuring(last)}
}
const cap=n=>Math.min(29999,Math.max(0,Math.round(n)))
const validDuring=r=>r&&r[0]>Date.now()&&r[3]<29998
