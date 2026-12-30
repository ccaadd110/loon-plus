import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {supported,permitted,pull,capacity,newVisit,pageBytes,sceneBytes,retrieve} from './plus-wifi.mjs'
import {advanceStats} from './plus-advance-stats.mjs'
import {extract,declared,manifests} from './plus-manifest.mjs'

const code=readFileSync(new URL('../../Scripts/GBF-Plus-wifi.js',import.meta.url),'utf8')
const cdn='https://cdn.example.org'
const key=cdn+'/assets/img/sp/cjs/icon.png'
const api={cdn,accept:key=>/^https:[/][/]cdn[.]example[.]org[/]assets[/]img[/]sp[/][a-z0-9/]+[.]png$/.test(key)}
const png=Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13])
function mock(getConfig) {
  let reply
  runInNewContext(code,{$config:{getConfig},$done:out=>{reply=out.response}})
  assert.deepEqual(Object.keys(reply).sort(),['body','headers','status'])
  return reply
}

test('本地网络许可只返回一位，不输出配置，不保留无线网络名，异常一律拒绝',()=>{
  for (const ssid of [undefined,null,{},'','  ','UNKNOWN','Cellular','4G','5G','LTE','<unknown ssid>','蜂窝网络']) {
    assert.equal(mock(()=>JSON.stringify({ssid})).body,'0')
  }
  assert.equal(mock(()=>{throw Error()}).body,'0')
  assert.equal(mock(()=>'{').body,'0')
  const ok=mock(()=>({ssid:'SYNTHETIC_NETWORK'}))
  assert.equal(ok.body,'1')
  assert.equal(ok.headers['Cache-Control'],'no-store')
  assert.doesNotMatch(JSON.stringify(ok),/SYNTHETIC_NETWORK/)
  assert.doesNotMatch(code,/console[.]|[$]persistentStore|[$]httpClient|[$]notification/)
})

test('浏览器省流量、蜂窝、无匹配响应头或非确认正文均不可发图请求',async()=>{
  assert.equal(supported({saveData:true,type:'wifi'}),false)
  assert.equal(supported({type:'cellular'}),false)
  assert.equal(supported({type:'unknown'}),false)
  assert.equal(supported({type:'wifi'}),true)
  assert.equal(await permitted(async()=>new Response('1')),false)
  const headers={'X-GBF-Plus':'wifi-v1'}
  assert.equal(await permitted(async()=>new Response('0',{headers})),false)
  assert.equal(await permitted(async(url,opts)=>{
    assert.equal(url,'/favicon.ico')
    assert.equal(opts.credentials,'omit')
    assert.equal(opts.referrerPolicy,'no-referrer')
    return new Response('1',{headers})
  }),true)
})

test('只取页面清单中明确列出的白名单图片，忽略外域、带参数、声音和其他接口',()=>{
  const manifest=[key,{src:key},key.slice(6),{src:key,type:'sound'},'http://cdn.example.org/assets/img/sp/cjs/b.png',
    'https://bad.example.org/assets/img/sp/cjs/abc.png',key+'?user=1','/api/test',{src:'/assets/img/sp/cjs/a.png'}]
  assert.deepEqual([...extract(api,{manifest})],[key])
  assert.equal(extract(api,Array.from({length:200},(_,i)=>key.replace('icon','a'+i))).size,32)
  const table={'model/manifest/test':{prototype:{defaults:{manifest}}}}
  assert.equal(declared(cdn,cdn+'/assets/123/js/model/manifest/test.js',table),manifest)
  assert.equal(declared(cdn,cdn+'/api/manifest/test.js',table),undefined)
  assert.equal(declared(cdn,'https://untrusted.example.org/assets/js/model/manifest/test.js',table),undefined)
})

test('透传 CreateJS 参数、this、异常和返回值，重复安装也只观察一次',()=>{
  const w=globalThis.window,d=globalThis.document,found=[]
  class LoadQueue {
    loadManifest(data,sentinel) {
      if (sentinel===0) throw Error('original')
      return [data,this,sentinel]
    }
  }
  try {
    globalThis.window={createjs:{LoadQueue}}
    globalThis.document={addEventListener(){},scripts:[]}
    const listener=manifests({...api,live:()=>true},keys=>found.push(...keys))
    listener.install()
    const one=new LoadQueue(),args=[key]
    assert.deepEqual(one.loadManifest(args,7),[args,one,7])
    assert.throws(()=>one.loadManifest(args,0),/original/)
    assert.deepEqual(found,[key])
  } finally {globalThis.window=w;globalThis.document=d}
})

function fixture() {
  const visit=newVisit(),stats=advanceStats(),controller=new AbortController()
  const task={visit,signal:controller.signal,reset:()=>false}
  const saved=[],active=()=>!controller.signal.aborted
  const io={room:()=>1048576,policy:()=>({expiry:Date.now()+10000}),valid:()=>true,
    save:(url,row,kind)=>saved.push([url,row.blob.size,kind]),remember(){}}
  const send=async(url,options)=>{
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'error')
    assert.equal(options.priority,'low')
    return sample()
  }
  return {task,ctx:{stats,api:io,active,send},saved,controller}
}

function sample(extra={},bytes=png) {
  const headers={'Content-Type':'image/png','Content-Length':String(png.length),...extra}
  return new Response(bytes,{headers})
}

test('每轮不超过四项或 2 MiB，每页最多 6 MiB，写入沿用 B3 原图入口并保留动画类别',async()=>{
  const {task,ctx,saved}=fixture()
  for (let i=0;i<5;i++) await pull(ctx,key,task)
  assert.deepEqual(saved,Array(4).fill([key,12,1]))
  assert.equal(ctx.stats.data.read,48)
  assert.equal(capacity(ctx.stats,{count:0,bytes:sceneBytes}),false)
  ctx.stats.data.read=pageBytes
  assert.equal(capacity(ctx.stats,newVisit()),false)
})

test('不缓存重定向、超限、错长、私有、截断、过期、伪装图及已取消响应',async()=>{
  const {task,ctx,saved,controller}=fixture()
  const config={limit:131072,signal:task.signal,charge(){}}
  for (const response of [
    new Response(null,{status:302}),sample({'Content-Length':'600000'}),sample({'Content-Length':'13'}),
    sample({'Cache-Control':'private'}),sample({'Cache-Control':'no-store'}),sample({'Content-Range':'bytes 1-2/3'}),
    sample({'Content-Type':'text/plain'}),sample({},new Uint8Array(12)),sample({},new Uint8Array(20)),
    new Response(png,{headers:{'Content-Type':'image/png'}})
  ]) assert.equal(await retrieve(ctx.api,key,{...config,send:async()=>response}),undefined)
  const expired={...ctx.api,policy:()=>({expiry:1})}
  assert.equal(await retrieve(expired,key,{...config,send:async()=>sample()}),undefined)
  ctx.send=async()=>{controller.abort();return sample()}
  assert.equal(await pull(ctx,key,task),undefined)
  assert.equal(saved.length,0)
})
