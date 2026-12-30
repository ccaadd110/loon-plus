import {eligible,maxImage,sceneOf} from './plus-scene.mjs'
import {candidates,recentImages} from './plus-assets.mjs'
import {result} from './plus-db.mjs'

const maxReads=12, maxBytes=1048576

// 冷启动没有场景记录时，只认完整的目录段。普通文件名和参数不参与判断。
export function hintOf(url) {
  const path=url.split('?',1)[0]
  const match=/[/]img[/](?:sp|sprite)[/](quest[/]assist|[a-z_]+)[/]/i.exec(path)
  return match?sceneOf('#'+match[1]):''
}

export function plan(name,learned,recent) {
  const list=new Map()
  for (const row of learned) if (row) list.set(row.url,{...row,group:name})
  const general=[]
  for (const row of recent) {
    if (!row || list.has(row.url)) continue
    const hint=name && hintOf(row.url)
    if (hint===name && name) list.set(row.url,{...row,group:name})
    if (!hint) general.push({...row,group:'common'})
  }
  return [...list.values(),...general]
}

function fits(api,entry,remaining) {
  return api.valid(entry) && entry.blob.size>0 && entry.blob.size<=Math.min(maxImage,remaining)
}

export async function prepare(api,row,remaining) {
  const entry=await api.read(row.url)
  if (!api.live() || api.present(row.url) || !fits(api,entry,remaining)) return
  if (api.room && entry.blob.size>api.room()) return
  if (!api.remember(row.url,entry)) return
  return entry.blob
}

function warmer(api,meter) {
  let remaining=maxBytes,reads=0
  const available=()=>api.live() && reads<maxReads && remaining>0
  async function add(items) {
    for (const row of items) {
      if (!available()) break
      if (!eligible(row,api.accept,Date.now()) || row.size>remaining || api.present(row.url)) continue
      reads++
      const blob=await prepare(api,row,remaining)
      if (!blob) continue
      remaining-=blob.size
      meter.prepared(row.group,row.url,blob)
    }
  }
  return {add,available}
}

export function preload(api,items,meter) {
  return warmer(api,meter).add(items)
}

// 先看索引再读原图。失效的网址直接略过，绝不在预热路径补发网络请求。
export async function metadata(api,profile) {
  if (!profile.length) return []
  const table=api.db.transaction('meta').objectStore('meta')
  return Promise.all(profile.map(row=>result(table.get(row.url))))
}

export async function warmScene(api,options,meter) {
  const {name,profile,initial}=options
  if (!api.live()) return
  const learned=(await metadata(api,profile)).filter(row=>eligible(row,api.accept,Date.now()))
  const batch=warmer(api,meter)
  await batch.add(plan(name,learned,[]))
  if (!batch.available() || (!initial && learned.length)) return
  const recent=candidates(await recentImages(api),Date.now())
  const prior=new Set(learned.map(row=>row.url))
  const items=plan(name,[],recent.filter(row=>!prior.has(row.url)))
  await batch.add(initial?items:items.filter(item=>item.group===name))
}
