import {maxImage} from './plus-scene.mjs'
export const capacity=128
const topScore=12,lagCeiling=96,maxAge=12
const bounded=(n,max)=>Number.isFinite(n)?Math.min(max,Math.max(0,Math.round(n))):0

function candidate(item,accept) {
  if (!item || typeof item.url!=='string' || !accept(item.url)) return false
  return Number.isInteger(item.score) && item.score>=1 && item.score<=topScore
}

// 沿用 1.7 的图片键与热度，旧数据缺省为最近使用且耗时未知。
export function normalize(data,accept) {
  const rows=new Map()
  if (!Array.isArray(data)) return []
  for (const item of data.slice(0,capacity)) {
    if (!candidate(item,accept) || rows.has(item.url)) continue
    const {url,score,age,lag}=item
    const row={url,score,age:bounded(age,maxAge),lag:bounded(lag,lagCeiling)}
    if (Number.isInteger(item.recent)) row.recent=bounded(item.recent,7)
    rows.set(url,row)
  }
  return [...rows.values()]
}

function priority(row) {
  const bits=row.recent||0
  const repeats=16*(bits&1)+12*((bits>>1)&1)+8*((bits>>2)&1)
  return repeats+4*row.score+Math.max(0,6-2*row.age)+Math.floor(row.lag/16)
}

function used(url,previous,delay) {
  const score=previous?Math.min(topScore,previous.score+1):2
  const former=previous?.lag||0
  const cost=former?Math.round((former+delay)/2):delay
  return {url,score,age:0,lag:delay?bounded(cost,lagCeiling):former}
}

// 只记录各公共素材最近三次战斗场景是否实际显示，不存副本或战斗编号。
function mark(row,place,hit) {
  if (place.name==='fight') row.recent=((place.prior.get(row.url)?.recent||0)*2+hit)&7
  return row
}
export function ranked(previous,keys,name) {
  const old=new Map(previous.map(row=>[row.url,row])),rows=[]
  const place={name,prior:new Map(old)}
  for (const [url,delay] of keys) {
    rows.push(mark(used(url,old.get(url),delay),place,1))
    old.delete(url)
  }
  for (const item of old.values()) {
    if (item.score>1) rows.push(mark({...item,score:item.score-1,age:Math.min(maxAge,item.age+1)},place,0))
  }
  return rows.sort((a,b)=>priority(b)-priority(a)).slice(0,capacity)
}

// 满 128 张之后仍允许高分图片入选。不为反复显示的动画重复累加分数。
function weakest(place) {
  if (place.bottom) return place.bottom
  let weight=Infinity, key
  for (const [url,delay] of place.keys) {
    const value=priority(mark(used(url,place.prior.get(url),delay),place,1))
    if (value<weight) {weight=value;key=url}
  }
  return place.bottom={weight,key}
}

export function collect(place,url,row) {
  if (place.keys.has(url) || !row.blob.size || row.blob.size>maxImage) return
  const delay=row.memory || row.fresh?0:bounded(row.delay,lagCeiling)
  if (place.keys.size===capacity) {
    const bottom=weakest(place)
    if (priority(mark(used(url,place.prior.get(url),delay),place,1))<=bottom.weight) return
    place.keys.delete(bottom.key)
    place.bottom=null
  }
  place.keys.set(url,delay)
}
