import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {assemble} from './trial-build.mjs'

const src=assemble()
const expr=src.slice(src.indexOf('function exceeds('),src.indexOf('function prune('))
const vars=src.match(/const (?:mb|limit|maxFiles) = [^;]+;/g).join('\n')
function storage(drop=()=>{}){
  return runInNewContext(vars+'\n'+expr+';({maxFiles,limit,rank,refreshTime,evict,exceeds})',{drop})
}
test('2 GiB 与五万条按网址逻辑总量限制，独立于内存与样式表预算',()=>{
  const {maxFiles,limit,exceeds}=storage()
  assert.equal(maxFiles,50000)
  assert.equal(limit,2147483648)
  assert.equal(exceeds({count:maxFiles,bytes:limit}),false)
  assert.equal(exceeds({count:maxFiles+1,bytes:1}),true)
  assert.equal(exceeds({count:1,bytes:limit+1}),true)
  assert.equal((src.match(/used (?:\+ entry\.blob\.size )?>=? 16 \* mb/g)||[]).length,4)
  assert.ok(src.includes('hotSize > (visual?.totalMiB?.()||32) * mb'))
  assert.match(src,/result.blob.size > 3 \* mb/)
})
test('常用图优先，热度衰减，过旧图片不永久保留',()=>{
  const {rank,refreshTime}=storage()
  const clock=10*86400000
  const hot={used:clock-20000,heat:2}
  assert.ok(rank(hot)>rank({used:clock}))
  assert.ok(rank({used:clock-3*86400000,heat:80})<rank({used:clock}))
  let record
  const q={result:{used:clock-3*86400000,heat:7,pool:'existing'}}
  refreshTime({get:()=>q,put:r=>{record=r}},'key',{used:clock,hits:1})
  q.onsuccess()
  assert.equal(record.heat,5)
  assert.equal(record.pool,'existing')
})
test('越过条目或容量上限时从最旧的有限窗口淘汰低频图',()=>{
  const removed=[]
  const {evict}=storage((_,row,totals)=>{
    removed.push(row.url)
    totals.count--
    totals.bytes-=row.size
  })
  const index={getAll(_,n){
    assert.equal(n,64)
    const q={result:[{url:'hot',used:1,size:20,heat:4},{url:'cold',used:2,size:20}]}
    queueMicrotask(()=>q.onsuccess())
    return q
  }}
  const tx={objectStore:()=>({index:()=>index})}
  return Promise.all([{bytes:2147483649,count:5},{bytes:1,count:50001}]
    .map(totals=>new Promise(ok=>evict(tx,totals,ok))))
    .then(()=>assert.deepEqual(removed,['cold','cold']))
})
