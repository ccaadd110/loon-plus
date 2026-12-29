import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { assemble, trialPlugin } from './trial-build.mjs'

const code=assemble()
test('Loon 响应替换内容不依赖反斜杠转义，主程序和辅助模块均能独立解析',()=>{
  const scripts = trialPlugin().split('\n').filter(line=>line.includes('response.body.replace'))
  assert.equal(scripts.length,2)
  for(const line of scripts){
    const body = line.split(String.fromCharCode(96))[1].split('<script>')[1].split('</script>')[0]
    assert.equal(body.indexOf('\\'),-1)
    assert.doesNotThrow(()=>new Function(body))
  }
})
const cdn='https://prd-game-a-gbf.akamaized.net'
const now=Date.now(), day=86400000
const part=code.slice(code.indexOf('function imageTTL('),code.indexOf('function skipReason'))
const policy=runInNewContext(part+';policy',{cdn})
const legacyPart=code.slice(code.indexOf('const legacyLifetime ='),code.indexOf('function renewForUse('))
const targetPart=code.slice(code.indexOf('function target('),code.indexOf('function cancel('))
const renewal=runInNewContext(part+targetPart+legacyPart+';renewalExpiry',{
  cdn,URL,document:{baseURI:cdn},mob:true,location:{origin:'https://gbf.game.mbga.jp'},
  Blob,mb:1048576,format:/^image\/(?:png|jpeg|webp)$/i
})
test('只有旧版默认期限可从原取图时间续一次，过期但仍在新期限内可复用',()=>{
  const start=Date.parse('2026-12-29T01:00:00Z')
  const key=cdn+'/assets/img/sp/bg.png'
  const entry={fallback:true,blob:new Blob(['png'],{type:'image/png'}),expiry:start+1800000}
  assert.equal(renewal(key,entry,start+5000),start+7*day)
  assert.equal(renewal(key,entry,start+day),start+7*day)
  assert.equal(renewal(key+'?v=1',entry,start+10*day),start+30*day)
  assert.equal(renewal(key,entry,start+7*day),0)
  assert.equal(renewal(key+'?v=1',entry,start+30*day),0)
  assert.equal(renewal(key,entry,start-1),0)
  for(const change of [{fallback:false},{fallback:undefined},{ttlVersion:2},{expiry:NaN},
    {expiry:start+7*day},{expiry:start+30*day},{blob:null},{blob:new Blob([])}]){
    assert.equal(renewal(key,{...entry,...change},start+day),0)
  }
  for(const days of [7,30]){
    const previous={...entry,expiry:start+days*day}
    assert.equal(renewal(key,previous,previous.expiry+day),0)
  }
  for(const bad of [key+'?token=bad',key.replace(cdn,'https://gbf.game.mbga.jp'),key.replace(cdn,'https://example.org')]){
    assert.equal(renewal(bad,entry,start+day),0)
  }
})
function expiry(path,headers={}) {
  return policy(new Headers(headers),now,cdn+'/assets/'+path).expiry
}
test('普通静态图七天，明确版本图三十天，尊重更短期限和禁存',()=>{
  const path='img/sp/ui.png'
  assert.equal(expiry(path),now+7*day)
  assert.equal(expiry(path+'?t=1'),now+7*day)
  for(const key of ['123/'+path,path+'?v=1',path+'?1796936568','img/sp/card-sab23fe768a.png']){
    assert.equal(expiry(key),now+30*day)
    assert.equal(expiry(key,{'Cache-Control':'public,max-age=120',Age:'10'}),now+110000)
    for(const cc of ['private','no-store','must-revalidate','no-cache','max-age=0','max-age=bad']){
      assert.equal(expiry(key,{'Cache-Control':cc}),0)
    }
    for(const h of [{Expires:'bad'},{Vary:'Cookie'},{Pragma:'no-cache'},{'Content-Range':'bytes 1-2/3'}]){
      assert.equal(expiry(key,h),0)
    }
  }
  assert.equal(policy(new Headers(),now,'https://gbf.game.mbga.jp/assets/'+path).expiry,0)
})
test('测试插件沿用图片库，保留版本字段，不扩大注入或解密范围',()=>{
  const plugin=trialPlugin()
  const official=readFileSync(new URL('release/GBF-SkyLeap-ZH.lpx',import.meta.url),'utf8')
  const find=body=>body.split('\n').find(line=>line.includes('gbf-images-beta-v2'))
  assert.equal(find(plugin).split(' then ')[0],find(official).split(' then ')[0])
  assert.doesNotMatch(plugin,/\[MitM\]|\[Rule\]|blhxfy|Timing-Allow-Origin|indexedDB.deleteDatabase/i)
  assert.ok(plugin.split('\n').every(line=>Buffer.byteLength(line)<=32766))
  const target=runInNewContext(code.slice(code.indexOf('function target('),code.indexOf('function cancel('))+';target',
    {URL,document:{baseURI:cdn},cdn,mob:false})
  for(const key of ['/assets/img/sp/bg.png?v=1','/assets/img/sp/bg.png?v=2']){
    assert.equal(target(key).key,cdn+key)
  }
  assert.equal(target('/assets/img/sp/bg.png?token=fake'),null)
})
