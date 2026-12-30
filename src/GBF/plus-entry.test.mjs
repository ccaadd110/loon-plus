import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {summarize,probe} from './plus-entry.mjs'
import {publish} from './plus-local-report.mjs'

const script=readFileSync(new URL('../../Scripts/GBF-Plus-entry.js',import.meta.url),'utf8')
const url='https://game.granbluefantasy.jp/favicon.ico'
const sample=Array.from({length:22},(_,i)=>i)
const live=()=>true
const headers={'X-GBF-Plus':'entry-v1'}
function device() {
  const db=new Map(),seen=[]
  let now=1
  function run(target,options) {
    const request={method:'GET',url:new URL(target,url).href,headers:options.headers}
    seen.push({target,options})
    let answer
    const storage={read:k=>db.get(k),write:(data,k)=>!!db.set(k,data),remove:k=>db.delete(k)}
    runInNewContext(script,{$request:request,$persistentStore:storage,Date:{now:()=>now},
      $done:({response:r})=>{answer=new Response(r.body,{headers:r.headers,status:r.status})}})
    return answer
  }
  return {run,db,seen,time:t=>{now=t}}
}
test('跨段重叠取并集，取图和接口可同时进行，未覆盖含末段',()=>{
  const data=[[0,0,600],[0,300,700],[1,200,400],[2,500,800],[3,700,900]]
  const rows=data.map(([kind,from,to])=>({kind,from,to,first:300,body:60}))
  const got=summarize(rows,1000,{prepared:12,used:6,byCount:66,bySize:0})
  assert.deepEqual([1000,2,700,600,300,60,1,200,1,300,300,300,60,1,200,400,100,100,12,6,66,0],got)
})
test('不把进场前、已取消或下一轮请求记入本场',async()=>{
  const rows=[],p=probe(row=>rows.push(row),()=>{})
  p.begin(100)
  p.api({startTime:90,responseEnd:300})
  p.end(null)
  p.begin(400)
  p.api({startTime:90,responseEnd:500})
  p.api({startTime:420,responseEnd:700,requestStart:430,responseStart:500})
  p.end(450)
  p.end(100)
  await Promise.resolve()
  assert.equal(1,rows.length)
  assert.deepEqual([450,1,280,280,70,200],rows[0].slice(0,6))
  assert.equal(150,rows[0][17])
})
test('两次无凭据 GET，同源标记，固定数字，滚动五场，按条过期',async()=>{
  const d=device()
  for(let i=1;i<=6;i++) {
    d.time(i)
    assert.ok(await publish(d.run,[i,...sample.slice(1)],live))
  }
  assert.equal(12,d.seen.length)
  for (const {target,options:o} of d.seen) {
    assert.equal('/favicon.ico',target)
    assert.deepEqual(['GET','omit','no-referrer','error','same-origin','no-store'],
      [o.method,o.credentials,o.referrerPolicy,o.redirect,o.mode,o.cache])
    assert.equal(undefined,o.body)
  }
  const rows=()=>JSON.parse([...d.db.values()][0])
  assert.equal(5,rows().length)
  assert.equal(2,rows()[0][1][0])
  d.time(86400003)
  assert.equal('ready',await d.run(url,{headers}).text())
  assert.equal(3,rows().length)
  d.time(86400006)
  d.run(url,{headers})
  assert.equal(0,d.db.size)
})
test('普通图标、失去前台、超时或异常响应均不能触发数据请求',async()=>{
  let calls=0
  const send=()=>{calls++;return new Response('ready')}
  assert.equal(false,await publish(send,sample,live))
  assert.equal(1,calls)
  const d=device()
  assert.equal(false,await publish(d.run,sample,()=>!d.seen.length))
  assert.equal(1,d.seen.length)
  assert.equal(false,await publish(()=>{throw Error()},sample,live))
  assert.equal(false,await publish(d.run,[...sample,'other'],live))
  assert.equal(0,d.db.size)
})
test('拒绝携带参数、越界、任意文本、路径和其他域名',()=>{
  const d=device()
  for (const data of ['1,2','personal',sample.join(',')+',3',sample.join(',').replace('0','99999')])
    d.run(url,{headers:{...headers,'X-GBF-Metrics':data}})
  for (const bad of [url+'?q=1','https://example.org/favicon.ico','/','/login'])
    d.run(bad,{headers:{...headers,'X-GBF-Metrics':sample.join(',')}})
  assert.equal(0,d.db.size)
})

test('MCP 阅读器只返回数值和相对分钟数，清理过期条目',async()=>{
  const reader=readFileSync(new URL('../../tools/read-gbf-entry.js',import.meta.url),'utf8')
  const d=device()
  await publish(d.run,sample,live)
  let output
  function read(now) {
    const store={read:k=>d.db.get(k),remove:k=>d.db.delete(k)}
    runInNewContext(reader,{$persistentStore:store,Date:{now:()=>now},console:{log:v=>{output=v}},$done(){}})
    return JSON.parse(output.substring(7))
  }
  const [result]=read(180001)
  assert.deepEqual([3,...sample],Object.values(result))
  assert.equal(1,d.db.size)
  assert.deepEqual([],read(86400001))
  assert.equal(0,d.db.size)
})
