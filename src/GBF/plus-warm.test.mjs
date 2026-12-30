import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {benefits} from './plus-scene.mjs'
import {hintOf,plan,preload} from './plus-warm.mjs'

const row=(name,size=65536)=>({
  url:'https://example.test/assets/img/sp/'+name+'.png',size,expiry:Date.now()+60000,heat:1,used:50
})
function fixture() {
  const hot=new Map(),reads=[],meter=benefits(),busy=new Set()
  let live=true
  const api={live:()=>live,accept:k=>k.startsWith('https://example.test/assets/img/'),
    present:k=>hot.has(k)||busy.has(k),valid:e=>!!e && e.expiry>Date.now(),
    remember(k,e){hot.set(k,e);return true},
    async read(key){
      reads.push(key)
      return {blob:new Blob([new Uint8Array(65536)]),expiry:Date.now()+5000}
    }}
  return {hot,meter,reads,busy,api,stop:()=>{live=false}}
}
test('只从公开素材目录识别场景，不用文件名猜测战斗',()=>{
  assert.equal('home',hintOf(row('mypage/sky').url))
  assert.equal('party',hintOf(row('party/icon').url))
  assert.equal('rescue',hintOf(row('quest/assist/icon').url))
  assert.equal('fight',hintOf(row('raid/icon').url))
  assert.equal('',hintOf(row('ui/raid_mypage').url))
  assert.equal('',hintOf(row('quest/supporter/sky').url))
})

test('已学到的图优先于目录和通用热图，同一网址只入队一次',()=>{
  const one=row('common/1'),two=row('party/icon'),three=row('ui/3')
  const elsewhere=row('raid/boss')
  const start=plan('party',[one],[three,two,one,elsewhere])
  assert.deepEqual([one.url,two.url,three.url],start.map(x=>x.url))
  assert.deepEqual(['party','party','common'],start.map(x=>x.group))
  assert.equal(0,plan('party',[],[elsewhere]).length)
  assert.equal(1,plan('',[],[elsewhere]).length)
})

test('每轮包括通用图在内最多 12 次读图，不动已经在内存或下载中的图',async()=>{
  const ctx=fixture(), list=Array.from({length:19},(_,i)=>row('party/'+i))
  ctx.hot.set(list[0].url,{})
  ctx.busy.add(list[1].url)
  await preload(ctx.api,plan('party',list,[]),ctx.meter)
  assert.equal(12,ctx.meter.total.prepared)
  assert.deepEqual(list.slice(2,14).map(v=>v.url),ctx.reads)
  assert.equal(0,ctx.meter.total.used)
  ctx.meter.used(list[2].url,{memory:true,...ctx.hot.get(list[2].url)})
  assert.equal(1,ctx.meter.total.used)
})

test('预热被前台抢先，切页、暂停、过期及无效条目均不记收益',async()=>{
  const ctx=fixture(),list=Array.from({length:16},(_,i)=>row('party/'+i))
  list[0].expiry=0
  list[1].size=262145
  list[2].url='https://other.test/secret'
  const read=ctx.api.read
  ctx.api.read=async key=>{
    const entry=await read(key)
    if (key===list[3].url) ctx.busy.add(key)
    if (key===list[4].url) entry.expiry=0
    if (key===list[5].url) ctx.stop()
    return entry
  }
  await preload(ctx.api,plan('party',list,[]),ctx.meter)
  assert.deepEqual(list.slice(3,6).map(r=>r.url),ctx.reads)
  assert.equal(0,ctx.meter.total.prepared)
  assert.equal(0,ctx.hot.size)
})

test('以实际大小限制单张和总量，错误索引不挤占缓存',async()=>{
  const ctx=fixture(),list=Array.from({length:18},(_,i)=>row('party/'+i))
  const read=ctx.api.read
  ctx.api.read=async key=>{
    const entry=await read(key)
    entry.blob=new Blob([new Uint8Array(262144+(key===list[0].url?1:0))])
    return entry
  }
  await preload(ctx.api,plan('party',list,[]),ctx.meter)
  assert.equal(4,ctx.meter.total.prepared)
  assert.equal(1048576,ctx.meter.total.bytes)
  assert.equal(false,ctx.hot.has(list[0].url))
})
