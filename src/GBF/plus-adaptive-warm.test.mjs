import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {benefits} from './plus-scene.mjs'
import {tuning} from './plus-adaptive.mjs'
import {begin,serve,attribute,adaptiveWarm} from './plus-adaptive-warm.mjs'

function session(size=8000) {
  const hot=new Map(),reads=[],meter=benefits(),place={name:'home',state:tuning(),round:begin()}
  const busy={active:false,live:true,space:32*1048576}
  const api={busy:()=>busy.active,live:()=>busy.live,accept:()=>true,
    valid:x=>!!x,present:k=>hot.has(k),room:()=>busy.space,
    async read(k){
      assert.equal(false,busy.active)
      reads.push(k)
      return {blob:{size}}
    },
    remember(k,value){hot.set(k,value);return true}}
  const rows=Array.from({length:60},(_,i)=>({url:'img'+i,size,group:'home',expiry:Date.now()+600000}))
  const load=()=>serve(api,{place,meter},rows)
  return {api,place,meter,rows,load,reads,hot,busy}
}

test('按当前场景上限预热，前台忙时先等待，中途取消后不再读图',async()=>{
  const p=session()
  p.busy.active=true
  const task=p.load()
  assert.equal(0,p.reads.length)
  setTimeout(()=>{p.busy.active=false},25)
  await task
  assert.equal(12,p.reads.length)
  assert.equal(12,p.meter.total.prepared)
  assert.ok(p.place.round.yields>0)
  const changed=session()
  changed.busy.active=true
  const canceled=changed.load()
  changed.busy.live=false
  await canceled
  assert.equal(0,changed.reads.length)
})

test('容量限制单独识别，绝不为预热挤出前台图片',async()=>{
  const p=session(128*1024)
  await p.load()
  assert.equal(8,p.reads.length)
  assert.equal(1048576,p.meter.total.bytes)
  attribute(p.place,'img8',{blob:{size:128*1024}})
  assert.equal(1,p.place.round.bySize)
  assert.equal(0,p.place.round.byCount)
  const tight=session()
  tight.busy.space=100
  await tight.load()
  assert.equal(0,tight.reads.length)
  assert.ok(tight.place.round.blocked)
})

test('只记本轮未预热且确实读库显示的候选，不误算下载、热图、重复和无关图片',async()=>{
  const p=session()
  await p.load()
  const row={blob:{size:8000}}
  attribute(p.place,'img16',{...row,fresh:true})
  attribute(p.place,'img17',{...row,memory:true})
  attribute(p.place,'other',row)
  attribute(p.place,'img11',row)
  for (let i=0;i<10;i++) attribute(p.place,'img12',row)
  assert.equal(1,p.place.round.byCount)
  assert.equal(0,p.place.round.bySize)
  const image={...p.hot.get('img3'),memory:true}
  for (let i=0;i<12;i++) {
    const credited=p.meter.used('img3',image)
    attribute(p.place,'img3',{...image,credited})
  }
  assert.equal(1,p.place.round.used)
  assert.equal(1,p.meter.total.used)
})

test('单轮张数和容量按实际档位生效；多个分批不能重复占用额度',async()=>{
  const p=session(65536)
  p.place.state=tuning({amount:48,units:12})
  await serve(p.api,p,p.rows.slice(0,17))
  await serve(p.api,p,p.rows.slice(17))
  assert.equal(48,p.reads.length)
  assert.equal(3*1048576,p.meter.total.bytes)
})

test('读图期间前台抢占内存，预热不挤占缓存，也不把抢占当成额度不足',async()=>{
  const p=session(),read=p.api.read
  p.api.read=async key=>{
    const row=await read(key)
    p.busy.space=1
    return row
  }
  await p.load()
  assert.equal(1,p.reads.length)
  assert.equal(0,p.hot.size)
  assert.ok(p.place.round.blocked)
  assert.equal(0,p.place.round.misses.size)
})

test('前台请求插队后，下一张图等它完成，预热只记一次让路',async()=>{
  const p=session(),read=p.api.read
  p.api.read=async key=>{
    const value=await read(key)
    if (p.reads.length===1) {
      p.busy.active=true
      setTimeout(()=>{p.busy.active=false},37)
    }
    return value
  }
  await p.load()
  assert.equal(12,p.hot.size)
  assert.equal(1,p.place.round.yields)
})

test('通用热图计入总收益但不改变具体场景的调整结果',async()=>{
  const p=session()
  for (const row of p.rows) row.group='common'
  await p.load()
  assert.equal(12,p.meter.total.prepared)
  assert.equal(0,p.place.round.prepared)
  assert.equal(0,p.place.round.misses.size)
})

test('学到 4 张常用图后不再用无关热图补足预算，热图已在内存时也不补读',async()=>{
  const p=session()
  let scans=0
  const items=p.rows.slice(0,4)
  const table={
    get(url) {
      const op={result:items.find(row=>row.url===url)}
      queueMicrotask(()=>op.onsuccess())
      return op
    },
    index(){scans++;throw Error('不应补入无关热图')}
  }
  p.api.db={transaction:()=>({objectStore:()=>table})}
  const profile={images:items,state:tuning({amount:32,units:2})}
  const options=()=>({place:{name:'home',round:begin()},profile,initial:true})
  await adaptiveWarm(p.api,options(),p.meter)
  await adaptiveWarm(p.api,options(),p.meter)
  assert.equal(0,scans)
  assert.equal(4,p.reads.length)
})

test('内存不足跳过大图继续试小图，内存、条数与前台等待分开计数',async()=>{
  const p=session(40)
  p.busy.space=60
  await serve(p.api,p,[{...p.rows[0],size:80},p.rows[1]])
  assert.deepEqual(['img1'],p.reads)
  assert.equal(1,p.place.round.noBytes)
  assert.equal(0,p.place.round.yields)
  assert.ok(p.place.round.blocked)
  const full=session()
  full.api.hot=new Map(Array.from({length:256},(_,i)=>[i,{}]))
  full.busy.space=0
  await full.load()
  assert.equal(1,full.place.round.noSlots)
  assert.equal(0,full.reads.length)
})

test('记住的图已经在内存或正由前台加载时，不重复读取且列明原因',async()=>{
  const p=session()
  const images=p.rows.slice(0,3)
  p.api.hot=p.hot
  p.hot.set(images[0].url,{})
  p.hot.set(images[1].url,{})
  p.api.present=()=>true
  const profile={images,state:tuning()}
  await adaptiveWarm(p.api,{place:p.place,profile,initial:true},p.meter)
  assert.equal(2,p.place.round.inMemory)
  assert.equal(1,p.place.round.loading)
  assert.equal(0,p.reads.length)
  assert.ok(!p.place.round.blocked)
})

test('上一页预测进入本场景的图共用张数、容量和实际使用次数，不重复计入本地读库',async()=>{
  const p=session(65536),images=p.rows.slice(0,24)
  const table={get(url) {
    const op={result:images.find(row=>row.url===url)}
    queueMicrotask(()=>op.onsuccess())
    return op
  }}
  const opts={place:p.place,profile:{images,state:tuning()},initial:false}
  p.api.db={transaction:()=>({objectStore:()=>table})}
  p.api.hot=p.hot
  p.api.claim=(key,scene)=>scene==='home'
  for (const row of images.slice(0,10)) p.hot.set(row.url,{blob:{size:row.size},expiry:row.expiry})
  p.place.round.arrived.set('img0',65536)
  await adaptiveWarm(p.api,opts,p.meter)
  assert.equal(2,p.reads.length)
  assert.equal(10,p.place.round.advanced)
  assert.equal(12,p.place.round.prepared)
  assert.equal(12*65536,p.place.round.bytes)
  assert.equal(1,p.place.round.used)
  assert.equal(2,p.meter.total.prepared)
  const shown={memory:true,blob:p.hot.get('img1').blob}
  for (let i=0;i<5;i++) attribute(p.place,'img1',shown)
  assert.equal(2,p.place.round.used)
  assert.equal(0,p.meter.total.used)
})
