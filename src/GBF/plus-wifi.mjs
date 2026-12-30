// 每次只为一张图片取得一次许可。未安装配套脚本时，普通图标的响应不会被当作许可。
const maxFile=1048576
export const sceneBytes=2*maxFile,pageBytes=6*maxFile,sceneFiles=4
export function supported(network) {
  if (network?.saveData) return false
  return !network?.type || network.type==='wifi'
}

export async function permitted(send,signal) {
  const response=await send('/favicon.ico',{
    method:'GET',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',
    cache:'no-store',headers:{'X-GBF-Plus':'wifi-v1'},mode:'same-origin',signal
  })
  if (response.status!==200 || response.headers.get('X-GBF-Plus')!=='wifi-v1') return false
  return (await response.text())==='1'
}

function magic(bytes,type) {
  const starts=(...values)=>values.every((n,i)=>bytes[i]===n)
  if (type==='image/png') return starts(137,80,78,71,13,10,26,10)
  if (type==='image/jpeg') return starts(255,216,255)
  return type==='image/webp' && starts(82,73,70,70) &&
    String.fromCharCode(...bytes.slice(8,12))==='WEBP'
}

function lengthOf(h,limit) {
  const size=Number(h.get('Content-Length'))
  if (Number.isInteger(size) && size>=12 && size<=limit) return size
}

function allowed(response,limit) {
  const h=response.headers
  if (response.status!==200||response.redirected||!response.body?.getReader) return
  if (/private|no-store|no-cache|must-revalidate/i.test(h.get('Cache-Control'))) return
  if (h.has('Content-Range')||h.has('Set-Cookie')) return
  return lengthOf(h,limit)
}

async function body(response,{size,type},charge) {
  const reader=response.body.getReader(),bytes=new Uint8Array(size)
  let total=0
  try {
    while (true) {
      const {done,value}=await reader.read()
      if (done) break
      charge(value.byteLength)
      if (total+value.byteLength>size) return
      bytes.set(value,total)
      total+=value.byteLength
    }
    if (total===size && magic(bytes,type)) return new Blob([bytes],{type})
  } finally {try {await reader.cancel()} catch {}}
}

// 复用 B3 的有效期判断和正常写入路径，绝不为不可缓存或被重定向的内容补发请求。
export async function retrieve(api,key,request) {
  const {send,signal,limit,charge}=request
  const response=await send(key,{mode:'cors',credentials:'omit',redirect:'error',
    referrerPolicy:'no-referrer',priority:'low',signal})
  const size=allowed(response,Math.min(limit,maxFile))
  const type=(response.headers.get('Content-Type')||'').split(';')[0].trim().toLowerCase()
  if (!size || !['image/png','image/jpeg','image/webp'].includes(type)) return
  const rules=api.policy(response.headers,Date.now(),key)
  if (rules.reason || !(rules.expiry>Date.now())) return
  const blob=await body(response,{size,type},charge)
  if (blob && !signal.aborted) return {blob,expiry:rules.expiry,page:api.page,fallback:!!rules.fallback}
}

function allowance(stats,visit) {
  return Math.min(sceneBytes-visit.bytes,pageBytes-stats.data.read)
}

export function capacity(stats,visit) {
  return visit.count<sceneFiles && allowance(stats,visit)>=12
}

export function newVisit() {
  return {count:0,bytes:0,queue:new Set(),seen:new Set(),denied:false}
}

export async function pull(context,key,task) {
  const {api,stats,send,active}=context
  const {visit,signal}=task
  if (!capacity(stats,visit) || !active()) return
  const limit=Math.min(allowance(stats,visit),api.room())
  if (limit<12) return
  visit.count++
  stats.data.requested++
  function charge(n) {
    if (task.reset()) return
    stats.data.read+=n
    visit.bytes+=n
  }
  const row=await retrieve(api,key,{send,signal,limit,charge})
  if (!row || !active() || signal.aborted || !api.valid(row)) return
  const kind=key.includes('/sp/cjs/')?1:0
  api.save(key,row,kind)
  if (row.blob.size<=api.room()) api.remember(key,row)
  stats.prepare('wifi',key,row.blob)
  return {...row,memory:true}
}
