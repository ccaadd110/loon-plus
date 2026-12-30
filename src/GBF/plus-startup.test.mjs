import {test} from 'node:test'
import assert from 'node:assert/strict'
import {blocked,lateness,startupNumbers,translated} from './plus-startup.mjs'
import {destination,handoff} from './plus-handoff.mjs'
import {missing} from './plus-phases.mjs'
import {slice} from './plus-adaptive-warm.mjs'
import {adjust,tuning} from './plus-adaptive.mjs'

test('唤醒延迟裁剪到首次调用，不把请求后的等待或单独掉帧归因于主线程',()=>{
  const s={begin:10,ticks:[{from:60,to:73},{from:150,to:210},{from:250,to:1100}],due:1140}
  assert.deepEqual([350,2,240,590],lateness(s,600))
  assert.deepEqual([0,0,missing,missing],lateness(s,31))
  assert.deepEqual([60,1,140,200],lateness(s,210))
  assert.equal(missing,lateness(s,undefined)[0])
  assert.deepEqual([190,1,1130,1320],lateness({...s,ticks:[]},1330))
})
test('汉化等候窗口不是实际执行量，缺少资源或脚本归因时保留未测',()=>{
  const s={source:1,calls:[],doc:{download:200,loaded:500,interactive:320,dom:507}}
  translated(s,10,50)
  translated(s,null,80)
  assert.deepEqual([200,500,180,missing,1,10,80,320,507],startupNumbers(s).slice(0,9))
  s.doc.download=undefined
  assert.equal(missing,startupNumbers(s)[2])
  s.source=2
  assert.equal(missing,startupNumbers(s)[1])
})
test('维护仅在进场前三秒避让，点击候选、已就绪和离开场景不推迟',()=>{
  const s={route:77}
  assert.ok(blocked(s,3076))
  assert.ok(!blocked(s,3077))
  for(const key of ['closed','candidate','write'])assert.ok(!blocked({...s,[key]:true},134))
  assert.equal(1,s.delayed)
})
test('读到四张战斗图后让出一个时间片，不反复推迟同一批',async()=>{
  const place={name:'fight',round:{reads:4}}
  assert.equal(undefined,slice({...place,name:'home'}))
  await slice(place)
  assert.equal(1,place.round.slices)
  assert.equal(undefined,slice(place))
  place.round.reads=8
  await slice(place)
  assert.equal(2,place.round.slices)
})
test('战斗预热按三轮有效样本调节，保留上限与其他场景策略',()=>{
  function forecast(used,byCount) {
    let state=tuning(undefined,'fight')
    for(let i=0;i<3;i++)state=adjust(state,{amount:24,prepared:24,units:4,used,byCount,bySize:0})
    return state.amount
  }
  assert.equal(32,forecast(18,28))
  assert.equal(20,forecast(6,41))
  assert.equal(28,forecast(15,14))
  assert.equal(24,forecast(18,0))
})
test('跨页只接受明确的结算和救援路径，超时或非预期路由丢弃',()=>{
  assert.equal(3,destination('#resultmulti/11'))
  assert.equal(4,destination('#quest/assist'))
  assert.equal(0,destination('#mypage'))
  for(const payload of ['bad','[]',JSON.stringify([Date.now()-1,2,2,1,2]),JSON.stringify([Date.now()+700000,2,2,1,2])]){
    let cleared=false
    const h=handoff({getItem:()=>payload,removeItem:()=>{cleared=true}},()=>assert.fail())
    h.resume('#quest/assist',0)
    assert.ok(cleared)
    assert.ok(!h.active())
  }
})
test('存储不可用仍可继续游戏',()=>{
  const h=handoff(undefined,()=>assert.fail())
  h.resume('#quest/assist',0)
  assert.equal(false,h.active())
})
