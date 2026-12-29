import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {assemble} from './trial-build.mjs'
const read=n=>readFileSync(new URL(n,import.meta.url),'utf8')
const tick=()=>new Promise(ok=>setImmediate(ok))
function harness() {
  const window={},document={hidden:false,readyState:'complete',getElementById:id=>id==='gbf-zh-295'?{src:'https://example.test/translation.js'}:null}
  const entries=[],timers=new Map()
  let now=10
  const performance={now:()=>now,getEntriesByName:()=>[{startTime:500}]}
  const setTimeout=(fn,ms)=>{timers.set(fn,ms);return fn}
  const clearTimeout=fn=>timers.delete(fn)
  runInNewContext(read('trial-runtime.js'),{window,document,performance,setTimeout,clearTimeout})
  const api=window.__gbfRuntime7()
  const add=(key,rank=1)=>api.transfer(key,{rank,valid:()=>true},async info=>{
    return new Promise(done=>entries.push({key,done,info}))
  })
  return {api,add,entries,document,window,performance,advance:ms=>{now+=ms},report:()=>api.rows().join(' ')}
}
test('17 张新图最多同时 6 个，动画先行，旧任务也能得到调度',async()=>{
  const {api,add,entries,advance,report}=harness()
  const jobs=Array.from({length:16},(_,i)=>add(i))
  jobs.push(add(16,2))
  await tick()
  assert.equal(entries.length,6)
  entries[0].done(1)
  await tick()
  assert.equal(entries.at(-1).key,16)
  advance(1100)
  jobs.push(add(17,2))
  entries[1].done(1)
  await tick()
  assert.equal(entries.at(-1).key,6)
  for(let i=2;i<18;i++){entries[i].done(1);await tick()}
  assert.ok((await Promise.all(jobs)).every(Boolean))
  assert.match(report(),/并发峰值 6/)
  assert.match(report(),/排队峰值 11/)
})
test('取消未开始的下载，失败释放名额，后台只开两路',async()=>{
  const {api,add,entries,document}=harness()
  document.hidden=true
  const jobs=[add('a'),add('b'),add('c')]
  await tick()
  assert.equal(entries.length,2)
  api.clear()
  entries.forEach(e=>e.done(1))
  assert.deepEqual(await Promise.all(jobs),[1,1,null])
  await assert.rejects(api.transfer('bad',{rank:1,valid:()=>true},()=>{throw Error('test')}))
  const ok=api.transfer('ok',{rank:1,valid:()=>true},async()=>42)
  assert.equal(await ok,42)
})
test('取图细分首段和正文，按类别统计，不显示网址',async()=>{
  const {api,advance,report}=harness()
  await api.transfer('private.png',{rank:2,valid:()=>true},async info=>{
    advance(120)
    info.headers()
    advance(780)
    info.body(8192)
    return true
  })
  assert.match(report(),/响应头 120 ms · 读图体 780 ms/)
  assert.match(report(),/动画.*900 ms/)
  assert.doesNotMatch(report(),/private/)
  api.resetTransfers()
  assert.doesNotMatch(report(),/780 ms/)
})
test('统计首绘前发起的 JS 和 CSS，汉化单列，不把同时下载的耗时相加',()=>{
  const {api,report}=harness()
  const add=(initiatorType,name,startTime,duration)=>api.asset({initiatorType,name,startTime,duration})
  add('script','https://example.test/translation.js',15,87)
  add('script','https://a/private.js?secret',100,550)
  add('link','https://a/private.css?t=abc',140,115)
  add('script','https://a/late.js',701,2000)
  assert.match(report(),/JS 1 · 最慢 550 ms/)
  assert.match(report(),/CSS 1 · 最慢 115 ms/)
  assert.match(report(),/汉化脚本资源 87 ms/)
  assert.doesNotMatch(report(),/2000|secret|private|abc/)
})
test('首绘前两路背景共用一个让帧任务，首绘后不用等',async()=>{
  const {api,window,performance}=harness()
  let fire,count=0
  performance.getEntriesByName=()=>[]
  window.requestAnimationFrame=fn=>{fire=fn;return ++count}
  const a=api.yieldSheet(),b=api.yieldSheet()
  assert.equal(a,b)
  assert.equal(count,1)
  fire()
  await a
  performance.getEntriesByName=()=>[{startTime:90}]
  assert.equal(api.yieldSheet(),undefined)
})
test('同一张排队图只要还有一个元素需要就保留，全部切走则取消',async()=>{
  const s=assemble()
  const {api:runtime,add,entries,document}=harness()
  document.hidden=true
  const busy=[add('one'),add('two')]
  const hits=[]
  const ctx={db:true,read:async()=>null,pending:new Map(),runtime,bypass:false,generation:0,misses:0,
    download:async key=>{hits.push(key);return null}}
  const shared=runInNewContext(s.slice(s.indexOf('async function lookup'),s.indexOf('function target('))+';shared',ctx)
  const old=shared('old',1,false,()=>false)
  const both=shared('both',0,false,()=>false)
  assert.equal(both,shared('both',0,false,()=>true))
  await tick()
  entries.forEach(e=>e.done(1))
  await Promise.all([old,both,...busy])
  assert.deepEqual(hits,['both'])
})
test('新包接入限流、分段和首屏统计，旧图库格式保留',()=>{
  const s=assemble()
  for(const label of ['runtime.transfer(','info?.headers()','info?.body(','runtime?.asset(e)','gbf-images-beta-v2','indexedDB.open(name, 1)'])assert.ok(s.includes(label),label)
})
