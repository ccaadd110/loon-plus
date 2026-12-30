import {timeline} from './plus-timeline.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {phase,resource,phases,missing,cycle,ms} from './plus-phases.mjs'

const origin='https://gbf.game.mbga.jp'
const fixture=()=>({begin:0,route:0,probe:350,source:1,tasks:true,installed:350,lost:0,
  calls:[{kind:5,open:537,from:717,finished:true}],
  rows:[{kind:'document',from:0,head:177,to:200},{kind:'anim',from:310,to:520},
    {kind:'js',from:260,to:410},{kind:'task',from:460,to:600},{kind:'gap',from:460,to:600},
    {kind:5,from:720,sent:760,head:977,to:1153}]})

test('首请求前 717 ms 分段，脚本动画与长任务取并集，准备和接收分别计时',()=>{
  const {intro,tail}=phases(fixture(),1250)
  assert.deepEqual([1,1250,0,350,717,720,760,977,1153,0],intro.slice(0,10))
  assert.deepEqual([1,150,150,1,210,210],intro.slice(10,16))
  assert.deepEqual([150,210,540,177,140,140],intro.slice(16,22))
  assert.equal(97,intro[24])
  assert.deepEqual([5,717,1153,40,537,177,200,350,517],tail)
})

test('并发同类不强行配对，尚未返回的调用和早于图库的请求都可见',()=>{
  const s=fixture()
  s.probe=820
  s.calls.push({kind:5,from:722})
  const {intro,tail}=phases(s,1250)
  assert.deepEqual([717,missing,missing,missing,missing,1],intro.slice(4,10))
  assert.equal(missing,tail[3])
  s.rows=s.rows.slice(0,-1)
  assert.equal(missing,phases(s,1250).intro[24])
})

test('无长任务、无首请求与 0 毫秒严格区分，时间边界裁剪',()=>{
  const s={...fixture(),calls:[],rows:[],tasks:false}
  assert.deepEqual(Array(6).fill(missing),phases(s,500).intro.slice(16,22))
  assert.equal(missing,ms(undefined))
  assert.equal(29999,ms(40000))
  s.calls.push({from:0,kind:0})
  assert.deepEqual([0,0,0,0,0,missing],phases(s,500).intro.slice(16,22))
  s.rows.push({kind:'js',from:-100,to:700})
  assert.equal(500,phases(s,500).intro[11])
})
test('同源与两个素材域名分类，只输出计时和类别，不带参数或内容',()=>{
  const read=name=>resource({name,initiatorType:'fetch',startTime:10,duration:60},origin)
  const e=read(origin+'/raid/start.json?ignore=hidden')
  assert.deepEqual({kind:5,from:10,to:70,sent:undefined,head:undefined},e)
  assert.equal(undefined,read('https://example.org/raid/start.json'))
  assert.equal(undefined,read(origin+'/favicon.ico'))
  assert.equal('js',read(origin+'/js/game.js').kind)
  assert.equal('anim',read('https://prd-game-a-gbf.akamaized.net/assets/img/sp/cjs/a.png').kind)
  assert.equal('anim',read('https://prd-game-a-granbluefantasy.akamaized.net/js/manifest/x.js').kind)
  assert.deepEqual([1,2,3,4,0],['/raid/normal_attack_result.json','/raid/ability_result.json',
    '/resultmulti/data','/quest/assist','/other'].map(phase))
})

test('四类接口同场汇总，路由前的请求不冒充切换耗时',()=>{
  const c=cycle(),marks=[500,1000]
  for (const [kind,from,to] of [[1,0,100],[1,100,300],[3,400,520],[3,560,650],[4,1100,1200]]) {
    c.record({kind,from,to},marks)
  }
  assert.deepEqual([2,150,200,0,missing,missing,2,105,120,1,100,100,150,200],c.numbers())
})

function page(t) {
  const handlers={},kit={},location={hash:'#quest/assist'}
  const bind=(name,fn)=>{handlers[name]=fn}
  const doc={hidden:false,addEventListener:bind,querySelector:()=>null}
  const env={document:doc,window:{addEventListener:bind},location,requestAnimationFrame:()=>0}
  for(const [key,value] of Object.entries(env)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else Reflect.deleteProperty(globalThis,key)})
  }
  timeline(kit)
  t.after(()=>kit.timeline.reset())
  return {handlers,trace:kit.timeline,doc,route(hash){location.hash=hash;handlers.hashchange()}}
}

test('可信触摸至路由前发出的请求也能记录，后台回来不新增场次',t=>{
  const {handlers,trace,route,doc}=page(t)
  handlers.pointerup({isTrusted:true})
  const now=()=>performance.now()
  const pending=trace.sent({open:now(),kind:5},now())
  route('#raid_multi/1')
  trace.begin(now())
  const rows=[],round={used:1,prepared:6}
  const sample={base:Array(22).fill(0),round,write:r=>rows.push(r)}
  trace.finish(sample)
  assert.equal(2,rows[0][25])
  assert.equal(1,rows[0][34])
  assert.ok(rows[0][29]<=rows[0][27])
  pending.finished=true
  round.used=5
  route('#result_multi/1')
  assert.equal(5,rows[1][53])
  assert.equal(1,rows[1][34])
  assert.ok(rows[1][51]<10000)
  doc.hidden=true
  handlers.visibilitychange()
  doc.hidden=false
  handlers.visibilitychange()
  trace.begin(now())
  trace.finish(sample)
  assert.equal(2,rows.length)
})

test('重置或切后台时丢弃未结束的进场，下一场单独记录',t=>{
  const {trace,route,handlers,doc}=page(t)
  const rows=[],sample={base:Array(22).fill(0),write:r=>rows.push(r)}
  route('#raid/1')
  trace.begin(performance.now())
  doc.hidden=true
  handlers.visibilitychange()
  trace.finish(sample)
  doc.hidden=false
  route('#raid/2')
  trace.begin(performance.now())
  trace.reset()
  trace.finish(sample)
  assert.equal(0,rows.length)
  route('#raid/3')
  trace.begin(performance.now())
  trace.finish(sample)
  assert.equal(1,rows.length)
  assert.equal(3,rows[0][25])
  assert.equal(missing,rows[0][29])
})
