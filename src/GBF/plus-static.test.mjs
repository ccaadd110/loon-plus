import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Script} from 'node:vm'

const source=readFileSync(new URL('../../Scripts/GBF-Plus-static.js',import.meta.url),'utf8')
const script=new Script(source)
const base='https://prd-game-a-gbf.akamaized.net/assets/1798606564/'
const url=base+'js/main.js'
const headers={'Content-Type':'text/javascript;charset=UTF-8','Cache-Control':'public, max-age=31536000, immutable',
  'Access-Control-Allow-Origin':'https://gbf.game.mbga.jp','Vary':'Accept-Encoding'}
const response={status:200,body:'void 0;',headers}
function device() {
  let now=1000
  const db=new Map()
  const $persistentStore={read:key=>db.get(key),write:(value,key)=>db.set(key,value)}
  function run({req={},res,store=$persistentStore}={}) {
    let output,count=0
    const $request={method:'GET',headers:{},url,...req}
    class Clock extends Date {static now(){return now}}
    script.runInNewContext({$persistentStore:store,Date:Clock,$request,$response:res,TextEncoder,
      $done:v=>{output=v;count++}})
    assert.equal(1,count)
    return output.response
  }
  return {run,db,tick:ms=>{now+=ms}}
}

test('两入口四类公开资源分别复用，保留 CORS，响应只返回合成头',()=>{
  const d=device()
  for(const host of ['gbf','granbluefantasy']){
    const origin=host==='gbf'?'https://gbf.game.mbga.jp':'https://game.granbluefantasy.jp'
    for(const file of ['js/main.js','js/require-config.js','js/vendor/require.js','css/common/index.css']){
      const req={url:base.replace('-gbf.','-'+host+'.')+file,headers:{origin,'X-Test':'secret'}}
      const type=file.endsWith('.css')?'text/css':'application/javascript'
      const body=file.endsWith('.css')?'a'.repeat(504181):response.body
      const h={...headers,'Content-Type':type,'Access-Control-Allow-Origin':origin,'Content-Encoding':'gzip'}
      assert.equal(undefined,d.run({req}))
      assert.equal(undefined,d.run({req,res:{status:200,body,headers:h}}))
      const hit=d.run({req})
      assert.equal(body,hit.body)
      assert.equal(origin,hit.headers['Access-Control-Allow-Origin'])
      assert.equal(undefined,hit.headers['Content-Encoding'])
      assert.equal('hit',hit.headers['X-GBF-Cache'])
    }
  }
  assert.equal(16,d.db.size)
  assert.equal(false,[...d.db.values()].some(v=>v.includes('secret')||v.includes('https://')))
})
test('换版、换语言、旧响应晚到、过期和缓存损坏一律不误用',()=>{
  const d=device(),req={url:url.replace('6564','6565')}
  d.run({res:response})
  assert.equal(undefined,d.run({req}))
  assert.equal(undefined,d.run({req:{url:url.replace('/assets/','/assets_en/')}}))
  d.run({req,res:{...response,body:'void 1;'}})
  d.run({res:response})
  assert.equal(2,d.db.size)
  assert.equal('void 1;',d.run({req}).body)
  assert.equal(undefined,d.run())
  const [key,value]=[...d.db][0]
  d.db.set(key,value.replace('void 1','void 2'))
  assert.equal(undefined,d.run({req}))
  d.db.set(key,value)
  d.tick(7*86400000)
  assert.equal(undefined,d.run({req}))
})
test('未经许可的域名、接口、参数、身份、重验与分段请求不得读写',()=>{
  const d=device()
  const urls=[url+'?t=1',url.replace('https','http'),url.replace('.net','.net.example'),
    url.replace('1798606564','current'),base+'js/random.js',base+'api/index.css']
  const cases=urls.map(url=>({url})).concat([{method:'POST'}])
  for(const name of ['Cookie','Authorization','Range','If-None-Match','Origin','Pragma'])
    cases.push({headers:{[name]:'value'}})
  cases.push({headers:{'Cache-Control':'no-cache'}})
  for(const req of cases)d.run({req,res:response})
  assert.equal(0,d.db.size)
  d.run({res:response})
  for(const req of cases)assert.equal(undefined,d.run({req}))
})
test('错误、私有、分段、超长、不可复用响应及存储异常原样放行',()=>{
  const d=device()
  const cases=[{status:302},{status:206},{body:'<html>'},{body:'x'.repeat(1048577)},{body:'\ufffd'},{body:''}]
  for(const more of [{'Cache-Control':'private, max-age=99, immutable'},{'Set-Cookie':'a'},
    {'Cache-Control':'public, immutable, no-cache, max-age=99'},{'Content-Type':'text/html'},
    {'Content-Length':'18'},{'Access-Control-Allow-Origin':'*'},{Vary:'Cookie'},{Age:'31536000'}])
    cases.push({headers:{...headers,...more}})
  for(const item of cases)assert.equal(undefined,d.run({res:{...response,...item}}))
  assert.equal(undefined,d.run({store:{}}))
  assert.equal(undefined,d.run({store:{read:()=>null},res:response}))
  assert.equal(0,d.db.size)
})
test('取较短的源站剩余期限',()=>{
  const d=device()
  d.run({res:{...response,headers:{...headers,Age:'120','Cache-Control':'public, immutable, max-age=180'}}})
  assert.match(d.run().headers['Cache-Control'],/max-age=60,/)
  d.tick(60000)
  assert.equal(undefined,d.run())
})

test('仅汇总有效版本索引，区分 Loon 返回和 CDN 再次写入，不输出地址或正文',()=>{
  const d=device()
  const reader=new Script(readFileSync(new URL('../../tools/read-gbf-entry.js',import.meta.url),'utf8'))
  function read(now) {
    let report
    reader.runInNewContext({Date:{now:()=>now},$persistentStore:{read:k=>d.db.get(k)},$done(){},
      console:{log:s=>{report=JSON.parse(s.slice(7))}}})
    return report.bootCache.js
  }
  d.run({res:response});d.run();d.run();d.run({res:response})
  assert.deepEqual([1,2,2],read(1001))
  d.run({req:{url:url.replace('6564','6565')},res:response})
  assert.deepEqual([1,0,1],read(1002))
  assert.deepEqual([0,0,0],read(1000+7*86400000))
})
