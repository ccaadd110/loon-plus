import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {assemble} from './trial-build.mjs'

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const code=read('trial-display.js').replace('/* decoder */',()=>read('trial-decoder.js'))
function harness(decode=()=>{},pixels=64){
  const active=new Set(),revoked=[],timers=new Map()
  let starts=0,serial=0,trimCalls=0
  class Image {
    naturalWidth=pixels
    naturalHeight=pixels
    decode(){ starts++; return decode(this) }
  }
  const URL={
    createObjectURL(){const id='blob:'+(++serial);active.add(id);return id},
    revokeObjectURL(url){assert.ok(active.delete(url),'链接被重复撤销');revoked.push(url)}
  }
  const document={createElement:()=>({}),head:{append(){}},hidden:false,addEventListener(){}}
  const window={addEventListener(){}}
  const setTimeout=(fn,delay)=>{timers.set(fn,delay);return fn}
  const clearTimeout=fn=>timers.delete(fn)
  const elapse=ms=>{
    for(const [fn,delay] of timers)if(delay===ms){timers.delete(fn);fn()}
  }
  runInNewContext(code,{window,document,URL,Image,performance,setTimeout,clearTimeout,Blob})
  const api=window.__gbfDisplay5({set(url){this.src=url}},()=>trimCalls++)
  return {api,active,revoked,elapse,document,starts:()=>starts,trim:()=>trimCalls}
}
const item=()=>({blob:new Blob(['png'],{type:'image/png'}),expiry:Date.now()+60000})
test('反复使用的界面图经过一轮战斗贴图后仍能复用',async()=>{
  const {api,active,starts}=harness()
  const draw=async p=>api.release(await api.decoded(p))
  const ui=Array.from({length:12},item)
  for(const p of [...ui,...ui])await draw(p)
  for(let i=0;i<110;i++)await draw(item())
  const before=starts()
  for(const p of ui)await draw(p)
  assert.equal(starts()-before,0)
  assert.equal(active.size,96)
  api.clear()
  assert.equal(active.size,0)
  assert.equal(api.used(),0)
})
test('常用图保护最多占一半名额，新场景可以替换旧场景',async()=>{
  const {api,active}=harness()
  async function twice(){
    const p=item(),url=await api.decoded(p)
    api.release(url)
    api.release(await api.decoded(p))
    return url
  }
  const ui=[]
  for(let i=0;i<60;i++)ui.push(await twice())
  for(let i=0;i<96;i++)api.release(await api.decoded(item()))
  assert.deepEqual(ui.filter(url=>active.has(url)),ui.slice(-48))
  for(let i=0;i<96;i++)await twice()
  assert.ok(ui.every(url=>!active.has(url)))
})
test('常用图保护最多占一半字节，清空后可安全释放仍在显示的图片',async()=>{
  const {api,active}=harness(undefined,1024)
  const a=item(),b=item(),first=await api.decoded(a)
  api.release(await api.decoded(a))
  api.release(await api.decoded(b))
  const second=await api.decoded(b)
  api.release(second)
  for(let i=0;i<5;i++)api.release(await api.decoded(item()))
  api.release(first)
  assert.ok(!active.has(first)&&active.has(second))
  assert.ok(api.used()<=16*1048576)
  api.clearSurfaces()
  assert.equal(active.size,0)
  assert.match(api.rows().join(' '),/常用图 0 张/)
})
const latch=()=>{
  let resume
  const promise=new Promise(ok=>{resume=ok})
  return {resume,promise}
}
test('并发 100 次只做一次预解码，复用成功后按引用数释放',async()=>{
  const {api,active,starts}=harness(),p=item()
  const links=await Promise.all(Array.from({length:100},()=>api.decoded(p)))
  assert.equal(new Set(links).size,1)
  assert.equal(await api.decoded(p),links[0])
  assert.equal(starts(),1)
  assert.match(api.rows().join(' '),/预解码 1 · 复用 1 · 并发合并 99/)
  api.clearSurfaces()
  links.forEach(url=>api.release(url))
  assert.equal(active.size,1)
  api.release(links[0])
  assert.equal(active.size,0)
})
test('内容键相同跨 Blob 共享，内容更换后重新解码，坏图重试',async()=>{
  const {api,active,starts}=harness(),a=item(),b=item(),c=item()
  api.tag(a.blob,'content1')
  api.tag(b.blob,'content1')
  api.tag(c.blob,'content2')
  const u=await api.decoded(a),v=await api.decoded(b),w=await api.decoded(c)
  assert.equal(u,v)
  assert.notEqual(w,u)
  api.release(v,true)
  assert.ok(active.has(u))
  const fresh=await api.decoded(a)
  assert.notEqual(fresh,u)
  assert.equal(starts(),3)
  for(const key of [u,w,fresh])api.release(key)
  api.clear()
  assert.equal(active.size,0)
})
test('独立图片按分类和版本网址累计，清空与重置诊断分开',()=>{
  const {api}=harness()
  for(let i=0;i<7709;i++)api.seen({key:'a',kind:0})
  api.seen({key:'a?v=1',kind:0})
  api.seen({key:'b',kind:1})
  api.reset()
  assert.deepEqual([api.count(0),api.count(1)],[2,1])
  api.clear()
  assert.equal(api.count(0)+api.count(1),0)
})
test('解码池按像素和文件估算，最近使用的保留，单个大图不驻留',async()=>{
  const {api,active,trim}=harness(undefined,1024)
  const a=item(),b=item(),c=item(),d=item()
  const draw=async p=>{const url=await api.decoded(p);api.release(url);return url}
  const first=await draw(a),second=await draw(b)
  await draw(c)
  assert.equal(await draw(a),first)
  await draw(d)
  assert.ok(active.has(first)&&!active.has(second))
  assert.equal(trim(),4)
  assert.equal(active.size,3)
  assert.ok(api.used()<=16*1048576)
  const big=harness(undefined,2048)
  big.api.release(await big.api.decoded(item()))
  assert.equal(big.api.used(),0)
  assert.equal(big.active.size,0)
})
test('小图最多留 96 张，暂停释放，禁存和后台不驻留',async()=>{
  const {api,document,active}=harness()
  for(let i=0;i<110;i++)api.release(await api.decoded(item()))
  assert.equal(active.size,96)
  api.clearSurfaces()
  api.release(await api.decoded({...item(),expiry:0}))
  api.release(await api.decoded({...item(),reason:'blocked'}))
  assert.equal(active.size,0)
})
test('预解码异常和超时均撤销链接，可再次尝试',async()=>{
  let fail=true
  const {api,active,elapse}=harness(()=>fail?Promise.reject(Error('bad')):new Promise(()=>{}))
  const p=item()
  await assert.rejects(api.decoded(p),/bad/)
  fail=false
  const retry=api.decoded(p)
  elapse(5000)
  await assert.rejects(retry)
  assert.equal(active.size,0)
})
test('并发上限为四，排队溢出和超时直接使用原 Blob，清理后迟到的结果不驻留',async()=>{
  const gate=latch()
  const {api,active,starts,elapse}=harness(()=>gate.promise)
  const batch=Array.from({length:53},()=>api.decoded(item()))
  assert.equal(starts(),4)
  assert.equal(active.size,5)
  elapse(1000)
  api.clearSurfaces()
  gate.resume()
  const links=await Promise.all(batch)
  assert.equal(starts(),4)
  assert.equal(api.used(),0)
  for(const url of links)api.release(url)
  assert.equal(active.size,0)
})
test('CSS 与 IMG 可共用预解码，撤销 CSS URL 不影响 IMG',async()=>{
  const {api,active,starts}=harness(),p=item()
  const [css,img]=await Promise.all([api.decoded(p,true),api.decoded(p)])
  assert.equal(starts(),1)
  assert.notEqual(css,img)
  active.delete(css)
  assert.ok(active.has(img))
  api.release(img)
  api.clear()
  assert.equal(active.size,0)
})
test('动画独立扩容，不挤出常用界面图，空闲后释放动画',async()=>{
  const {api,active,elapse}=harness(undefined,1024)
  const draw=async(p,priority)=>{
    const link=await api.decoded(p,false,{priority})
    api.release(link)
    return link
  }
  const originals=[]
  for(let i=0;i<3;i++)originals.push(await draw(item(),1))
  for(let i=0;i<10;i++)await draw(item(),2)
  assert.ok(originals.every(k=>active.has(k)))
  assert.equal(active.size,6)
  assert.ok(api.used()>16*1048576 && api.used()<=32*1048576)
  assert.equal(api.totalMiB(),48)
  elapse(45000)
  assert.equal(active.size,3)
  assert.equal(api.totalMiB(),32)
  assert.ok(originals.every(k=>active.has(k)))
})
test('热图和解码池共享 32 MiB 估算上限',()=>{
  const src=assemble()
  const expr=src.slice(src.indexOf('function remember('),src.indexOf('function read(key)'))
  const ctx={mb:1048576,visual:{used:()=>16*1048576},document:{hidden:false},bypass:false,hot:new Map(),hotSize:0}
  const remember=runInNewContext(expr+';remember',ctx)
  for(let i=0;i<20;i++)remember(i,{blob:{size:1048576}})
  assert.equal(ctx.hotSize,16*1048576)
  assert.equal(ctx.hot.size,16)
  assert.ok(ctx.hot.has(19)&&!ctx.hot.has(3))
})
