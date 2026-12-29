import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {assemble} from './trial-build.mjs'

const read=n=>readFileSync(new URL(n,import.meta.url),'utf8')
const display=read('trial-display.js').replace('/* decoder */',()=>read('trial-decoder.js'))
const code=assemble()
function part(a,b) {
  const start=code.indexOf(a),end=code.indexOf(b,start)
  assert.ok(start>=0 && end>start)
  return code.slice(start,end)
}
function clock() {
  let now=0
  const timers=new Map()
  function elapse(ms,freeze=false){
    now+=ms
    if(freeze)return
    for(const [fn,at] of timers) if(at<=now){timers.delete(fn);fn()}
  }
  return {elapse,Date:{now:()=>now},performance:{now:()=>now},
    setTimeout:(fn,ms)=>{const entry=()=>fn();timers.set(entry,now+ms);return entry},
    clearTimeout:fn=>timers.delete(fn)}
}
const picture=i=>({blob:new Blob([String(i)],{type:'image/png'}),expiry:900000})
function setup() {
  const document={head:{append(){}},createElement(){return {}},addEventListener(k,f){
    const previous=this[k]
    this[k]=()=>{previous?.();f()}
  }}
  const window={addEventListener(k,f){this[k]=f}}
  const starts=[],gates=[],revoked=[],t=clock()
  let cooled=0
  class Image {
    naturalWidth=64
    naturalHeight=64
    decode(){starts.push(this.url);return new Promise(done=>gates.push(done))}
  }
  const URL={createObjectURL:blob=>blob,revokeObjectURL:url=>revoked.push(url)}
  vm.runInNewContext(display+read('trial-runtime.js'),{Blob,document,window,URL,Image,...t})
  const api=window.__gbfDisplay5({set(url){this.url=url}},()=>{},()=>cooled++)
  const hide=value=>{document.hidden=value;document.visibilitychange()}
  return {api,starts,t,document,window,gates,hide,revoked,runtime:window.__gbfRuntime7(),cooled:()=>cooled}
}
const tick=()=>new Promise(done=>setImmediate(done))
test('20 张图短暂切后台时暂停剩余 16 项，返回复用原任务',async()=>{
  const {api,hide,t,starts,gates}=setup()
  const items=Array.from({length:20},(_,i)=>picture(i))
  const batch=items.map(p=>api.decoded(p))
  hide(true)
  gates.splice(0).forEach(ok=>ok())
  await tick()
  t.elapse(20000)
  assert.equal(starts.length,4)
  hide(false)
  batch.push(api.decoded(items[0]))
  for(let i=0;i<4;i++){gates.splice(0).forEach(ok=>ok());await tick()}
  const links=await Promise.all(batch)
  assert.equal(starts.length,20)
  assert.equal(links[0],links.at(-1))
  links.forEach(url=>api.release(url))
  t.elapse(180000)
  assert.ok(api.used()>0)
})
test('后台 30 秒缩减，3 分钟清空，计时器被冻结时返回补算',async()=>{
  const {api,hide,t,gates,cooled,window}=setup()
  for(let i=0;i<60;i++){
    const p=api.decoded(picture(i))
    gates.shift()()
    api.release(await p)
  }
  const before=api.used()
  window.pagehide()
  hide(true)
  t.elapse(29999)
  assert.equal(api.used(),before)
  t.elapse(1)
  assert.ok(api.used()>0&&api.used()<before)
  const late=api.decoded(picture('late'))
  t.elapse(151000,true)
  hide(false)
  window.pageshow()
  assert.equal(await late,null)
  assert.equal(api.used(),0)
  assert.equal(cooled(),1)
})
test('后台缩减优先保留常用图，深度释放也会清空常用区',async()=>{
  const {api,hide,t,gates,starts}=setup()
  const shared=picture('ui')
  async function draw(p){
    const link=api.decoded(p)
    gates.shift()?.()
    api.release(await link)
  }
  await draw(shared)
  await draw(shared)
  for(let i=0;i<60;i++)await draw(picture(i))
  hide(true)
  t.elapse(30000)
  hide(false)
  await draw(shared)
  assert.equal(starts.length,61)
  hide(true)
  t.elapse(180000)
  assert.equal(api.used(),0)
  hide(false)
  await draw(shared)
  assert.equal(starts.length,62)
})
test('后台计时正常时深度释放，返回才执行延期回调',()=>{
  const {api,t,hide,cooled}=setup()
  let calls=0
  hide(true)
  api.retry(()=>calls++)
  t.elapse(180000)
  assert.equal(cooled(),1)
  assert.equal(calls,0)
  hide(false)
  assert.equal(calls,1)
})
test('等待解码时优先动画贴图，取消被换掉的图，共用任务可提升优先级',async()=>{
  const {api,gates,starts}=setup()
  const batch=Array.from({length:4},(_,i)=>api.decoded(picture(i)))
  const css=picture('css'),ordinary=picture('img'),battle=picture('battle')
  batch.push(api.decoded(css,true),api.decoded(ordinary))
  const stale=api.decoded(picture('stale'),false,{priority:2,valid:()=>false})
  batch.push(api.decoded(battle,true),api.decoded(battle,false,{priority:2}))
  gates.shift()()
  await tick()
  assert.equal(starts[4],battle.blob)
  assert.equal(await stale,null)
  gates.splice(0).forEach(ok=>ok())
  await tick()
  assert.deepEqual(starts.slice(5),[ordinary.blob,css.blob])
  gates.splice(0).forEach(ok=>ok())
  await Promise.all(batch)
})
test('动态背景满 16 MiB 后替换冷图，续用、过期、清空均能回收',()=>{
  const {runtime:r,t,revoked}=setup()
  const add=i=>r.accept(i,{size:1048576,link:'url'+i,expiry:5000})
  for(let i=0;i<16;i++)add(i)
  r.get(0)
  add(16)
  assert.ok(r.get(0)&&r.get(16))
  assert.equal(r.get(1),undefined)
  t.elapse(1000)
  assert.deepEqual(revoked,['url1'])
  t.elapse(4000)
  t.elapse(1000)
  assert.equal(revoked.length,17)
  assert.match(r.rows()[0],/背景 0 张/)
  r.accept(17,{size:10,link:'new',expiry:90000})
  r.clear()
  assert.equal(r.get(17),undefined)
  t.elapse(1000)
  assert.equal(revoked.at(-1),'new')
})
test('1000 次同步刷新只触发首尾两次绘制，手动操作立即生效',()=>{
  const {runtime,t}=setup()
  let n=0
  const update=runtime.panel(()=>n++)
  for(let i=0;i<1000;i++)update()
  assert.equal(n,1)
  t.elapse(250)
  assert.equal(n,2)
  update()
  update(true)
  t.elapse(250)
  assert.equal(n,3)
})
function requests() {
  let finish
  const delay=new Promise(ok=>finish=ok)
  const actions=[],saved=[],bound=[]
  const ctx={activeLinks:new Map(),epoch:0,bypass:false,db:true,used:0,mb:1048576,
    writeBlocked:false,requested:0,full:false,navigator:{},tried:new Set(),cssStats:{fetches:0},
    pending:new Map(),hot:new Map(),generation:0,misses:0,read:async()=>null,
    download:async(key,sheet)=>{actions.push(sheet?'CSS':'IMG');await delay;return picture(1)},
    failed(){throw Error('failed')},Blob,runtime:setup().runtime,skipReason:()=>null,
    page:'test',remember(){},save:(k,r)=>saved.push(r),bindImage:(k,r)=>bound.push(r)}
  const api=vm.runInNewContext(part('async function copyUsed','async function next')+
    part('async function lookup','function target(')+';({copyUsed,shared})',ctx)
  return {api,finish,actions,saved,bound}
}
for(const first of ['CSS','IMG']){
  test(first+' 先发起请求时另一方共用结果，只取图一次且只写入一次',async()=>{
    const {api,actions,finish,saved,bound}=requests()
    const css=()=>api.copyUsed('same',0),img=()=>api.shared('same',0)
    const a=first==='CSS'?css():img()
    await tick()
    const b=first==='CSS'?img():css()
    await tick()
    finish()
    await Promise.all([a,b])
    assert.deepEqual(actions,[first])
    assert.equal(saved.length,1)
    assert.equal(bound[0].blob,saved[0].blob)
  })
}
test('同网址并发读库只读一次，失败时清理任务允许重试',async()=>{
  const {runtime}=setup()
  let n=0
  const read=async()=>{n++;throw Error('read')}
  await Promise.allSettled([runtime.local('a',read),runtime.local('a',read)])
  assert.equal(n,1)
  assert.equal(await runtime.local('a',async()=>1),1)
})
test('去重任务等待前台读图安静下来并利用空闲回调，回退无需等待',async()=>{
  const pool=read('trial-pool.js')
  const body=pool.slice(pool.indexOf('let quietAt'),pool.indexOf('function rows('))
  const t=clock(),document={hidden:false}
  const idle=[]
  const window={requestIdleCallback:fn=>idle.push(fn)}
  const api=vm.runInNewContext('let off=false;'+body+';({foreground,yieldToImages,restore(){off=true}})',{window,document,...t})
  api.foreground()
  const work=api.yieldToImages()
  t.elapse(80)
  await tick()
  assert.equal(idle.length,0)
  t.elapse(40)
  await tick()
  assert.equal(idle.length,1)
  idle.shift()()
  await work
  api.restore()
  api.foreground()
  await api.yieldToImages()
  assert.equal(idle.length,0)
})
test('合并索引查询使用只读事务，最终发布仍用读写事务',async()=>{
  const modes=[]
  const src=read('trial-buckets.js')
  const api=vm.runInNewContext(src+';({currentGroup,pendingGroups})',{transact:(_,mode)=>modes.push(mode)})
  await api.pendingGroups()
  await api.currentGroup(0,false)
  await api.currentGroup(0,true)
  assert.deepEqual(modes,['readonly','readonly','readwrite'])
})
