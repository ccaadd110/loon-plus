import {sceneOf,maxImage} from './plus-scene.mjs'

export const animationBudget=1572864
const maxAnimation=1048576,smallBudget=1048576
const battle=/[/](?:raid(?:_multi)?|battle|raidmulti|cjs|multiraid|quest_battle)(?:[/_]|[.])/i
const finish=/[/](?:result(?:_multi)?|raid_result|quest_result|reward|treasure|battle_result)(?:[/_]|[.])/i
const staging=/^#(?:quest|event[^/]*)(?:[/][a-z0-9_-]+)?[/](?:supporter|assist|confirm|party|formation|select_supporter)(?:[/?]|$)/i

const returning=/^#(?:result(?:_?multi)?|raid_result|battle_result|quest[/]result)(?:[/?]|$)/i

export function prediction(hash) {
  const scene=sceneOf(hash)
  if (scene==='fight') return 'result'
  if (scene==='rescue'||scene==='party'||staging.test(hash)) return 'fight'
  if (scene==='home' || returning.test(hash)) return 'rescue'
  return ''
}

function matching(scene,url) {
  if (scene==='rescue') return false
  return scene==='result'?finish.test(url):battle.test(url)&&!finish.test(url)
}

function valid(row,now) {
  return row && Number.isInteger(row.size) && row.size>0 && row.expiry>now
}

function candidates(api,{known,rows,now,scene}) {
  const sources=new Map()
  for (const row of [...known,...rows]) {
    if (!valid(row,now)) continue
    if (!api.accept(row.url) || api.present(row.url)) continue
    if (!sources.has(row.url)) sources.set(row.url,row)
  }
  const list=[]
  for (const row of sources.values()) {
    if (known.includes(row)||matching(scene,row.url)) list.push(row)
  }
  return list
}

function take(rows,bytes,limit) {
  const list=[]
  for (const row of rows) {
    if (row.size>bytes) continue
    list.push(row)
    bytes-=row.size
    if (list.length===limit) break
  }
  return list
}

export function choose(api,options) {
  const list=candidates(api,options)
  const limit=Math.min(10,options.budget?.count??10)
  const bytes=Math.min(smallBudget,options.budget?.bytes??smallBudget)
  const small=take(list.filter(row=>row.size<=maxImage),bytes,limit)
  const sheets=list.filter(row=>row.size>maxImage && row.size<=maxAnimation && row.url.includes('/sp/cjs/'))
  // 热度来自原图库内的实际复用。给前台至少留 1 MiB，仍遵守两张和 1.5 MiB 的双上限。
  sheets.sort((a,b)=>(b.heat||0)-(a.heat||0)||(b.used||0)-(a.used||0))
  const room=(api.room?.()??Infinity)-small.reduce((n,r)=>n+r.size,0)-smallBudget
  const large=options.scene==='fight'?take(sheets,Math.min(room,animationBudget),2):[]
  return {small,large}
}

// 不复制图片或延长 Blob 生命周期。保护对象与热缓存内实际内容相同才有效。
export function protection() {
  let hits=new WeakMap(),bytes=0
  const shield=new Map()
  function forget(key) {
    bytes-=shield.get(key)
    shield.delete(key)
  }
  function seen(key,blob) {
    if (blob.size>maxImage) return
    const repeated=hits.get(blob)===key
    hits.set(blob,key)
    const protectedBefore=shield.has(key)
    if (protectedBefore) forget(key)
    if (!repeated) return protectedBefore
    shield.set(key,blob.size)
    bytes+=blob.size
    while (shield.size>64||bytes>8388608) forget(shield.keys().next().value)
    return !protectedBefore
  }
  function safe(key,item) {
    return shield.has(key) && item?.expiry>Date.now() && hits.get(item.blob)===key
  }
  function victim(hot) {
    for (const [key,item] of hot) if (!safe(key,item)) return key
    return hot.keys().next().value
  }
  function count(hot) {
    let n=0
    for (const key of shield.keys()) if (safe(key,hot.get(key))) n++
    return n
  }
  function clear() {hits=new WeakMap();shield.clear();bytes=0}
  return {seen,victim,count,clear}
}
