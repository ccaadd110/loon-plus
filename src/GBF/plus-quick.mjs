import {ms,missing} from './plus-phases.mjs'
import {destination} from './plus-handoff.mjs'

const result=/^[/](?:rest[/])?(?:result(?:_?multi)?|raid_result|battle_result|quest[/]result)[/](?:content[/])?index(?:[.]json)?(?:[/][0-9]+)*[/]?$/
function matches(e,origin) {
  if(!['xmlhttprequest','fetch'].includes(e.initiatorType))return false
  const url=new URL(e.name)
  return url.origin===origin&&result.test(url.pathname)
}
function timings(e,slot) {
  const {responseEnd:end,startTime:start,responseStart:head,requestStart:sent}=e
  if(!(start>=0&&start>=slot.at-2000&&start-slot.at<30000&&end>=start))return
  const known=sent>0&&sent>=start&&head>=sent&&end>=head
  const diff=(a,b)=>known?ms(a-b):missing
  return [2,ms(end-start),diff(head,sent),diff(end,head),ms(end-slot.at),ms(start-slot.at),
    ms(e.responseStatus||0),diff(sent,start),slot.initial?1:2,ms(slot.at-start)]
}

// 无攻击按钮时仅识别直接结算。普通结算、后退或整页重载不单独计数。
export function quick(kit,live) {
  let slot,pending,blocked=false,last,count=0,summary='待命'
  function visit(hash,at,flags) {
    const prior=pending
    stop()
    if(destination(hash)!==3)return
    blocked=true
    if(flags.skip||flags.mode==='reload'||flags.mode==='back_forward')return
    slot={at,initial:flags.initial}
    if(prior&&live())accept(prior)
  }
  function stop() {
    slot=pending=null
    blocked=false
  }
  function record(entry,origin) {
    if(!live()||(!slot&&blocked)||!matches(entry,origin))return
    if(slot)return accept(entry)
    const {startTime,requestStart,responseStart,responseEnd,responseStatus}=entry
    pending={startTime,requestStart,responseStart,responseEnd,responseStatus}
  }
  function accept(entry) {
    const row=timings(entry,slot)
    if(!row)return
    slot=null
    last=row
    count++
    summary=kit.report?'发送中':'本页'
    kit.notify?.('assets')
    if(!kit.report)return
    const finish=ok=>{
      if(last!==row)return
      summary=ok?'已存入 Loon':'未确认保存'
      kit.notify?.('assets')
    }
    kit.report(row,live).then(finish,()=>finish(false))
  }
  function rows() {
    if(!last)return []
    const show=n=>n===missing?'—':n
    return ['快速结算候选 '+count+' 次 · '+summary,
      '结算接口 '+last[1]+' ms · 等首字节 / 接收 '+show(last[2])+' / '+show(last[3]),
      (last[8]===1?'整页':'路由')+'至结算返回 '+last[4]+' ms · 提前发起 '+last[9]+' ms']
  }
  return {visit,record,rows,stop}
}
