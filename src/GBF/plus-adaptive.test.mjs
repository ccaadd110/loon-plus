import test from 'node:test'
import {strict as assert} from 'node:assert'
import {tuning,adjust,quota,completed} from './plus-adaptive.mjs'
import {ranked,normalize,collect} from './plus-observed.mjs'

const full={prepared:12,used:12,byCount:8,bySize:0}
function visits(start,one,n) {
  let state=start
  for (let i=0;i<n;i++) {
    const {amount,units}=state
    const prepared=Math.min(amount,one.prepared)
    const used=Math.round(one.used*prepared/one.prepared)
    state=adjust(state,{...one,amount,units,prepared,used})
  }
  return state
}
test('连续三轮有遗漏才加量，恰好覆盖不扩容，低利用率缩减',()=>{
  const base=tuning()
  assert.deepEqual([12,4,1048576],[base.amount,base.units,quota(base)])
  const partial=visits(base,full,2)
  assert.equal(12,partial.amount)
  assert.equal(2,partial.visits)
  const next=visits(tuning(JSON.parse(JSON.stringify(partial))),full,1)
  assert.deepEqual([16,4,0],[next.amount,next.units,next.visits])
  assert.equal(12,visits(base,{...full,byCount:0},6).amount)
  assert.equal(12,visits(base,{...full,byCount:2},6).amount)
  assert.equal(8,visits(base,{...full,used:6},3).amount)
  assert.equal(12,visits(base,{...full,used:7},3).amount)
})
test('张数与容量各自响应，张数 4–48，容量 0.5–3 MiB',()=>{
  const large={...full,prepared:5,used:4,byCount:0,bySize:6}
  const pressure=visits(tuning(),large,3)
  assert.deepEqual([12,5],[pressure.amount,pressure.units])
  assert.equal(48,visits(tuning(),full,60).amount)
  assert.equal(3145728,quota(visits(tuning(),large,60)))
  const low=visits(tuning(),{...full,used:0},60)
  assert.deepEqual([4,524288],[low.amount,quota(low)])
})
test('不接收损坏的预算、无预热样本或另一标签的旧预算',()=>{
  for(const value of [null,'',{}, {amount:49,units:5},{amount:19,units:5},{amount:4,units:20}]) {
    assert.deepEqual(tuning(),tuning(value))
  }
  const budget=visits(tuning(),full,3)
  assert.deepEqual(budget,adjust(budget,{...full,amount:12,units:4}))
  assert.deepEqual(budget,adjust(budget,null))
  const base={...budget,visits:2,prepared:10,used:11}
  assert.deepEqual(budget,tuning(base))
})
test('不把中途取消、没有实际显示、无候选的访问计入调整',()=>{
  const place={name:'fight',keys:new Map([['file',1]]),round:{...full,done:true},state:tuning()}
  assert.equal(12,completed(place).prepared)
  for(const round of [{...full},{...full,done:true,prepared:0},{...full,done:true,blocked:true}]) {
    assert.equal(null,completed({...place,round}))
  }
  assert.equal(null,completed({...place,keys:new Map()}))
})
test('老索引可直接读取，白名单校验并丢弃不相关信息',()=>{
  const prev=[{url:'img',score:8,other:'private'},{url:'img',score:8},{url:'outside',score:5},null]
  const rows=normalize(prev,url=>url==='img')
  assert.deepEqual([{url:'img',age:0,lag:0,score:8}],rows)
  assert.deepEqual([],normalize({},()=>true))
})
test('按使用频率、最近出现和本地读图耗时排列，重复显示不会反复加分',()=>{
  const keys=new Map([['fast',1],['slow',75],['frequent',1]])
  const before=[{url:'frequent',score:9,age:0,lag:0},{url:'stale',score:3,age:2,lag:0}]
  const sorted=ranked(before,keys)
  assert.deepEqual(['frequent','slow','fast','stale'],sorted.map(r=>r.url))
  assert.equal(10,sorted[0].score)
  assert.equal(3,sorted.at(-1).age)
  assert.equal(2,sorted.at(-1).score)
})
test('晚到的常用图和慢读图也有机会进入名单，最多 128 张，不留 Blob',()=>{
  const place={keys:new Map(),prior:new Map([['fav',{score:10,age:0,lag:0}]])}
  const row={blob:{size:12000},delay:2}
  for (let i=0;i<150;i++) collect(place,'img'+i,row)
  collect(place,'fav',row)
  collect(place,'slow',{...row,delay:96})
  collect(place,'slow',{...row,delay:3})
  assert.equal(128,place.keys.size)
  assert.ok(place.keys.has('fav'))
  assert.equal(96,place.keys.get('slow'))
  assert.equal(128,ranked([],place.keys).length)
  assert.ok(!JSON.stringify(ranked([],place.keys)).includes('blob'))
})
