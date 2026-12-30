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
    rows.set(url,{url,score,age:bounded(age,maxAge),lag:bounded(lag,lagCeiling)})
  }
  return [...rows.values()]
}

function priority(row) {
  return 4*row.score+Math.max(0,6-2*row.age)+Math.floor(row.lag/16)
}

function used(url,previous,delay) {
  const score=previous?Math.min(topScore,previous.score+1):2
  const former=previous?.lag||0
  const cost=former?Math.round((former+delay)/2):delay
  return {url,score,age:0,lag:delay?bounded(cost,lagCeiling):former}
}

export function ranked(previous,keys) {
  const old=new Map(previous.map(row=>[row.url,row])),rows=[]
  for (const [url,delay] of keys) {
    rows.push(used(url,old.get(url),delay))
    old.delete(url)
  }
  for (const item of old.values()) {
    if (item.score>1) rows.push({...item,score:item.score-1,age:Math.min(maxAge,item.age+1)})
  }
  return rows.sort((a,b)=>priority(b)-priority(a)).slice(0,capacity)
}

// 满 128 张之后仍允许高分图片入选。不为反复显示的动画重复累加分数。
function weakest(place) {
  if (place.bottom) return place.bottom
  let weight=Infinity, key
  for (const [url,delay] of place.keys) {
    const value=priority(used(url,place.prior.get(url),delay))
    if (value<weight) {weight=value;key=url}
  }
  return place.bottom={weight,key}
}

export function collect(place,url,row) {
  if (place.keys.has(url) || !row.blob.size || row.blob.size>maxImage) return
  const delay=row.memory || row.fresh?0:bounded(row.delay,lagCeiling)
  if (place.keys.size===capacity) {
    const bottom=weakest(place)
    if (priority(used(url,place.prior.get(url),delay))<=bottom.weight) return
    place.keys.delete(bottom.key)
    place.bottom=null
  }
  place.keys.set(url,delay)
}
