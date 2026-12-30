import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {webcrypto} from 'node:crypto'

function moduleCode(name){
  return readFileSync(new URL(name,import.meta.url),'utf8')
}
const origin='https://gbf.game.mbga.jp'
function timing(){
  return runInNewContext(moduleCode('trial-timing.js')+
    ';({requestTiming,latencyRows,latencyLabel,resetTiming})',{
    location:{origin},speed:{api:[0,0]},update(){},URL,setTimeout:()=>0,clearTimeout(){}
  })
}
function event(path,ms=125,params={}){
  return {name:origin+path,duration:ms,initiatorType:'fetch',...params}
}
test('仅同源接口参与，排除静态资源、可确认的缓存、错误和无效耗时',()=>{
  const api=timing()
  for(const e of [event('/assets/img.png'),event('/a.js?x=1'),event('/raid',NaN),
    event('/raid',0),event('/raid',50,{deliveryType:'cache'}),event('/raid',42,{responseStatus:0}),
    event('/raid',120,{transferSize:0,encodedBodySize:60}),
    event('/raid',500,{responseStatus:500}),event('/raid',23,{initiatorType:'img'}),
    event('.fake/raid')])api.requestTiming(e)
  assert.doesNotMatch(api.latencyLabel(),/ms/)
  api.requestTiming(event('/rest/raid/ability_result.json?token=secret',122.7,{initiatorType:'xmlhttprequest'}))
  assert.match(api.latencyLabel(),/123 ?ms/)
  assert.match(api.latencyRows().join(' '),/技能/)
  assert.doesNotMatch(api.latencyRows().join(' '),/secret|token|rest|gbf\./)
})
test('仅在分段时间可用时展示首字节等待和接收耗时',()=>{
  const api=timing()
  api.requestTiming(event('/battle',200,{requestStart:30,responseStart:185,responseEnd:208}))
  assert.match(api.latencyRows().join(' '),/首字节 155 ms · 接收 23 ms/)
  api.requestTiming(event('/battle',120,{requestStart:0,responseStart:0,responseEnd:208}))
  assert.match(api.latencyRows().join(' '),/分段耗时不可见/)
})
test('最近 20 条滚动窗口、分类和开始对比时重置',()=>{
  const api=timing()
  api.requestTiming(event('/quest/assist',9000))
  for(let i=1;i<=20;i++)api.requestTiming(event('/rest/multiraid/attack_result.json',i*10))
  const text=api.latencyRows().join(' ')
  assert.match(text,/105 ?ms/)
  assert.match(text,/200 ?ms/)
  assert.match(text,/战斗/)
  assert.doesNotMatch(text,/9000/)
  api.resetTiming()
  assert.doesNotMatch(api.latencyLabel(),/ms/)
  api.requestTiming(event('/quest/assist_list.json',73))
  assert.match(api.latencyRows().join(' '),/救援/)
})
test('重复图片按字节内容分组，排除相同尺寸不同内容，只计算额外副本',async()=>{
  const src=moduleCode('trial-duplicates.js')
  assert.doesNotMatch(src,/\bfetch\(|\.put\(|\.delete\(|readwrite|localStorage|sendBeacon/)
  const fn=runInNewContext(src+';countCopy',{crypto:webcrypto,document:{addEventListener(){}}})
  const scan={groups:0,copies:0,bytes:0},seen=new Map()
  for(const item of ['aaa','abc','aaa','abce','abce','abc','aaa']){
    await fn(new Blob([item]),seen,scan)
  }
  assert.deepEqual(scan,{groups:3,copies:4,bytes:13})
})

test('浮标只看 30 秒内最后五次的中位，慢请求保留八秒，空闲后自行清除',()=>{
  let time=0,alarm
  const api=runInNewContext(moduleCode('trial-timing.js')+
    ';({requestTiming,latencyRows,latencyLabel,resetTiming})',{
    location:{origin},speed:{api:[0,0]},update(){},URL,performance:{now:()=>time},
    setTimeout(fn,delay){alarm={fn,at:time+delay};return 1},clearTimeout(){alarm=null}
  })
  const advance=t=>{time=t;while(alarm&&alarm.at<=t){const a=alarm;alarm=null;a.fn()}}
  for(const ms of [2000,450,600,520,490,180])api.requestTiming(event('/raid',ms))
  assert.match(api.latencyLabel(),/很慢.*490ms$/)
  advance(3000)
  api.requestTiming(event('/raid',810))
  assert.match(api.latencyLabel(),/很慢.*520ms$/)
  advance(8000)
  assert.match(api.latencyLabel(),/偏慢.*520ms$/)
  advance(11000)
  assert.doesNotMatch(api.latencyLabel(),/慢/)
  advance(30000)
  assert.match(api.latencyLabel(),/810ms$/)
  advance(33000)
  assert.doesNotMatch(api.latencyLabel(),/ms/)
  api.requestTiming(event('/raid',1800))
  api.resetTiming()
  assert.equal(null,alarm)
  assert.doesNotMatch(api.latencyLabel(),/慢|ms/)
})
