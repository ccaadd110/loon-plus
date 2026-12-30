import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {indexRows,sceneBook,sceneKey} from './plus-scene-history.mjs'

const valid=url=>/^asset[0-9]+$/.test(url)
const asset=n=>({url:'asset'+n,score:2})

test('索引仅含受限的图片键和分数，拒绝异常值、额外字段及重复项',()=>{
  const old=[{...asset(1),id:'private'},asset(1),null,{}, {url:'login',score:1},
    {url:'asset2',score:0},{url:'asset3',score:13},{url:'asset4',score:1.1}]
  assert.deepEqual([asset(1)],indexRows(old,valid))
  assert.deepEqual([],indexRows('broken',valid))
  assert.equal(24,indexRows(Array.from({length:50},(_,i)=>asset(i)),valid).length)
  for (const name of ['', 'other','__proto__','home/1','constructor']) assert.equal(undefined,sceneKey(name))
  assert.equal('gbf-plus-scene-v1:fight',sceneKey('fight'))
})

test('图库不可写时退回本页学习，分场景隔离，清空后不再复用',async()=>{
  let faults=0
  const db={transaction(){throw Error('unavailable')}}
  const book=sceneBook({db,accept:valid},()=>faults++)
  await book.learn({name:'fight',keys:new Set(['asset1','private'])})
  await book.learn({name:'rescue',keys:new Set(['asset2'])})
  await book.learn({name:'login',keys:new Set(['asset3'])})
  assert.deepEqual([asset(1)],await book.read('fight'))
  assert.deepEqual([asset(2)],await book.read('rescue'))
  assert.deepEqual([],await book.read('home'))
  assert.deepEqual([],await book.read('login'))
  assert.ok(faults>0)
  book.clear()
  assert.deepEqual([],await book.read('fight'))
})
