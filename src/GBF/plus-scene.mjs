export const slots={home:'主页',rescue:'救援',party:'编成',fight:'战斗'}
const labels={...slots,common:'常用图'}
const routes=[
  ['home',/^#mypage(?:[/?]|$)/i],
  ['rescue',/^#(?:quest[/]assist|assist|rescue)(?:[/?]|$)/i],
  ['party',/^#(?:party|formation|organize)(?:[/?]|$)/i],
  ['fight',/^#(?:raid_multi|raid|multiraid|battle|coopraid)(?:[/?]|$)/i]
]
export const perScene=24
export const maxImage=262144

export function sceneOf(hash) {
  return routes.find(([,match])=>match.test(hash))?.[0]||''
}

function small(size) {
  return Number.isInteger(size) && size>0 && size<=maxImage
}
export function eligible(row,valid,now) {
  if (!row || !small(row.size) || typeof row.url!=='string') return false
  return Number.isFinite(row.expiry) && row.expiry>now && valid(row.url)
}

// 按进入场景的次数学习。同一轮重复刷新的图只算一次，优先保留先出现的图。
export function shortlist(previous,keys) {
  const scores=new Map()
  for (const item of previous) scores.set(item.url,Math.max(0,item.score-1))
  const batch=[]
  for (const url of new Set(keys)) {
    batch.push({url,score:Math.min(12,(scores.get(url)||0)+2)})
    scores.delete(url)
  }
  for (const [url,score] of scores) if (score>0) batch.push({url,score})
  return batch.sort((a,b)=>b.score-a.score).slice(0,perScene)
}

const blank=()=>({prepared:0,used:0,bytes:0})
const rate=slot=>slot.prepared?Math.round(slot.used/slot.prepared*100)+'%':'—'

// 只持有引用标记。URL 相同但 Blob 已被淘汰、换版或重新读库，不算预热收益。
export function benefits() {
  const total=blank(),groups=new Map()
  let tickets=new WeakMap()
  function prepared(scene,key,blob) {
    if (!groups.has(scene)) groups.set(scene,blank())
    const source=groups.get(scene)
    for (const row of [total,source]) {
      row.prepared++
      row.bytes+=blob.size
    }
    tickets.set(blob,{key,source})
  }
  function used(key,entry) {
    if (!entry.memory) return
    const ticket=tickets.get(entry.blob)
    if (!ticket || ticket.key!==key) return
    tickets.delete(entry.blob)
    total.used++
    ticket.source.used++
    return true
  }
  function rows() {
    return ['本地预热 '+total.prepared+' 张 · '+(total.bytes/1048576).toFixed(2)+' MiB',
      '实际用到 '+total.used+' / '+total.prepared+' · 利用率 '+rate(total),
      '免前台读库 '+total.used+' 次']
  }
  function details() {
    return Object.entries(labels).map(([id,label])=>{
      const row=groups.get(id)||blank()
      return label+'  '+row.used+' / '+row.prepared+' · '+rate(row)
    })
  }
  return {total,prepared,used,rows,details,pending:blob=>tickets.has(blob),release(){tickets=new WeakMap()}}
}
