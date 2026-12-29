import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {assemble} from './trial-build.mjs'

const src=assemble()
function section(from,to){
  const a=src.indexOf(from),b=src.indexOf(to,a)
  assert.ok(a>=0&&b>a,from)
  return src.slice(a,b)
}
function database(onread) {
  let count=0
  function transaction(){
    count++
    const listeners=[]
    const tx={addEventListener(event,fn){if(event==='abort')listeners.push(fn)}}
    const abort=()=>[...listeners,tx.onabort].forEach(fn=>fn?.())
    tx.objectStore=store=>({get(key){
      const req={}
      queueMicrotask(()=>{
        const result=onread(store,key)
        if(result===false)return abort()
        req.result=result
        req.onsuccess()
      })
      return req
    }})
    return tx
  }
  return {transaction,count:()=>count}
}
const helper=readFileSync(new URL('trial-runtime.js',import.meta.url),'utf8')
function setup(onread){
  const window={}
  runInNewContext(helper,{window,performance,document:{}})
  const state={db:database(onread),runtime:window.__gbfRuntime7(),pool:null,visual:null,performance,
    groups:new Map(),observed:new Set(),epoch:0,used:0,mb:1048576,bypass:false,cssStats:{failed:0,batches:0},
    isKnown:()=>true,update(){},navigator:{connection:{saveData:true}},usable:Boolean,
    renewForUse:(_,v)=>v,bindImage:async()=>{},loading:null}
  const code=section('function pictureAt','const pool=window.')+
    section('function install(link)','function fallback(event)')
  const init=src.indexOf('function install(link)')
  const extra=src.slice(src.indexOf('function classifySheet(entry)'),init)
  const start=runInNewContext(extra+code+
    ';(n)=>{install({sheet:{cssRules:Array.from({length:n},(_,i)=>i)}});return loading}',state)
  state.indexRule=i=>state.groups.set(i,[])
  return {state,start}
}
test('33 张背景用 9 个只读事务，保持最多两张并行解码，兼容合并图片',async()=>{
  const {state,start}=setup((store,key)=>store==='usage'?'shared':key%2?{pool:'p'}:{blob:'single'})
  const seen=new Set()
  let busy=0,peak=0
  state.bindImage=async(key,entry)=>{
    assert.equal(entry.blob,key%2?'shared':'single')
    seen.add(key)
    peak=Math.max(peak,++busy)
    await new Promise(ok=>setImmediate(ok))
    busy--
  }
  await start(33)
  assert.equal(seen.size,33)
  assert.equal(peak,2)
  assert.equal(state.db.count(),9)
  assert.equal(state.cssStats.batches,9)
  assert.equal(state.cssStats.failed,0)
})
test('中止批次不会挂起其他批次，后续读取可以恢复',async()=>{
  const {state,start}=setup((_,key)=>key<4?false:{blob:'ok'})
  let n=0
  state.bindImage=async()=>n++
  await start(8)
  assert.equal(n,4)
  assert.equal(state.cssStats.failed,4)
})
test('批内背景与普通图片同时读取相同网址时只查库一次，手动查重另读',async()=>{
  let reads=0
  const {state,start}=setup((_,key)=>{if(key===2)reads++;return {blob:'same'}})
  const done=start(4)
  const entry=await state.pictureAt(2)
  await done
  assert.equal(entry.blob,'same')
  assert.equal(reads,1)
  assert.equal(state.db.count(),1)
  await state.pictureAt(2,false)
  assert.equal(reads,2)
  assert.equal(state.db.count(),2)
  assert.equal(state.cssStats.batches,1)
})
test('暂停后不绑定迟到图片，也不继续打开下一批事务',async()=>{
  const {state,start}=setup(()=>({blob:'ok'}))
  let n=0
  state.bindImage=async()=>n++
  const done=start(33)
  state.epoch++
  await done
  assert.equal(n,0)
  assert.ok(state.db.count()<=1)
})
