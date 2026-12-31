import test from 'node:test'
import assert from 'node:assert/strict'
import {preload,targets,segment,analysis,paused,measure} from './plus-launch.mjs'
import {quick} from './plus-quick.mjs'

const cdn='https://prd-game-a-gbf.akamaized.net/assets/1234567890/'
const path=cdn+'css/common/index.css'
test('只给匹配站点的版本化样式或核心脚本推导两条启动依赖',()=>{
  const links=targets(path,'gbf.game.mbga.jp')
  assert.deepEqual([cdn+'js/vendor/require.js',cdn+'js/require-config.js'],links)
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
  assert.deepEqual([[1,225,110,95,275,50,200,20,2]],rows)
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
