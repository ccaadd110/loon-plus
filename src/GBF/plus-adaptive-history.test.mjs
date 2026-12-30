import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {adaptiveBook} from './plus-adaptive-history.mjs'
import {tuning} from './plus-adaptive.mjs'

function sample(name) {
  const keys=new Map([['img',50],['not-allowed',50]])
  const round={done:true,prepared:12,used:11,byCount:6,bySize:0}
  return {name,state:tuning(undefined,name),round,keys}
}
test('本地存储暂不可用时只在内存调整，各场景互不串用，清空即复位',async()=>{
  const api={accept:url=>url==='img',db:{transaction(){throw Error('no store')}}}
  let errors=0
  const book=adaptiveBook(api,()=>errors++)
  for (let i=0;i<3;i++) await book.learn(sample('home'))
  await book.learn(sample('fight'))
  await book.learn(sample('unknown'))
  const home=await book.read('home')
  assert.equal(1,errors)
  assert.equal(true,book.limited())
  assert.deepEqual(['img'],home.images.map(r=>r.url))
  assert.equal(16,home.state.amount)
  assert.equal(24,(await book.read('fight')).state.amount)
  assert.equal(1,(await book.read('fight')).state.visits)
  assert.equal(0,(await book.read('unknown')).images.length)
  book.clear()
  assert.equal(false,book.limited())
  assert.deepEqual({images:[],state:tuning()},await book.read('home'))
})

test('清空后到达的旧失败事件不会禁用新一轮存储',async()=>{
  let request,errors=0
  const api={accept:()=>true,db:{transaction(){
    return {objectStore:()=>({get:()=>{request={};return request}})}
  }}}
  const book=adaptiveBook(api,()=>errors++)
  const job=book.read('home')
  book.clear()
  request.onerror()
  await job
  assert.equal(false,book.limited())
  assert.equal(0,errors)
})
