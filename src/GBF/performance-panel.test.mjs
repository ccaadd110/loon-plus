import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'

const source=['plus-translation.js','performance-panel.js'].map(name=>
  readFileSync(new URL(name,import.meta.url),'utf8')).join('\n')
function setup(options={}){
  let time=0,frame,mutate
  const callbacks=new Map()
  const listen=(name,fn)=>callbacks.set(name,fn)
  const fire=(type,data={})=>callbacks.get(type)?.({type,...data})
  const location={hash:'#mypage'}
  const document={body:{contains:()=>true},addEventListener:listen,getElementById:()=>options.zh}
  const window={addEventListener:listen,BLHXFY:true,blhxfy:{},XMLHttpRequest:options.Xhr}
  class MutationObserver {
    constructor(fn){this.fn=fn}
    observe(){mutate=this.fn}
    disconnect(){mutate=null}
  }
  class PerformanceObserver {
    static supportedEntryTypes=options.types||[]
    constructor(fn){this.fn=fn}
    observe({type}){listen(type,e=>this.fn({getEntries:()=>[e]}))}
  }
  const context={window,document,location,MutationObserver,PerformanceObserver,
    performance:{now:()=>time},bridge:{update(){},kindOf:x=>x.local},
    requestAnimationFrame:fn=>{frame=fn;return 1},cancelAnimationFrame:()=>{frame=null}}
  const api=runInNewContext(source+';monitorPanel',context)
  const tick=dt=>{time+=dt;frame?.()}
  const click=()=>fire('click',{isTrusted:true,target:{}})
  const nav=hash=>{location.hash=hash;fire('hashchange')}
  return {api,fire,document,click,nav,tick,change:()=>mutate?.(),rows:()=>api.rows().join('|')}
}
test('点击到显示计两帧，确认静默不计入耗时，按切页分类且不保留参数',()=>{
  const t=setup()
  t.click()
  t.tick(20)
  t.nav('#quest/assist?token=private')
  const done=t.api.begin()
  t.tick(220)
  done()
  t.change()
  t.tick(16);t.tick(16);t.tick(140)
  assert.match(t.rows(),/点击 → 救援 · 首次变化 272 ms/)
  assert.match(t.rows(),/趋稳 272 ms · 路由后 252 ms/)
  assert.match(t.rows(),/救援 1 · 252 ms/)
  assert.doesNotMatch(t.rows(),/token|private|quest|NaN|undefined/)
  for(const [hash,label] of [['#raid_multi/123','战斗'],['#result_multi/123','结算'],['#mypage','主页']]){
    t.nav(hash);t.change();t.tick(10);t.tick(10);t.tick(150)
    assert.ok(t.rows().includes(label+' 1 · 20 ms'))
  }
})
test('快速点按、触摸生成的点击、后台和重置不多算，不把无更新算作成功',()=>{
  const t=setup()
  t.fire('click',{isTrusted:true,target:{id:'gbf-cache-beta'}})
  t.fire('click',{isTrusted:false})
  assert.match(t.rows(),/观察中 0/)
  t.fire('pointerup',{isPrimary:true,pointerType:'touch',isTrusted:true,target:{}})
  t.click()
  assert.match(t.rows(),/观察中 1 · 中断 0/)
  t.tick(500)
  t.click()
  t.document.hidden=true;t.fire('visibilitychange')
  t.tick(5000);t.document.hidden=false
  assert.match(t.rows(),/观察中 0 · 中断 2 · 未确认 0/)
  t.nav('#raid/123');t.tick(5001)
  assert.match(t.rows(),/5 秒内未确认/)
  assert.match(t.rows(),/暂无切页样本/)
  t.api.reset()
  assert.match(t.rows(),/中断 0 · 未确认 0/)
  assert.match(t.rows(),/汉化未注入/)
})
test('瀑布按时间排序，合并嵌套区间，清零不混入之前请求',()=>{
  const t=setup()
  for(const [start,duration] of [[40,10],[150,50],[10,100],[160,20]])t.api.request(start,duration,'其他')
  assert.match(t.rows(),/重叠 2 · 非重叠 1/)
  assert.match(t.rows(),/覆盖 150 ms · 间隔 40 ms/)
  assert.match(t.rows(),/其他 \+0 \/ \+100 ms/)
  for(let i=0;i<30;i++)t.api.request(300+i*10,10,'救援')
  assert.match(t.rows(),/最近 20 次.*重叠 0 · 非重叠 19/)
  assert.equal(t.rows().split('救援 +').length,7)
  t.tick(300);t.api.reset();t.api.request(10,50,'其他')
  assert.match(t.rows(),/最近 0 次/)
})
test('长任务和长帧分别统计，只归因给汉化脚本，缺失时不伪造零开销',()=>{
  const t=setup({zh:{src:'script'},types:['longtask','long-animation-frame']})
  t.click();t.tick(65)
  t.fire('longtask',{startTime:0,duration:60})
  t.fire('long-animation-frame',{startTime:0,scripts:[
    {sourceURL:'other',duration:125},{sourceURL:'script',duration:47}]})
  assert.match(t.rows(),/最长 65 ms/)
  assert.match(t.rows(),/长任务 1 次 · 累计 60 ms/)
  assert.match(t.rows(),/汉化脚本 1 段 · 47 ms/)
  const unavailable=setup({zh:{}}).rows()
  assert.match(unavailable,/不支持/)
  assert.match(unavailable,/未提供执行归因/)
})
test('汉化仅计原回调前的等待，保留调用对象、参数和返回值',()=>{
  class Xhr {
    send(){
      const info={}
      info.sent=performance.now()
      info.onload=this.onload,this.onload=()=>info.onload.call(this,this.evt)
      return 27
    }
  }
  const zh={id:'gbf-zh-295',tagName:'SCRIPT'}
  const t=setup({Xhr,zh})
  t.fire('load',{target:zh})
  const x=new Xhr()
  x.local=true;x.evt={type:'load'}
  x.onload=function(e){assert.equal(this,x);assert.equal(e,x.evt);t.tick(80);return 36}
  assert.equal(x.send(),27)
  t.api.received(x.evt);t.tick(17)
  assert.equal(x.onload(),36)
  assert.match(t.rows(),/汉化 XHR 交回 1 次 · 均\/慢 17 ms \/ 17 ms/)
  t.api.reset();x.onload()
  assert.match(t.rows(),/汉化 XHR 交回 0 次/)
})
test('汉化交回只计重叠区间的并集，同步段排除原游戏回调，重置后不串样本',async()=>{
  class Xhr {
    send(){
      const info={}
      info.sent=performance.now()
      info.onload=this.onload,this.onload=async evt=>{
        this.tick(6)
        await this.until
        return info.onload.call(this,evt)
      }
    }
  }
  const zh={id:'gbf-zh-295',tagName:'SCRIPT'}
  const t=setup({Xhr,zh})
  t.fire('load',{target:zh})
  const x=new Xhr(),evt={type:'load'}
  const url='https://blhx.danmu9.com/blhxfy/data/ui/quest.csv?lacia=abcdef'
  let release
  x.until=new Promise(ok=>{release=ok})
  x.local=true;x.tick=t.tick
  x.onload=()=>{t.tick(81);return 48}
  x.send()
  const end=t.api.translation(url)
  t.tick(10)
  t.api.received(evt)
  const result=x.onload(evt)
  const later=t.api.translation(url)
  t.tick(4);end()
  t.tick(10);later()
  t.tick(8);release()
  assert.equal(48,await result)
  assert.match(t.rows(),/汉化 XHR 交回 1 次 · 均.慢 28 ms/)
  assert.match(t.rows(),/译文请求重叠.*20 ms/)
  assert.match(t.rows(),/未重叠.*8 ms/)
  assert.match(t.rows(),/首段同步.*6 ms/)
  assert.equal(undefined,t.api.translation(url+'&token=private'))
  assert.equal(undefined,t.api.translation('https://foreign.invalid/file.csv'))
  assert.doesNotMatch(t.rows(),/quest.csv|abcdef|private/)
  t.api.reset()
  assert.match(t.rows(),/汉化 XHR 交回 0 次/)
})

test('先进入汉化回调再收到 load 观察事件时，也记录首段且不重复起算',async()=>{
  class Xhr {
    send(){
      const info={}
      info.sent=performance.now()
      info.onload=this.onload,this.onload=async e=>{
        this.tick(8)
        await Promise.resolve()
        this.tick(12)
        return info.onload.call(this,e)
      }
    }
  }
  const zh={id:'gbf-zh-295',tagName:'SCRIPT'}
  const t=setup({Xhr,zh})
  t.fire('load',{target:zh})
  const x=new Xhr(),evt={type:'load'}
  x.local=true;x.tick=t.tick;x.onload=()=>72
  x.send()
  const result=x.onload(evt)
  t.api.received(evt)
  assert.equal(72,await result)
  assert.match(t.rows(),/首段同步 1 次 · 均.慢 8 ms/)
  assert.match(t.rows(),/交回 1 次 · 均.慢 20 ms/)
})

test('未知脚本不修改 XHR，不发额外请求或读写持久数据',()=>{
  class Xhr {send(){}}
  const original=Xhr.prototype.send
  const zh={id:'gbf-zh-295',tagName:'SCRIPT'}
  const t=setup({Xhr,zh})
  t.fire('load',{target:zh})
  assert.equal(Xhr.prototype.send,original)
  assert.match(t.rows(),/交回 未接入/)
  assert.doesNotMatch(source,/fetch\(|sendBeacon|responseText|localStorage|indexedDB|location.href/)
})
