import {handoff} from './plus-handoff.mjs'
// 独立开关。先探测本机规则；普通图标响应、重定向、暂停或超时均不继续。
async function exchange(send,numbers,signal) {
  const headers={'X-GBF-Plus':'entry-v5'}
  if (numbers) headers['X-GBF-Metrics']=numbers
  const r=await send('/favicon.ico',{
    method:'GET',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
    cache:'no-store',headers,mode:'same-origin',signal
  })
  if (r.status!==200 || r.headers.get('X-GBF-Plus')!=='entry-v5') return false
  return (await r.text())===(numbers?'saved':'ready')
}

function valid(n) {
  return Number.isInteger(n) && n>=0 && n<=30000
}
export async function publish(send,row,active) {
  if (![116,10,8].includes(row.length) || !row.every(valid) || !active()) return false
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),2400)
  try {
    if (!await exchange(send,null,ctrl.signal) || !active()) return false
    return await exchange(send,row.join(','),ctrl.signal)
  } catch {return false}
  finally {clearTimeout(timer)}
}

export function report(kit) {
  const send=window.fetch.bind(window)
  kit.report=(row,live)=>publish(send,row,()=>!document.hidden && live())
  try {kit.hop=handoff(window.sessionStorage,row=>kit.report(row,()=>true))}catch{}
}
