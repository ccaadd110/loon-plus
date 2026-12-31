// 只接受固定长度、有限范围的进场计数和耗时。绝不把历史记录回传给页面。
{
  const day=86400000
  let key='GBFPlusEntry192',size=22,count=5,tag='entry-v1'
  function header(headers,name) {
    const field=Object.keys(headers).find(k=>k.toLowerCase()===name)
    return field===undefined?null:headers[field]
  }
  function valid(row) {
    return Array.isArray(row) &&
      row.every(n=>Number.isInteger(n)&&n>=0&&n<=30000)
  }
  function quick(row) {
    return ((row.length===9&&row[0]===1)||(row.length===10&&row[0]===2&&row[9]<=2000))&&[1,2].includes(row[8])&&row[6]<=599
  }
  function known(row) {
    return valid(row)&&(count===5?row.length===22:[78,94,108,116].includes(row.length)||quick(row))
  }
  function parse(raw) {
    let items
    try {items=JSON.parse(raw)} catch {return []}
    return Array.isArray(items)?items.slice(-count):[]
  }
  function load(now) {
    const raw=$persistentStore.read(key)
    const items=parse(raw).filter(r=>Array.isArray(r)&&Number.isInteger(r[0])&&
      now>=r[0] && now-r[0]<day && known(r[1])).map(r=>[r[0],r[1]])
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
  function missingTarget(pair,now) {
    return !pair||now-pair[0]>600000
  }
  function eligible(step,n,stats) {
    return [3,4].includes(step)&&n>0&&stats.mean<=stats.max
  }
  function supplement(items,now,data) {
    const [a,b,rev,step,n,mean,max,elapsed]=data
    if(!eligible(step,n,{mean,max})||elapsed>29999)return
    const pair=items.find(([,v])=>[94,108,116].includes(v.length)&&v[22]===a&&v[23]===b)
    if(missingTarget(pair,now))return
    const row=pair[1],index=step===3?61:64,flag=step===3?1:2
    if(rev<=row[24]||row[index]&&!(row[93]&flag))return
    row[24]=rev
    row[93]|=flag
    row.splice(index,3,n,mean,max)
    row[step+64]=elapsed
  }
  function apply(items,now,row) {
    if(!valid(row))return false
    if(size>=108&&quick(row)&&row.length===(size===116?10:9))items.push([now,row])
    else if(size>=94&&row.length===8)supplement(items,now,row)
    else if(row.length===size)merge(items,now,row)
    else return false
    return $persistentStore.write(JSON.stringify(items.slice(-count)),key)
  }
  function accept(request) {
    if (request.method!=='GET' || !/^https:\/\/(?:gbf\.game\.mbga\.jp|game\.granbluefantasy\.jp)(?::443)?\/favicon\.ico$/.test(request.url)) return 'skip'
    const version=header(request.headers,'x-gbf-plus')
    if(['entry-v2','entry-v3','entry-v4','entry-v5'].includes(version)){
      tag=version
      key='GBFPlusEntry193'
      count=20
      size={'entry-v2':78,'entry-v3':94,'entry-v4':108,'entry-v5':116}[tag]
    }else if(version!==tag)return 'skip'
    const data=header(request.headers,'x-gbf-metrics')
    const now=Date.now(),items=load(now)
    if (data===null) return 'ready'
    if (bad(data)) return 'skip'
    const row=data.split(',').map(Number)
    return apply(items,now,row)?'saved':'skip'
  }
  let body='skip'
  try {body=accept($request)} catch {}
  const headers={'Cache-Control':'no-store','Content-Type':'text/plain','X-GBF-Plus':tag}
  $done({response:{status:200,headers,body}})
}
