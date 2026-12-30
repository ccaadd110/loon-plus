import {test} from 'node:test'
import assert from 'node:assert/strict'
import {prediction,choose,protection,animationBudget} from './plus-prediction.mjs'
import {advanceStats} from './plus-advance-stats.mjs'

import {reclaim} from './plus-advance.mjs'

test('热图满 256 张时仅腾空未使用的预测图，保护已请求、普通和当前名单中的图',()=>{
  const stats=advanceStats(),hot=new Map(),keep=new Map([[2,true]])
  for(let i=0;i<256;i++)hot.set(i,{blob:new Blob(['ab']),expiry:Date.now()+9000})
  for(const i of [1,2,3])stats.prepare('next',i,hot.get(i).blob)
  stats.need(1)
  const params={hot,free:()=>1,drop:k=>hot.delete(k),busy:()=>false}
  assert.equal(false,reclaim(params,stats,{size:5,keep}))
  assert.equal(true,reclaim(params,stats,{size:3,keep}))
  assert.ok(hot.has(0)&&hot.has(1)&&hot.has(2)&&!hot.has(3))
  assert.equal(255,hot.size)
})

const KiB=1024
const row=(url,size=123)=>({url:'https://cdn/assets/img/sp/'+url+'.png',size,expiry:2000})
const large=row('cjs/a',474*KiB),small=row('other'),ui=row('raid/btn'),result=row('result/cover')
const api={accept:url=>url.startsWith('https://cdn/assets/'),present:()=>false}
const plan=(changes)=>choose(api,{now:1234,known:[],rows:[small,large,ui,result],...changes})

test('只按已知页面预测，战斗内结果图另行调度',()=>{
  for(const hash of ['#quest/assist','#quest/supporter/1','#quest/confirm/2','#party','#formation','#quest/party']) {
    assert.equal(prediction(hash),'fight')
  }
  for (const hash of ['#raid_multi/9','#raid/9','#battle']) assert.equal(prediction(hash),'result')
  for (const hash of ['#result/55','#result_multi/55','#resultmulti/9','#raid_result/1','#quest/result','#mypage']) {
    assert.equal(prediction(hash),'rescue')
  }
  assert.deepEqual(plan({scene:'rescue',known:[small]}),{small:[small],large:[]})
  assert.deepEqual(plan({scene:'rescue'}),{small:[],large:[]})
  for (const hash of ['#result_ads','#quests/assist','#mypages','#shop','#partynews','']) assert.equal(prediction(hash),'')
  assert.deepEqual(plan({scene:'result'}).small,[result])
  assert.deepEqual(plan({scene:'fight'}).small,[ui])
  assert.deepEqual(plan({scene:'fight'}).large,[large])
})

test('优先用战斗历史，过期、非 CDN、重复及无法容纳的候选全部跳过',()=>{
  const rows=[ui,{...small,expiry:1},{...ui,url:'https://foreign/abc.png'},row('cjs/b',1048577)]
  const known=[result,rows[1],rows[1],ui]
  const list=plan({scene:'fight',known,rows})
  assert.deepEqual(list.small,[result,ui])
  assert.deepEqual(list.large,[])
  const hot=choose({...api,present:url=>url===ui.url},{scene:'fight',known:[],rows,now:10})
  assert.equal(hot.small.length,0)
})

test('大动画独立限额，小图不受挤占，超过 1 MiB、非动画大图不能参与',()=>{
  const rows=[row('cjs/1',1024*KiB),row('cjs/2',700*KiB),large,row('cjs/4',256*KiB+1),
    row('raid/bg',600*KiB),row('cjs/huge',1024*KiB+1),ui]
  const list=plan({scene:'fight',rows})
  assert.deepEqual(list.small,[ui])
  assert.equal(list.large.length,2)
  assert.ok(list.large.reduce((n,e)=>n+e.size,0)<=animationBudget)
  assert.deepEqual(plan({scene:'result'}).large,[])
})

test('只保护真正重复显示的小图，保护有上限，失效和替换后不阻碍回收',()=>{
  const guard=protection()
  const hot=new Map(),a=new Blob(['a']),b=new Blob(['b'])
  const keep=(key,blob)=>{hot.set(key,{blob,expiry:Date.now()+1000});guard.seen(key,blob)}
  keep('a',a);keep('b',b)
  assert.equal(guard.victim(hot),'a')
  assert.equal(guard.seen('a',a),true,'刚开始保护时需要刷新面板')
  assert.equal(guard.seen('a',a),false,'连续显示时不反复刷新面板')
  assert.equal(guard.victim(hot),'b')
  hot.get('a').expiry=0
  assert.equal(guard.victim(hot),'a')
  hot.set('a',{blob:b,expiry:Date.now()+1000})
  assert.equal(guard.victim(hot),'a')
  for(let i=0;i<100;i++) {keep(i,b);guard.seen(i,b)}
  assert.ok(guard.count(hot)<=64)
  guard.clear()
  assert.equal(guard.count(hot),0)
})

test('提前量截止到需求发起，重复显示、替换、慢到、失败不会夸大收益',()=>{
  let time=10
  const stats=advanceStats(()=>time)
  const a=new Blob(['abc']),b=new Blob(['def'])
  stats.prepare('next','one',a)
  stats.prepare('wifi','two',b)
  time=50
  stats.need('one');stats.need('one')
  time=200
  stats.use('one',{blob:a,memory:true})
  stats.use('one',{blob:a,memory:true})
  stats.use('two',{blob:a,memory:true})
  assert.equal(stats.data.next.used,1)
  assert.equal(stats.data.next.lead,40)
  assert.equal(stats.data.wifi.used,0)
  stats.need('three',true);stats.need('three',true)
  stats.prepare('wifi','three',b)
  stats.use('three',{blob:b,memory:true})
  assert.equal(stats.data.late,1)
  assert.equal(stats.data.wifi.used,0)
  assert.equal(stats.data.joined,1)
  assert.equal(stats.data.served,3)
  assert.doesNotMatch(stats.rows().join(' '),/one|two|three/)
  stats.reset()
  assert.equal(stats.data.late,0)
  assert.equal(stats.data.next.used,0)
})
