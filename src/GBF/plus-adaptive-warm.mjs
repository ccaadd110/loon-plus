import {eligible,maxImage} from './plus-scene.mjs'
import {quota} from './plus-adaptive.mjs'
import {prepare,metadata,plan} from './plus-warm.mjs'
import {recentImages,candidates} from './plus-assets.mjs'

const batchSize=8,waitSlice=24,waitLimit=60
const wait=ms=>new Promise(ok=>setTimeout(ok,ms))
export function begin() {
  return {reads:0,bytes:0,prepared:0,used:0,byCount:0,bySize:0,yields:0,waits:0,
    misses:new Map(),warmed:new WeakSet(),done:false,blocked:false}
}

// 暂停派发新任务，已读出的图片仍可被同网址的前台请求复用。
async function available(api,round) {
  if (!api.live() || round.blocked) return false
  if (!api.busy()) return true
  round.yields++
  while (api.busy()) {
    if (++round.waits>waitLimit) {
      round.blocked=true
      return false
    }
    await wait(waitSlice)
    if (!api.live()) return false
  }
  return api.live()
}

function exhausted(place) {
  const {state,round}=place
  if (round.reads>=state.amount) return 'byCount'
  if (round.bytes>=quota(state)) return 'bySize'
}

function defer(place,row,reason) {
  if (row.group===place.name) place.round.misses.set(row.url,reason)
}

function reasonFor(place,size) {
  if (place.round.reads>=place.state.amount) return 'byCount'
  if (size>quota(place.state)-place.round.bytes) return 'bySize'
}

async function readOne(api,context,row) {
  const {place,meter}=context,{round,state}=place
  if (!eligible(row,api.accept,Date.now()) || api.present(row.url)) return
  const left=quota(state)-round.bytes
  const reason=reasonFor(place,row.size)
  if (reason) return defer(place,row,reason)
  if (!await available(api,round) || api.present(row.url)) return
  if (row.size>api.room()) {round.blocked=true;return}
  round.reads++
  const blob=await prepare(api,row,left)
  if (!blob) {
    if (row.size>api.room()) round.blocked=true
    return
  }
  round.bytes+=blob.size
  meter.prepared(row.group,row.url,blob)
  if (row.group===place.name) {
    round.warmed.add(blob)
    round.prepared++
  }
}

export async function serve(api,context,rows) {
  for (const row of rows) {
    if (!api.live() || context.place.round.blocked) break
    await readOne(api,context,row)
  }
}

// 命中必须来自本轮的同一份 Blob。只有因限额跳过、后来确实从图库读出的小图才算遗漏。
export function attribute(place,url,entry) {
  const {round}=place
  if (entry.credited && round.warmed.delete(entry.blob)) {
    round.used++
    return true
  }
  if (entry.fresh || entry.memory || entry.blob.size>maxImage) return false
  const reason=round.misses.get(url)
  if (!reason) return false
  round.misses.delete(url)
  round[reason]++
  return true
}

function remaining(api,place,entries) {
  for (const row of entries) {
    if (!api.present(row.url)) place.round.misses.set(row.url,exhausted(place))
  }
}

// 先分批查元数据，额度已用尽时不再读剩余索引。候选仍可通过后续真实读图验证。
async function known(api,context,images) {
  const {place}=context
  const pending=images.filter(row=>!api.present(row.url))
  let usable=images.length-pending.length
  for (let start=0;start<pending.length;start+=batchSize) {
    if (exhausted(place)) {
      remaining(api,place,pending.slice(start))
      break
    }
    if (!await available(api,place.round)) break
    const records=await metadata(api,pending.slice(start,start+batchSize))
    const rows=records.filter(row=>eligible(row,api.accept,Date.now()))
    usable+=rows.length
    await serve(api,context,plan(place.name,rows,[]))
  }
  return usable
}

async function fallback(api,context,initial) {
  const {place}=context
  if (exhausted(place) || !await available(api,place.round)) return
  const recent=candidates(await recentImages({...api,live:()=>api.live()&&!api.busy()}),Date.now())
  const rows=plan(place.name,[],recent.filter(row=>!place.prior.has(row.url)))
  await serve(api,context,initial?rows:rows.filter(row=>row.group===place.name))
}

export async function adaptiveWarm(api,options,meter) {
  const {place,profile,initial}=options
  if (!api.live()) return
  place.state=profile.state
  place.prior=new Map(profile.images.map(row=>[row.url,row]))
  place.bottom=null
  const context={place,meter}
  const found=await known(api,context,profile.images)
  // 常用图已在内存也算覆盖，有有效名单时不拿其他场景的图片补足额度。
  if (!found) await fallback(api,context,initial)
  place.round.done=api.live() && !place.round.blocked
}
