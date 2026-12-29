import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'
import {assemble} from './trial-build.mjs'

const read=file=>readFileSync(new URL(file,import.meta.url),'utf8')
const origin='https://gbf.game.mbga.jp'
function monitor(nav,paint){
  const performance={
    getEntriesByType:()=>nav?[nav]:[],
    getEntriesByName:()=>paint?[{startTime:paint}]:[]
  }
  const api=runInNewContext(read('trial-timing.js')+
    ';({requestTiming,latencyRows,resetTiming})',{
      location:{origin},speed:{api:[0,0]},performance,URL,update(){},setTimeout(){},clearTimeout(){}
    })
  const send=(path,duration,extra)=>api.requestTiming({
    initiatorType:'fetch',name:origin+path,duration,...extra
  })
  return {send,reset:api.resetTiming,rows:()=>api.latencyRows().join(' ')}
}
test('首屏按导航时间拆分，不能把首次绘制前的间隔当作纯渲染',()=>{
  const {rows}=monitor({requestStart:40,responseStart:190,responseEnd:210,
    domInteractive:400,domContentLoadedEventEnd:560,loadEventEnd:900},710)
  assert.match(rows(),/请求前 40 ms/)
  assert.match(rows(),/首字节 150 ms · 接收 20 ms/)
  assert.match(rows(),/文档接收完至首绘 500 ms/)
  assert.match(rows(),/可交互 400 ms · DOM 就绪 560 ms/)
  assert.match(rows(),/加载事件结束 900 ms/)
  assert.doesNotMatch(rows(),/NaN|undefined/)
})
test('流式早绘、字段缺失、性能接口不可用都不虚报',()=>{
  assert.match(monitor({responseEnd:500},300).rows(),/首绘早于文档接收完/)
  assert.match(monitor().rows(),/导航分段未报告/)
  assert.doesNotMatch(monitor({},100).rows(),/NaN|undefined|请求前 0 ms/)
})
test('慢接口按最近20次分类，不收录错误、已知缓存和敏感参数',()=>{
  const {send,rows,reset}=monitor()
  send('/raid/attack',799)
  send('/raid/ability',800)
  send('/raid/assist?token=secret',1500,{requestStart:30,responseStart:1430,responseEnd:1520})
  send('/news',1000)
  send('/raid/attack',9000,{responseStatus:500})
  send('/raid/attack',5000,{deliveryType:'cache'})
  assert.match(rows(),/≥800 ms 3\/4 · ≥1500 ms 1/)
  assert.match(rows(),/技能 1\/1 · 救援 1\/1/)
  assert.match(rows(),/战斗 0\/1 · 其他 1\/1/)
  assert.match(rows(),/最慢分类 救援 · 请求至首字节 1400 ms/)
  assert.doesNotMatch(rows(),/token|secret|assist|5000|9000/)
  for(let i=0;i<20;i++)send('/raid',80)
  assert.match(rows(),/≥800 ms 0\/20/)
  reset()
  assert.doesNotMatch(rows(),/≥800/)
})
function display(){
  let now=0
  const queue=new Map()
  let serial=0
  const window={addEventListener(){}}
  const document={head:{append(){}},createElement:()=>({}),addEventListener(k,f){this[k]=f}}
  const requestAnimationFrame=fn=>{queue.set(++serial,fn);return serial}
  const cancelAnimationFrame=id=>queue.delete(id)
  function tick(){
    now+=16
    const list=[...queue.values()]
    queue.clear()
    list.forEach(fn=>fn())
  }
  class Image {
    decode(){now+=5}
  }
  const URL={createObjectURL:b=>b,revokeObjectURL(){}}
  const source=read('trial-display.js').replace('/* decoder */',()=>read('trial-decoder.js'))
  runInNewContext(source,{window,document,requestAnimationFrame,cancelAnimationFrame,
    performance:{now:()=>now},Blob,Image,URL,setTimeout(){},clearTimeout(){}})
  const api=window.__gbfDisplay5({set(blob){
    this.naturalWidth=blob.width
    this.naturalHeight=256
  }},()=>{})
  return {api,queue,tick,document,rows:()=>api.rows().join(' ')}
}
test('同一帧合并采样，切后台和重置不把等待带回前台',()=>{
  const {api,queue,tick,document,rows}=display()
  for(let i=0;i<100;i++)api.frame()
  assert.equal(queue.size,1)
  tick()
  tick()
  assert.match(rows(),/显示等待估算 1 次 · 32.0 \/ 32 ms/)
  api.frame()
  tick()
  document.hidden=true
  document.visibilitychange()
  assert.equal(queue.size,0)
  document.hidden=false
  document.visibilitychange()
  api.frame()
  api.reset()
  tick()
  tick()
  assert.match(rows(),/显示等待估算 —/)
})
test('解码池只列当前驻留的前三张，按占用排序，不输出网址',async()=>{
  const {api,rows}=display()
  for(const width of [64,512,256,128]){
    const blob=Object.assign(new Blob(['x']),{width})
    api.tag(blob,'private-'+width)
    api.release(await api.decoded({blob,expiry:Date.now()+50000},false,{priority:width===512?2:1}))
  }
  assert.match(rows(),/1\. 动画 512×256.+2\. 普通 256×256.+3\. 普通 128×256/)
  assert.doesNotMatch(rows(),/64×256|private/)
  assert.match(rows(),/预解码执行 4 次 · 5.0 \/ 5 ms/)
  api.clearSurfaces()
  assert.doesNotMatch(rows(),/512×256/)
})
test('只有成功载入的 IMG 才启动显示采样，加载过程保留原回退逻辑',()=>{
  const src=assemble()
  const loaded=src.slice(src.indexOf('function loaded()'),src.indexOf('function rejected(event)'))
  assert.match(loaded,/visual\?\.frame\(/)
  assert.match(loaded,/IMG 赋值至载入/)
  assert.ok(src.includes('native.set.call(el, job.value)'))
})
