import {test} from 'node:test'
import assert from 'node:assert/strict'
import {classify, metadata, ttl, safeOptions, validBlob, warmImages} from './plus-assets.mjs'
import {trimList} from './plus-depot.mjs'

const site='https://gbf.game.mbga.jp'
const game='https://game.granbluefantasy.jp'
const root='https://prd-game-a-gbf.akamaized.net/'
const sound=root+'assets_en/123/sound/'
const voice=sound+'voice/3040072000_attack01.mp3'
const zh='https://blhx.danmu9.com/blhxfy/'
const file=zh+'data/battle/abc1234.csv?lacia=abc1234'
test('区分两个游戏入口，只接管公共音效和带版本的翻译数据',()=>{
  assert.equal(classify(voice,site).kind,'voice')
  assert.equal(classify(voice,game),undefined)
  assert.equal(classify(voice.replace('game-a-gbf','game-a-granbluefantasy'),game).kind,'voice')
  assert.equal(classify(root+'assets/sound/se/abc.m4a?v=111',site).kind,'se')
  assert.equal(classify(file,game,true).kind,'zh')
  assert.equal(classify(file,game,false),undefined)
  for (const url of [voice.replace('https:','http:'),voice+'#tag',voice+'?uid=7',voice+'?token=abc',
    voice.replace('net/','net.test/'),voice.replace('//','//user@'),voice.replace('attack','song'),
    voice.replace('voice','bgm'),site+'/assets/sound/se/a.mp3',sound+'se/test.js',sound+'se/music.mp3',
    file+'&token=x',file.split('?')[0],file.replace('csv','js'),zh+'extension.user.js',zh+'manifest.json?t=42'])
    assert.equal(classify(url,site,true),undefined,url)
})
test('自定义头、分段、凭据和指定缓存行为交回浏览器',()=>{
  assert.ok(safeOptions({method:'GET'}))
  for (const x of [{headers:{Range:'bytes=50-'}},{method:'POST'},{credentials:'include'},
    {mode:'no-cors'},{cache:'reload'},{integrity:'abc'},{signal:{aborted:true}}]) assert.ok(!safeOptions(x))
})
test('响应缓存上限及重验、禁存保护',()=>{
  const row=classify(voice,site), now=Date.now()
  const fields={'content-type':'audio/mpeg'}
  const get=name=>fields[name]
  assert.equal(ttl(get,'voice',now),86400000)
  assert.equal(ttl(get,'zh',now),7*86400000)
  fields['cache-control']='public, max-age=100'
  fields.age='4'
  assert.equal(ttl(get,'voice',now),96000)
  for (const bad of ['no-cache','no-store, public','max-age=0','private']){
    fields['cache-control']=bad
    assert.equal(metadata(row,get),undefined)
  }
  delete fields['cache-control']
  for (const [k,v] of Object.entries({'content-range':'bytes 1-2/10',vary:'Cookie',expires:'0',
    'content-length':'4000000','content-type':'text/html'})){
    fields[k]=v
    assert.equal(metadata(row,get),undefined)
    delete fields[k]
  }
  const meta=metadata(row,k=>k==='content-type'?'audio/mpeg':null)
  const ready={...meta,blob:new Blob(['a'])}
  assert.ok(validBlob(ready,row))
  assert.ok(!validBlob({...ready,expiry:0},row))
  assert.ok(!validBlob(ready,classify(voice+'?2',site)))
})
test('分库限量，替换同 URL 不累计，过期和过量先回收',()=>{
  const item=(n,expiry=200)=>({key:String(n),kind:'zh',size:1048576,expiry})
  const {drop,keep}=trimList([item(-1,1),...Array.from({length:18},(_,i)=>item(i))],item(1),100)
  assert.equal(keep.length,16)
  assert.equal(keep.filter(r=>r.key==='1').length,1)
  assert.deepEqual(drop,['-1','16','17'])
})
test('预热仅选本地有效热图，遵守数量与容量并能取消',async t=>{
  globalThis.document={hidden:false}
  t.after(()=>delete globalThis.document)
  const rows=Array.from({length:35},(_,n)=>({url:String(n),heat:n,size:131072,expiry:Date.now()+10000}))
  function cursor(){
    let i=0
    const req={}
    function go(){
      req.result=i===rows.length?null:{value:rows[i++],continue:go}
      queueMicrotask(()=>req.onsuccess())
    }
    go()
    return req
  }
  const puts=[]
  const fake={db:{transaction:()=>({objectStore:()=>({index:()=>({openCursor:cursor})})})},
    live:()=>true,present:key=>key==='34',valid:()=>true,remember:key=>puts.push(key),
    read:async()=>({blob:{size:131072}})}
  const counters={warm:0,warmBytes:0}
  await warmImages(fake,counters)
  assert.equal(puts[0],'33')
  assert.equal(counters.warm,8)
  assert.equal(counters.warmBytes,1048576)
  document.hidden=true
  await warmImages(fake,counters)
  assert.equal(puts.length,8)
})
