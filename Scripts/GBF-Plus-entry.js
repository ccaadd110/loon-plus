// 只接受固定长度、有限范围的进场计数和耗时。绝不把历史记录回传给页面。
(function () {
  const key='GBFPlusEntry192',day=86400000
  function header(headers,name) {
    const field=Object.keys(headers).find(k=>k.toLowerCase()===name)
    return field===undefined?null:headers[field]
  }
  function valid(row) {
    return Array.isArray(row) && row.length===22 &&
      row.every(n=>Number.isInteger(n)&&n>=0&&n<=30000)
  }
  function parse(raw) {
    let items
    try {items=JSON.parse(raw)} catch {return []}
    return Array.isArray(items)?items.slice(-5):[]
  }
  function load(now) {
    const raw=$persistentStore.read(key)
    const items=parse(raw).filter(r=>Array.isArray(r)&&Number.isInteger(r[0])&&
      now>=r[0] && now-r[0]<day && valid(r[1])).map(r=>[r[0],r[1]])
    if (raw && !items.length) $persistentStore.remove(key)
    else if (items.length && JSON.stringify(items)!==raw) $persistentStore.write(JSON.stringify(items),key)
    return items
  }
  function accept(request) {
    if (request.method!=='GET' || !/^https:\/\/(?:gbf\.game\.mbga\.jp|game\.granbluefantasy\.jp)(?::443)?\/favicon\.ico$/.test(request.url)) return 'skip'
    if (header(request.headers,'x-gbf-plus')!=='entry-v1') return 'skip'
    const data=header(request.headers,'x-gbf-metrics')
    const now=Date.now(),items=load(now)
    if (data===null) return 'ready'
    if (typeof data!=='string' || !/^[0-9]{1,5}(?:,[0-9]{1,5}){21}$/.test(data)) return 'skip'
    const row=data.split(',').map(Number)
    if (!valid(row)) return 'skip'
    items.push([now,row])
    return $persistentStore.write(JSON.stringify(items.slice(-5)),key)?'saved':'skip'
  }
  let body='skip'
  try {body=accept($request)} catch {}
  const headers={'Cache-Control':'no-store','Content-Type':'text/plain','X-GBF-Plus':'entry-v1'}
  $done({response:{status:200,headers,body}})
})()
