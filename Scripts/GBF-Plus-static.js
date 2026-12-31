// 只复用 CDN 明确声明 public、immutable 的四类公开文件。未命中不改请求或响应。
{
  const path=/^https:\/\/prd-game-a-(gbf|granbluefantasy)\.akamaized\.net(?::443)?\/(assets(?:_en)?)\/([0-9]{8,14})\/(js\/(?:vendor\/require|require-config|main)\.js|css\/common\/index\.css)$/
  const files=['js/vendor/require.js','js/require-config.js','js/main.js','css/common/index.css']
  const limit=1024*1024,ttl=7*86400
  function headers(input) {
    const result=Object.create(null)
    for(const [name,value] of Object.entries(input||{}))result[name.toLowerCase()]=String(value).trim()
    return result
  }
  function skip(h) {
    return Object.keys(h).some(k=>/^(?:if-|cookie$|authorization$|proxy-authorization$|range$|pragma$)/.test(k))||
      /no-cache|no-store|max-age\s*=\s*0/i.test(h['cache-control']||'')
  }
  function target(req) {
    const m=path.exec(req.url)
    if(!m||req.method!=='GET')return
    const h=headers(req.headers)
    const origin=m[1]==='gbf'?'https://gbf.game.mbga.jp':'https://game.granbluefantasy.jp'
    if(skip(h)||h.origin&&h.origin!==origin)return
    const index=files.indexOf(m[4])
    return {key:'GBFPlusBoot196.'+m[1]+'.'+index,lang:m[2],version:m[3],css:index===3,origin}
  }
  function lifetime(h,now) {
    const cc=h['cache-control']||''
    if(!/\bpublic\b/i.test(cc)||!/\bimmutable\b/i.test(cc)||/no-store|no-cache|private|revalidate/i.test(cc))return 0
    const age=Number(h.age||0),date=h.date?Date.parse(h.date):now
    const max=Number(/(?:^|,)\s*max-age\s*=\s*(\d+)(?:,|$)/i.exec(cc)?.[1])
    if(!Number.isSafeInteger(age)||age<0||!Number.isSafeInteger(max))return 0
    return Math.floor(Math.min(ttl,max-Math.max(age,(now-date)/1000)))
  }
  function allowed(h,t) {
    if(['set-cookie','content-range','location','content-disposition','content-security-policy','cross-origin-resource-policy'].some(k=>k in h))return false
    if(h.vary&&!/^(?:accept-encoding|origin)(?:\s*,\s*(?:accept-encoding|origin))*$/i.test(h.vary))return false
    if(h['access-control-allow-origin']!==t.origin)return false
    const type=(h['content-type']||'').toLowerCase().replace(/\s/g,'').replace(/;charset=utf-8$/,'')
    return t.css?type==='text/css':/^(?:application|text)\/javascript$/.test(type)
  }
  function usable(body) {
    return typeof body==='string'&&body.length>0&&body.length<=limit&&!/^\s*</.test(body)&&
      !/[\u0000\ufffd]/.test(body)&&new TextEncoder().encode(body).length<=limit
  }
  // 检测本机存储截断和损坏。内容只来自受信任的 HTTPS 响应。
  function checksum(t,v) {
    const text=[t.key,v.lang,v.version,v.until,v.body].join('|')
    let n=2166136261
    for(let i=0;i<text.length;i++)n=Math.imul(n^text.charCodeAt(i),16777619)
    return n>>>0
  }
  function read(t) {
    const raw=$persistentStore.read(t.key)
    if(!raw||raw.length>limit*2+256)return
    try {return JSON.parse(raw)}catch{}
  }
  // 小型缓存索引和正文分开，命中不重写大文件。仅保留当前版本的两个累计数。
  function count(t,v,hit) {
    const key=t.key+'.index'
    try {
      const raw=$persistentStore.read(key)
      const old=raw?JSON.parse(raw):null
      const same=old?.version===v.version&&old.lang===v.lang&&old.until>Date.now()
      const add=(n,x)=>same&&Number.isSafeInteger(n)&&n>=0?Math.min(n+x,1000000):x
      const entry={version:v.version,lang:v.lang,until:v.until,
        hits:add(old?.hits,Number(hit)),writes:add(old?.writes,Number(!hit))}
      $persistentStore.write(JSON.stringify(entry),key)
    }catch{}
  }
  function save(t,r,now) {
    if(Number(r.status)!==200||r.url&&r.url!==$request.url)return
    const h=headers(r.headers),seconds=lifetime(h,now)
    if(!(seconds>0)||!allowed(h,t)||!usable(r.body))return
    if(h['content-length']&&!h['content-encoding']&&Number(h['content-length'])!==new TextEncoder().encode(r.body).length)return
    const prev=read(t)
    if(prev?.until>now&&Number(prev.version)>Number(t.version))return
    const v={version:t.version,lang:t.lang,until:now+seconds*1000,body:r.body}
    v.check=checksum(t,v)
    if($persistentStore.write(JSON.stringify(v),t.key))count(t,v,false)
  }
  function replay(t,now) {
    const v=read(t)
    if(!v||v.lang!==t.lang||v.version!==t.version||!Number.isSafeInteger(v.until))return
    const seconds=Math.floor((v.until-now)/1000)
    if(seconds<=0||seconds>ttl||!usable(v.body)||checksum(t,v)!==v.check)return
    const headers={'Content-Type':(t.css?'text/css':'text/javascript')+';charset=UTF-8',
      'Access-Control-Allow-Origin':t.origin,'Cache-Control':'private, max-age='+seconds+', immutable',
      'X-Content-Type-Options':'nosniff','X-GBF-Cache':'hit'}
    count(t,v,true)
    return {response:{status:200,headers,body:v.body}}
  }
  let result
  try {
    const t=target($request)
    if(t&&typeof $response==='undefined')result=replay(t,Date.now())
    else if(t)save(t,$response,Date.now())
  }catch{}
  $done(result||{})
}
