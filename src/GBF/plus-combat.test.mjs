import test from 'node:test'
import assert from 'node:assert/strict'
import {tuning,adjust} from './plus-adaptive.mjs'
import {normalize,ranked} from './plus-observed.mjs'
import {choose} from './plus-prediction.mjs'

const start=()=>tuning(undefined,'fight')
function run(s,sample,n=3) {
  for (let i=0;i<n;i++) s=adjust(s,{amount:s.amount,units:s.units,byCount:0,bySize:0,...sample})
  return s
}
test('战斗独立起点，迁入旧预算一次，保留原本较高的配置',()=>{
  assert.equal(24,start().amount)
  assert.equal(12,tuning(undefined,'home').amount)
  assert.equal(24,tuning(tuning(),'fight').amount)
  assert.equal(36,tuning({...tuning(),amount:36},'fight').amount)
  const down=run(start(),{prepared:24,used:2})
  assert.equal(20,down.amount)
  assert.deepEqual(down,tuning(down,'fight'))
  assert.equal(12,tuning({...down,amount:96},'rescue').amount)
})
test('日志中 6/12 用到、遗漏 66，优先补量；全错回收一档；战斗不超过 96',()=>{
  const log={prepared:12,used:6,byCount:66}
  assert.equal(24,run(start(),log,2).amount)
  assert.equal(28,run(start(),log).amount)
  assert.equal(96,run(start(),log,90).amount)
  assert.equal(20,run(start(),{...log,used:0}).amount)
  const full=run(start(),{...log,byCount:0,bySize:66})
  assert.deepEqual([24,5],[full.amount,full.units])
})
test('最近三场重复的小图优先于陈旧高分图，去重并兼容旧数据',()=>{
  const past=[{url:'old',score:12,age:0,lag:60}]
  let list=past
  for(let i=0;i<3;i++) list=ranked(list,new Map([['now',0]]),'fight')
  assert.equal('now',normalize(list,()=>true)[0].url)
  assert.equal(7,list[0].recent)
  assert.equal(undefined,ranked(past,new Map([['now',0]]),'home')[0].recent)
})
test('大动画按真实复用热度排序，给前台留空间',()=>{
  const rows=[0,3,8,5].map((heat,i)=>({url:'/sp/cjs/'+i,heat,size:450000,expiry:1}))
  const api={accept:()=>true,present:()=>false,room:()=>8000000}
  const args={scene:'fight',known:[],rows,now:0}
  assert.deepEqual([8,5],choose(api,args).large.map(x=>x.heat))
  assert.equal(0,choose({...api,room:()=>500000},args).large.length)
})

test('高复用且仍有条数遗漏才突破 96，战斗最多 128，回落时不再加量',()=>{
  const high={prepared:96,used:92,byCount:20}
  const state={...start(),amount:96}
  assert.equal(96,run(state,high,2).amount)
  assert.equal(104,run(state,high).amount)
  assert.equal(128,run(state,high,30).amount)
  assert.equal(96,run(state,{...high,used:70}).amount)
  assert.equal(96,run(state,{...high,byCount:0}).amount)
})
