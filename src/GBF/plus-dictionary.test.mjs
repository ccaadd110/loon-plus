import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {dictionary} from './plus-dictionary.mjs'

const zh=n=>({key:'https://blhx.danmu9.com/blhxfy/data/ui/list.csv?lacia=123ab'+n,kind:'zh'})
function setup(){
  let hits=0
  const dict=dictionary({hit:()=>hits++})
  return {dict,hits:()=>hits}
}
function response(item,extra={}){
  const res=new Response('abc,def',{headers:{'content-type':'text/csv',...extra}})
  Object.defineProperty(res,'url',{value:item.key})
  return res
}
const entry=(item,size=12)=>({...item,blob:new Blob([new Uint8Array(size)]),type:'text/csv',expiry:Date.now()+10000})

test('同一版译文的并发读取共享一次，调用者分别消费，换版本不混用',async()=>{
  const {dict,hits}=setup(),item=zh(1)
  let count=0
  async function get(){count++;return response(item)}
  const batch=await Promise.all([dict.use(item,get),dict.use(item,get),dict.use(item,get)])
  assert.equal(1,count)
  assert.equal(2,hits())
  assert.equal(3,new Set(batch).size)
  assert.deepEqual(['abc,def','abc,def','abc,def'],await Promise.all(batch.map(v=>v.text())))
  await dict.use(zh(2),get)
  assert.equal(2,count)
})
test('内存复用、容量与有效期受限，清除后已开始的读写不会重新填充',async()=>{
  const {dict}=setup(),item=zh(1)
  let count=0,save
  async function read(remember) {
    save=remember;count++
    remember(entry(item))
    return response(item)
  }
  await dict.use(item,read)
  assert.equal(12,(await (await dict.use(item,read)).blob()).size)
  assert.equal(1,count)
  assert.match(dict.info(),/译文内存复用 1/)
  dict.clear()
  save(entry(item))
  await dict.use(item,read)
  assert.equal(2,count)
  save({...entry(item),expiry:Date.now()-1})
  for(let i=0;i<9;i++)await dict.use(zh(i+2),async put=>{
    put(entry(zh(i+2),250000))
    return response(zh(i+2))
  })
  assert.ok(dict.bytes()<=1048576)
  await dict.use(item,read)
  assert.equal(3,count)
  dict.clear()
  assert.equal(0,dict.bytes())
})
test('禁止缓存、重定向、异常、过期及跨代请求都独立回退',async()=>{
  for(const extra of [{'cache-control':'no-store'},{'cache-control':'private'},{'vary':'*'},{'content-type':'text/html'}]){
    const {dict}=setup(),item=zh(4)
    let count=0
    const get=async remember=>{count++;remember({...entry(item),expiry:0});return response(item,extra)}
    await Promise.all([dict.use(item,get),dict.use(item,get)])
    assert.equal(2,count)
    assert.equal(0,dict.bytes())
  }
  const {dict}=setup(),item=zh(3)
  const bad=async()=>{throw Error('offline')}
  const good=async()=>response(item)
  const jobs=await Promise.allSettled([dict.use(item,bad),dict.use(item,good)])
  assert.deepEqual(['rejected','fulfilled'],jobs.map(v=>v.status))
  const raw=async()=>response(zh(2))
  const second=async()=>response(item)
  assert.equal(item.key,(await Promise.all([dict.use(item,raw),dict.use(item,second)]))[1].url)
})
