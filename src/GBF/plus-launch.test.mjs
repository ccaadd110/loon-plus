import test from 'node:test'
import assert from 'node:assert/strict'
import {preload,targets,segment,analysis,paused,measure} from './plus-launch.mjs'
import {quick} from './plus-quick.mjs'

const cdn='https://prd-game-a-gbf.akamaized.net/assets/1234567890/'
const path=cdn+'css/common/index.css'
test('只给匹配站点的版本化样式或核心脚本推导三条启动依赖',()=>{
  const links=targets(path,'gbf.game.mbga.jp')
  assert.deepEqual([cdn+'js/vendor/require.js',cdn+'js/require-config.js',cdn+'js/main.js'],links)
  assert.deepEqual(links,targets(cdn+'js/vendor/core-js-bundle@3.42.0/minified.js','gbf.game.mbga.jp'))
  for(const bad of [path+'?a=9',path.replace('https','http'),path.replace('1234567890','abc'),path.replace('.net','.net.fake')])
    assert.deepEqual([],targets(bad,'gbf.game.mbga.jp'))
  assert.deepEqual([],targets(path,'game.granbluefantasy.jp'))
})
test('取首调用前各类资源的最长重叠，隐藏网址并区分缺测',()=>{
  const s={source:1,begin:0,launch:[]}
  const add=(name,startTime,responseEnd,initiatorType)=>measure(s,{name,startTime,responseEnd,initiatorType})
  add(path,100,530,'link')
  add('https://other.invalid/private.js?token=private',310,800,'script')
  add(cdn+'js/main.js',701,1000,'script')
  add(cdn+'js/require-config.js',310,310,'script')
  assert.equal(false,JSON.stringify(s).includes('private'))
  const row=Array(94).fill(30000)
  for(const [i,v] of [[25,1],[29,700],[75,180],[85,560],[86,610]])row[i]=v
  assert.deepEqual([380,50,90,30000,0,30000,350,30000,30000,390,30000],segment(s,row).slice(0,11))
  assert.equal(1,segment(s,row)[11])
  assert.ok(analysis([...row,...segment(s,row)]).join('').includes('第三方'))
  row[25]=3
  assert.equal(30000,segment(s,row)[0])
})
test('战斗首接口前让路，超时或已发出及时放行',()=>{
  const s={route:50,calls:[]}
  assert.ok(paused(s,120))
  assert.ok(!paused(s,1300))
  s.calls.push({})
  assert.ok(!paused(s,200))
  assert.ok(!paused(null,200))
})
test('快速结算仅计一次，跨页普通场、非结算和重载不另计',()=>{
  const rows=[],q=quick({report:r=>{rows.push(r);return Promise.resolve(true)}},()=>true)
  const e={name:'https://gbf.game.mbga.jp/resultmulti/content/index/123?test=x',startTime:150,requestStart:170,responseStart:280,responseEnd:375,responseStatus:200,initiatorType:'xmlhttprequest'}
  const visit=(skip=false,mode='navigate')=>q.visit('#result_multi/123',100,{skip,mode,initial:false})
  visit(true);q.record(e,'https://gbf.game.mbga.jp')
  visit(false,'reload');q.record(e,'https://gbf.game.mbga.jp')
  visit()
  for(const name of ['https://example.org/result/content/index/1','https://gbf.game.mbga.jp/result/list'])q.record({...e,name},'https://gbf.game.mbga.jp')
  assert.equal(0,rows.length)
  q.record(e,'https://gbf.game.mbga.jp')
  q.record(e,'https://gbf.game.mbga.jp')
  assert.deepEqual([[2,225,110,95,275,50,200,20,2,0]],rows)
  assert.ok(q.rows().join('').includes('快速结算'))
})

test('解析期遇到版本锚点才预载，保留已有脚本且不创建执行标签',t=>{
  const appended=[],kit={},tags=[]
  let scan,stopped=false
  class Observer {
    constructor(callback){scan=callback}
    observe(){}
    disconnect(){stopped=true}
  }
  const page={head:{querySelectorAll:()=>tags,appendChild:link=>appended.push(link)},
    addEventListener(){},removeEventListener(){},createElement:name=>({name}),
    querySelector:s=>s.includes('vendor/require.js')}
  const globals={document:page,MutationObserver:Observer,location:{hostname:'gbf.game.mbga.jp'}}
  for(const [key,value] of Object.entries(globals)){
    const prior=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>prior?Object.defineProperty(globalThis,key,prior):Reflect.deleteProperty(globalThis,key))
  }
  preload(kit)
  assert.equal(0,appended.length)
  tags.push({href:path})
  scan()
  assert.equal(true,stopped)
  assert.equal(1,kit.hints)
  assert.deepEqual([{name:'link',rel:'preload',as:'script',href:cdn+'js/require-config.js'}],appended)
})

test('提前 1 ms 发出、提前完成都只补一次，超窗和已关联不补',()=>{
  const rows=[],q=quick({report:async r=>rows.push(r)},()=>true)
  const host='https://gbf.game.mbga.jp'
  const send=(startTime,responseEnd)=>q.record({name:host+'/result/content/index/234',initiatorType:'fetch',startTime,responseEnd},host)
  const at=(t,skip=false)=>q.visit('#result/234',t,{skip})
  at(100);send(99,500);send(150,520)
  assert.deepEqual([2,401,30000,30000,400,0,0,30000,2,1],rows[0])
  q.stop();send(1200,1400);at(1500)
  assert.equal(300,rows[1][9])
  assert.equal(0,rows[1][4])
  q.stop();send(2000,2010);at(5000)
  q.stop();send(5900,5950);at(6000,true)
  assert.equal(2,rows.length)
})
test('区分缓存、联网和缺测，重复下载需同一版本且两次有传输',()=>{
  const s={launch:[],begin:0,hints:()=>3}
  const get=(name,transferSize,decodedBodySize=0)=>measure(s,{name,initiatorType:'link',startTime:2,responseEnd:6,transferSize,decodedBodySize})
  get(path,0);get(path,0,120);get(path,500);get(path,500)
  get(cdn+'js/main.js',100);get(cdn.replace('1234567890','1234567891')+'js/main.js',100)
  const row=Array(94).fill(0);row[25]=1
  assert.deepEqual([3,0,2,0,0,1,2,1,1],segment(s,row).slice(13))
})

test('支持 modulepreload 时只追加模块提示，解析后读取最新提示数',t=>{
  const hints=[],kit={}
  const link=()=>({relList:{supports:v=>v==='modulepreload'}})
  const head={querySelectorAll:()=>[{href:path}],appendChild:l=>hints.push(l)}
  const page={head,querySelector:()=>null,createElement:link,removeEventListener(){},addEventListener(){}}
  const globals={document:page,location:{hostname:'gbf.game.mbga.jp'},MutationObserver:class{observe(){} disconnect(){}}}
  for(const [k,value] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,k)
    Object.defineProperty(globalThis,k,{value,configurable:true})
    t.after(()=>old?Object.defineProperty(globalThis,k,old):Reflect.deleteProperty(globalThis,k))
  }
  const s={hints:()=>kit.hints}
  preload(kit)
  const row=Array(94).fill(0);row[25]=1
  assert.equal(3,segment(s,row)[13])
  assert.deepEqual(['preload','preload','modulepreload'],hints.map(h=>h.rel))
  assert.equal(cdn+'js/main.js',hints[2].href)
})
