import {test} from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'

const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
const src=read('trial-timing.js')+'\n'+read('api-errors.js')+'\nwatchErrors()'
const origin='https://gbf.game.mbga.jp'
function setup(fetch) {
  class Xhr extends EventTarget {
    open(method,url){this.url=url}
    send(body){this.payload=body}
    finish(type,status) {
      this.status=status
      this.dispatchEvent(new Event(type))
      this.dispatchEvent(new Event('loadend'))
    }
  }
  const window={XMLHttpRequest:Xhr,fetch}
  const api=runInNewContext(src,{performance,URL,Request,window,location:{origin},document:{baseURI:origin+'/'},update(){}})
  return {api,window,report:()=>api.rows().join(' ')}
}
test('原样转发 Fetch，错误摘要不包含参数、网址和响应',async()=>{
  const response={status:503,get body(){throw Error('读取响应')}}
  const task=Promise.resolve(response)
  const {window,report}=setup(()=>task)
  assert.equal(window.fetch('/rest/raid/skill/private?token=test'),task)
  assert.equal(await task,response)
  assert.match(report(),/技能 · HTTP 503/)
  assert.doesNotMatch(report(),/private|token|raid|test|http:|https:/)
})
test('区分网络、超时、取消，取消不覆盖最后错误，清零后不混入旧请求',async()=>{
  const {api,window,report}=setup((_,error)=>Promise.reject(error))
  for(const name of ['TypeError','TimeoutError','AbortError']){
    const e={name,message:'private'}
    await assert.rejects(window.fetch('/rest/raid',e),result=>result===e)
  }
  assert.match(report(),/网络失败 1 · 超时 1 · 取消 1/)
  assert.match(report(),/上次失败 战斗 · 超时/)
  const old=window.fetch('/rest/raid',Error('private'))
  api.reset()
  await assert.rejects(old)
  assert.match(report(),/完成 0/)
  assert.doesNotMatch(report(),/private/)
})
test('跳过外部和静态请求，XHR 重用时每次最多记一次，保留正文对象',async()=>{
  const {window,report}=setup(()=>Promise.resolve({status:400}))
  await window.fetch('https://example.org/rest/raid')
  await window.fetch('/assets/img/sp/test.png')
  const xhr=new window.XMLHttpRequest()
  const payload={secret:'private'}
  for(const type of ['error','abort','timeout','load']){
    xhr.open('POST','/quest/assist?private')
    xhr.send(payload)
    assert.equal(xhr.payload,payload)
    xhr.finish(type,type==='load'?429:0)
  }
  xhr.open('GET','/assets/test.png')
  xhr.send()
  xhr.finish('load',500)
  assert.match(report(),/完成 4 HTTP 4xx 1 · 5xx 0 网络失败 1 · 超时 1 · 取消 1/)
  assert.match(report(),/救援 · HTTP 429/)
  assert.doesNotMatch(report(),/private|secret|quest/)
})
