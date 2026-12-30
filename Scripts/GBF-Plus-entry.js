// 只接受固定长度、有限范围的进场计数和耗时。绝不把历史记录回传给页面。
{
  const day=86400000
  let key='GBFPlusEntry192',size=22,count=5,tag='entry-v1'
  function header(headers,name) {
    const field=Object.keys(headers).find(k=>k.toLowerCase()===name)
    return field===undefined?null:headers[field]
  }
  function valid(row) {
    return Array.isArray(row) && row.length===size &&
      row.every(n=>Number.isInteger(n)&&n>=0&&n<=30000)
  }
  function parse(raw) {
    let items
    try {items=JSON.parse(raw)} catch {return []}
    return Array.isArray(items)?items.slice(-count):[]
  }
  function load(now) {
    const raw=$persistentStore.read(key)
    const items=parse(raw).filter(r=>Array.isArray(r)&&Number.isInteger(r[0])&&
      now>=r[0] && now-r[0]<day && valid(r[1])).map(r=>[r[0],r[1]])
    if (raw && !items.length) $persistentStore.remove(key)
    else if (items.length && JSON.stringify(items)!==raw) $persistentStore.write(JSON.stringify(items),key)
    return items
  }
  function merge(items,now,row) {
    if(size===22){items.push([now,row]);return}
    const slot=items.find(([,v])=>v[22]===row[22]&&v[23]===row[23])
    if(!slot)items.push([now,row])
    else if(slot[1][24]<row[24])slot[1]=row
  }
  function bad(data) {
    return typeof data!=='string' || data.length>=size*6 || !/^[0-9]{1,5}(?:,[0-9]{1,5})*$/.test(data)
  }
  function accept(request) {
    if (request.method!=='GET' || !/^https:\/\/(?:gbf\.game\.mbga\.jp|game\.granbluefantasy\.jp)(?::443)?\/favicon\.ico$/.test(request.url)) return 'skip'
    const version=header(request.headers,'x-gbf-plus')
    if(version==='entry-v2'){
      tag=version
      key='GBFPlusEntry193'
      count=20
      size=78
    }else if(version!==tag)return 'skip'
    const data=header(request.headers,'x-gbf-metrics')
    const now=Date.now(),items=load(now)
    if (data===null) return 'ready'
    if (bad(data)) return 'skip'
    const row=data.split(',').map(Number)
    if (!valid(row)) return 'skip'
    merge(items,now,row)
    return $persistentStore.write(JSON.stringify(items.slice(-count)),key)?'saved':'skip'
  }
  let body='skip'
  try {body=accept($request)} catch {}
  const headers={'Cache-Control':'no-store','Content-Type':'text/plain','X-GBF-Plus':tag}
  $done({response:{status:200,headers,body}})
}
