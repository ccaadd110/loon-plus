import test from 'node:test'
import assert from 'node:assert/strict'
import {route,matchBattle,recordKey,started,completed,label} from './plus-stage.mjs'
import {elapsed,mergeStart,startLimit} from './plus-history.mjs'
import {period,report,rates,stamp} from './plus-report.mjs'
import {observe,samePath} from './plus-observer.mjs'
import * as loot from './plus-drops.mjs'

const multi={mode:'多人',id:'11111111111'}
const qs='?uid=fake&token=dummy'
const url='/resultmulti/content/index/'+multi.id
const host='https://example.test'
const wrap=data=>({option:{result_data:data}})
const fake={item_kind:'10',count:'2',id:'20004'}

test('白名单只解析标准战斗结算或开始路径，拒绝其他来源和嵌入路径',()=>{
  assert.deepEqual(multi,route('#raid_multi/'+multi.id))
  assert.deepEqual(multi,matchBattle(samePath(url+qs,host)))
  assert.equal('单人',matchBattle('/result/content/index/1/').mode)
  assert.equal('多人',matchBattle('/rest/multiraid/start.json').mode)
  for (const path of ['/rest/profile','/extra'+url,url+'/extra','/result/content/index/00']) {
    assert.equal(undefined,matchBattle(path))
  }
  assert.equal(undefined,samePath('https://unrelated.test'+url,host))
  assert.equal(undefined,samePath('https://abc@example.test/result',host))
  assert.equal(undefined,route('#quest/assist'))
  assert.equal(undefined,route('#result_multi/1'))
})

test('短标签与去重键不使用查询参数或玩家信息',async()=>{
  const data={raid_id:multi.id,quest_name:'神撃の試練',user_id:123,url:'quest/supporter/567/'+qs}
  const record=started(multi,data,multi)
  assert.deepEqual({...multi,quest:'567',name:'神撃の試練'},record)
  assert.equal(undefined,started(multi,data,{...multi,id:'22'}))
  for (const risky of ['<b>Boss</b>',host+qs,'12345678','a'.repeat(81)]) assert.equal('',label(risky))
  const key=await recordKey(record)
  assert.equal(32,key.length)
  assert.equal(key,await recordKey(multi))
  assert.notEqual(key,await recordKey({...multi,mode:'单人'}))
})

test('结果缺失、显式失败、会话错配均不记；1.4 不读取掉落条目',()=>{
  for(const data of [{},null,{is_win:false,quest_id:1},{raid_id:21,quest_id:1},{status:'error'}])
    assert.equal(undefined,completed(multi,wrap(data),loot.drops))
  const rewards={get reward_list(){throw Error('不应访问')}}
  assert.equal(null,completed(multi,wrap({rewards})).items)
})

test('金条按场计命中并累加件数，分离不同种类的同号道具，沙子和普通道具均显示',()=>{
  const list={'1':[fake,fake,{item_kind:4,id:20004}],'2':{0:{item_kind:10,id:215}}}
  const items=completed(multi,wrap({rewards:{reward_list:list}}),loot.drops).items
  assert.equal(true,items.complete)
  assert.equal(3,items.entries.length)
  const summary=new Map()
  loot.summarizeLoot(summary,items)
  assert.deepEqual({key:'10:20004',count:4,name:'金条',hits:1},summary.get('10:20004'))
  assert.equal('刻之流砂',summary.get('10:215').name)
  assert.equal('',summary.get('4:20004').name)
})

test('空宝箱与格式未知分开处理，部分可读只累计件数，不拉低掉落率',()=>{
  const {accept,summary}=report({},loot)
  const info={...multi,name:'测试',quest:'12',at:Date.now()}
  for(const list of [{},null,[fake],[fake,{...fake,count:'-2'}]]) accept({...info,items:loot.drops(list)})
  assert.equal(4,summary.total.count)
  assert.equal(2,summary.total.complete)
  assert.equal(1,summary.items.get('10:20004').hits)
  assert.equal(4,summary.items.get('10:20004').count)
  assert.equal(2,summary.rare.length)
  assert.equal(null,loot.drops([Array(513).fill(fake)]))
})

test('重复开战沿用首次时间；超时、零耗时、缺开战均不计算效率',()=>{
  const a={...multi,at:50,name:'测试'}
  assert.equal(50,mergeStart(a,{...multi,at:59}).at)
  assert.equal(null,elapsed(a,50))
  assert.equal(null,elapsed(a,1049))
  assert.equal(1000,elapsed(a,1050))
  assert.equal(null,elapsed(a,startLimit+51))
  assert.equal(null,elapsed(null,6000))
  const {accept,summary}=report({filter:'多人/1'},loot)
  const info={...multi,at:1000,quest:'1'}
  for(const duration of [null,30000,60000]) accept({...info,duration})
  accept({...info,quest:'2'})
  assert.equal(2,summary.groups.size)
  assert.equal(3,summary.total.count)
  assert.deepEqual({mean:'45.0 秒',hourly:'80.0'},rates(summary.total))
})

test('手机日历的月份、闰日、跨年和历史边界',()=>{
  const now=+new Date(2024,2,1,1)
  assert.equal('2024-02-29',period('day',-1,now).title)
  assert.equal('2024-02',period('month',-1,now).title)
  assert.equal('2023-12-01',stamp(period('month',-3,now).from))
  assert.equal(false,period('all',0,now).back)
  assert.equal(false,period('day',-180,now).back)
})

test('只读 Fetch，保留原 Promise 和响应，跳过重定向、失败、越界、非 JSON',async()=>{
  const calls=[],kit={}
  const reply=(text,options={})=>{
    const res=new Response(text,{headers:{'content-type':options.mime || 'application/json'},status:options.status || 200})
    Object.defineProperty(res,'url',{value:options.url || host+url+qs})
    return Promise.resolve(res)
  }
  let next
  const location=globalThis.location, win=globalThis.window
  globalThis.location={origin:host}
  globalThis.window={fetch:()=>next}
  try {
    observe(kit,path=>path===url?body=>calls.push(body.ok):null)
    observe(kit,()=>undefined)
    next=reply('{"ok":1}')
    const response=window.fetch(url)
    assert.equal(next,response)
    assert.equal('{"ok":1}',await (await response).text())
    for(const bad of [reply('{}',{url:host+'/login'}),reply('{}',{status:401}),reply('bad'),reply('{}',{mime:'text/html'}),reply(' '.repeat(2100000)+'{}')]) {
      next=bad
      await window.fetch(url)
    }
    await new Promise(resolve=>setTimeout(resolve,30))
    assert.deepEqual([1],calls)
  } finally {
    globalThis.window=win
    globalThis.location=location
  }
})
