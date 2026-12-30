// 静态素材使用合成内存响应。测试时 CSP 拒绝任何站外连接。
(() => {
  const native=window.fetch.bind(window)
  const fixture={
    calls:0,errors:[],
    zh:'https://blhx.danmu9.com/blhxfy/data/ui/quest.csv?lacia=123abc',
    sound:'https://prd-game-a-granbluefantasy.akamaized.net/assets/sound/se/fixture.mp3'
  }
  window.addEventListener('error',evt=>fixture.errors.push(evt.message))
  window.addEventListener('unhandledrejection',evt=>fixture.errors.push(String(evt.reason)))
  window.mockPlus=fixture
  if (location.search.startsWith('?plan')) setupPlans(fixture)
  if (/^[?](scene|adapt)/.test(location.search)) trackSceneReads(fixture)
  if(location.search==='?late') {
    const open=indexedDB.open.bind(indexedDB)
    indexedDB.open=(name,...args)=>{
      const req=open(name,...args)
      if (name==='gbf-images-beta-v2') Object.defineProperty(req,'onsuccess',{set(fn){
        req.addEventListener('success',ev=>setTimeout(()=>fn.call(req,ev),1450))
      }})
      return req
    }
  }
  if(location.search==='?limited') {
    Object.defineProperty(window,'localStorage',{get(){throw new DOMException('offline test','SecurityError')}})
    const open=indexedDB.open.bind(indexedDB)
    indexedDB.open=(name,...args)=>{
      if(name.startsWith('gbf-plus-')) throw new DOMException('offline test','QuotaExceededError')
      return open(name,...args)
    }
  }
  window.fetch=function(url,options) {
    if (fixture.preflight) {
      const request=fixture.preflight(url,options,native)
      if (request) return request
    }
    if (url!==fixture.sound && url!==fixture.zh) return native(url,options)
    fixture.calls++
    const voice=url===fixture.sound
    const response=new Response(voice?new Uint8Array([1,3,5,7]):'abc,def',{
      headers:{'content-type':voice?'audio/mpeg':'text/csv','cache-control':'public,max-age=600'}
    })
    Object.defineProperty(response,'url',{value:url})
    if (location.search==='?metrics' && url===fixture.zh) {
      return new Promise(ok=>setTimeout(()=>ok(response),65))
    }
    return Promise.resolve(response)
  }
})()

function setupPlans(mock) {
  const mode=location.search.slice(1)
  mock.checks=0;mock.fetches=0;mock.cancelled=0
  class Queue {loadManifest(list) {return list.length}}
  window.createjs={LoadQueue:Queue}
  Object.defineProperty(navigator,'connection',{value:{type:'wifi',saveData:false}})
  const permission=(url,options)=>url==='/favicon.ico' && options?.headers?.['X-GBF-Plus']==='wifi-v1'
  mock.preflight=(url,options,native)=>{
    if (permission(url,options)) {
      mock.checks++
      const headers={'X-GBF-Plus':'wifi-v1'}
      return Promise.resolve(new Response(mode==='planNoWifi'?'0':'1',{headers}))
    }
    if (!String(url).includes('/pre-') || options?.priority!=='low') return
    mock.fetches++
    if (['planCancel','planSleep'].includes(mode)) return new Promise((ok,no)=>{
      options.signal.addEventListener('abort',()=>{mock.cancelled++;no(Error('cancelled'))})
    })
    if (mode==='planLate') return new Promise(resolve=>setTimeout(()=>resolve(native(url,options)),350))
    return native(url,options)
  }
}

function trackSceneReads(fixture) {
  fixture.reads=[]
  if (location.search==='?sceneSleep') {
    Object.defineProperty(window,'requestIdleCallback',{value:undefined})
    Object.defineProperty(window,'cancelIdleCallback',{value:undefined})
  }
  const read=IDBObjectStore.prototype.get
  IDBObjectStore.prototype.get=function(key) {
    if (this.name==='pictures' && this.transaction.objectStoreNames.length===2) fixture.reads.push(key)
    return read.apply(this,arguments)
  }
}
