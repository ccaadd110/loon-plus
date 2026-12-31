import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {summarize,probe} from './plus-entry.mjs'
import {publish} from './plus-local-report.mjs'

const script=readFileSync(new URL('../../Scripts/GBF-Plus-entry.js',import.meta.url),'utf8')
const url='https://game.granbluefantasy.jp/favicon.ico'
const sample=Array.from({length:116},(_,i)=>i)
const live=()=>true
const headers={'X-GBF-Plus':'entry-v5'}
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
test('两次无凭据 GET，同源标记，固定数字，滚动二十场，按条过期',async()=>{
  const d=device()
  for(let i=1;i<=21;i++) {
    d.time(i)
    assert.ok(await publish(d.run,sample.map((n,k)=>k===0||k===22?i:n),live))
  }
  assert.equal(42,d.seen.length)
  for (const {target,options:o} of d.seen) {
    assert.equal('/favicon.ico',target)
    assert.deepEqual(['GET','omit','no-referrer','error','same-origin','no-store'],
      [o.method,o.credentials,o.referrerPolicy,o.redirect,o.mode,o.cache])
    assert.equal(undefined,o.body)
  }
  const rows=()=>JSON.parse([...d.db.values()][0])
  assert.equal(20,rows().length)
  assert.equal(2,rows()[0][1][0])
  d.time(86400003)
  assert.equal('ready',await d.run(url,{headers}).text())
  assert.equal(18,rows().length)
  d.time(86400021)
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
  const {summary,rows:[result]}=read(180001)
  assert.deepEqual([3,...sample.slice(0,22),...sample.slice(25),'1.9.6'],Object.values(result))
  assert.deepEqual({n:1,median:29,p95:29},summary.firstCall)
  assert.equal(1,d.db.size)
  assert.deepEqual([],read(86400001).rows)
  assert.equal(0,d.db.size)
})

test('相同匿名标记合并，乱序更新不覆盖最新结果，旧版隔离',async()=>{
  const d=device()
  const save=rev=>publish(d.run,sample.map((v,i)=>i===24?rev:v),live)
  await save(1)
  d.time(2)
  await save(4)
  await save(2)
  const records=JSON.parse(d.db.get('GBFPlusEntry193'))
  assert.equal(1,records.length)
  assert.equal(1,records[0][0])
  assert.equal(4,records[0][1][24])
  const legacy={'X-GBF-Plus':'entry-v1','X-GBF-Metrics':sample.slice(0,22).join(',')}
  assert.equal('saved',await d.run(url,{headers:legacy}).text())
  assert.equal(2,d.db.size)
})
test('20 场统计不计未测，最近秩 P95，兼容 192，隐藏合并标记',()=>{
  const reader=readFileSync(new URL('../../tools/read-gbf-entry.js',import.meta.url),'utf8')
  const rows=Array.from({length:20},(_,i)=>[i+1,sample.map((v,k)=>k===26?i+1:k===29?30000:v)])
  const read=k=>JSON.stringify(k.endsWith('192')?[[0,sample.slice(0,22)]]:rows)
  let report
  runInNewContext(reader,{$persistentStore:{read},Date:{now:()=>100},
    console:{log:v=>{report=JSON.parse(v.slice(7))}},$done(){}})
  assert.equal(20,report.rows.length)
  assert.deepEqual({n:20,median:10.5,p95:19},report.summary.ready)
  assert.deepEqual({n:0},report.summary.firstCall)
  assert.equal(null,report.rows[0].firstCall)
})

test('跨页增量只能补同一个匿名场次，未知、超时或重复修订不影响其他场次',async()=>{
  const d=device(),row=Array(116).fill(0)
  const send=(...v)=>publish(d.run,v,live)
  row.splice(22,3,25,55,1)
  await publish(d.run,row,live)
  const all=()=>JSON.parse(d.db.get('GBFPlusEntry193'))
  await send(25,54,2,3,1,460,460,500)
  assert.equal(0,all()[0][1][61])
  await send(25,55,2,3,1,460,460,500)
  await send(25,55,3,4,2,210,250,711)
  await send(25,55,2,4,1,500,500,850)
  d.time(600005)
  await send(25,55,4,4,1,510,510,960)
  assert.equal(1,all().length)
  assert.deepEqual([1,460,460,2,210,250,500,711],all()[0][1].slice(61,69))
  assert.equal(3,all()[0][1][93])
})
test('新版接收器保留旧 78 字段，旧请求不能写入新协议',async()=>{
  const d=device(),prev=sample.slice(0,78)
  const send=v=>d.run(url,{headers:{'X-GBF-Plus':v,'X-GBF-Metrics':prev.join(',')}}).text()
  assert.equal('saved',await send('entry-v2'))
  assert.equal('skip',await send('entry-v3'))
  await publish(d.run,sample.map((n,i)=>i===22?130:n),live)
  assert.deepEqual([78,116],JSON.parse(d.db.get('GBFPlusEntry193')).map(item=>item[1].length))
})

test('混合统计兼容 1.9.4，直接结算不改变进战中位数或被补记覆盖',async()=>{
  const d=device()
  const prev=sample.slice(0,94)
  const legacy={'X-GBF-Plus':'entry-v3','X-GBF-Metrics':prev.join(',')}
  assert.equal('saved',await d.run(url,{headers:legacy}).text())
  const direct=[2,525,300,220,580,55,200,5,2,0]
  assert.ok(await publish(d.run,direct,live))
  assert.ok(!await publish(d.run,[...direct.slice(0,8),5,0],live))
  const current=sample.slice()
  current[22]=130
  current[26]=1000
  current[105]=4
  assert.ok(await publish(d.run,current,live))
  const reader=readFileSync(new URL('../../tools/read-gbf-entry.js',import.meta.url),'utf8')
  let report
  runInNewContext(reader,{$persistentStore:{read:k=>d.db.get(k)},Date:{now:()=>100},
    console:{log:v=>{report=JSON.parse(v.slice(7))}},$done(){}})
  assert.equal(2,report.rows.length)
  assert.equal(513,report.summary.ready.median)
  assert.equal(525,report.quickSummary.median)
  assert.equal(525,report.byVersion['1.9.6/quick'].duration.p95)
  assert.equal(1000,report.byVersion['1.9.6/25'].ready.median)
  assert.equal(0,report.byVersion['1.9.4/25'].ready.mad)
  assert.equal(1,report.priorities[4])
  assert.deepEqual(direct,Object.values(report.quick[0]).slice(1))
})
