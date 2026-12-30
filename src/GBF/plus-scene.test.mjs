import test from 'node:test'
import {strict as assert} from 'node:assert'
import {sceneOf,benefits,shortlist,eligible,slots} from './plus-scene.mjs'

test('按入口粗分类，不拿参数或战斗编号分组',()=>{
  assert.equal('home',sceneOf('#mypage'))
  assert.equal('rescue',sceneOf('#quest/assist?tab=2'))
  assert.equal('party',sceneOf('#party/index/2'))
  assert.equal('fight',sceneOf('#raid_multi/11111111111'))
  assert.equal('fight',sceneOf('#raid/11111111111'))
  for (const path of ['#raid_result','#quest/supporter/1','#login','#resultmulti/123','#quest/assistant','#battle_result','']) {
    assert.equal('',sceneOf(path))
  }
})

const file=(n,size=65536)=>({url:'url'+n,size,expiry:100})
test('单图大小和有效期限制，跳过不可验证的素材',()=>{
  const allow=value=>value.startsWith('url')
  assert.equal(true,eligible(file(1,262144),allow,10))
  for(const row of [file(0,0),file(2,262145),null,{...file(1),url:'bad'},{...file(1),expiry:10}]) {
    assert.equal(false,eligible(row,allow,10))
  }
})

test('每个场景最多 24 个图片索引，重复访问受限，最近使用优先',()=>{
  const previous=[{url:'url1',score:4},{url:'url0',score:2}]
  const keys=['url0','url2','url2',...Array.from({length:32},(_,i)=>'url'+(3+i))]
  const list=shortlist(previous,keys)
  assert.equal(24,list.length)
  assert.equal(24,new Set(list.map(r=>r.url)).size)
  assert.deepEqual([{url:'url0',score:3},{url:'url1',score:3}],list.slice(0,2))
  assert.equal(2,list.find(r=>r.url==='url2').score)
  assert.deepEqual(['url','score'],Object.keys(list[0]))
  assert.ok(!list.some(r=>!Number.isFinite(r.score)))
})

test('只给同一份预热且已实际复用的图片记一次收益',()=>{
  const meter=benefits()
  const blob=new Blob(['abc'])
  const value={blob,memory:true}
  meter.prepared('party','a',blob)
  meter.used('b',value)
  meter.used('a',{blob,memory:false})
  meter.used('a',{blob:new Blob(['abc']),memory:true})
  assert.equal(0,meter.total.used)
  for(let i=0;i<50;i++)meter.used('a',value)
  assert.deepEqual({prepared:1,used:1,bytes:3},meter.total)
  meter.prepared('common','b',new Blob(['other']))
  assert.equal(2,meter.total.prepared)
  assert.ok(meter.rows().join(' ').includes('50%'))
  assert.ok(meter.rows().join(' ').includes('免前台读库 1 次'))
  assert.ok(meter.details().some(s=>s.includes('编成') && s.includes('1 / 1')))
  assert.ok(!meter.rows().join(' ').includes('NaN'))
})

test('跨场景失效不误记，预热数为 0 时不宣称有收益',()=>{
  const meter=benefits(),blob=new Blob(['abc'])
  meter.prepared('home','a',blob)
  meter.release()
  meter.used('a',{blob,memory:true})
  assert.equal(0,meter.total.used)
  assert.ok(!benefits().rows().join(' ').includes('NaN'))
  assert.deepEqual(['home','rescue','party','fight'],Object.keys(slots))
})
