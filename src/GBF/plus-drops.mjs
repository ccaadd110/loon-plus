import {label,numeric,object} from './plus-stage.mjs'

export const rare = new Map([['10:20004','金条'],['10:215','刻之流砂']])

function collection(value) {
  if (Array.isArray(value)) return value
  if (!object(value)) return
  return Object.values(value)
}

function parse(item) {
  if (!object(item)) return
  const kind=numeric(item.item_kind), id=numeric(item.id ?? item.item_id)
  const count=Number(numeric(item.count===undefined ? 1 : item.count))
  if (!kind || !id || !count || count>10000000) return
  const key=kind+':'+id
  const name=rare.get(key) || label(item.item_name) || label(item.name)
  return {key,name,count}
}

function rowItems(row) {
  if (object(row) && 'item_kind' in row) return [row]
  return collection(row)
}

// 已知部分可列入件数。结构缺失或有无法识别的行时，整场不进入掉落率分母。
export function drops(list) {
  const rows=collection(list)
  if (!rows || rows.length>128) return null
  const items=new Map()
  let complete=true, examined=0
  for (const row of rows) {
    const cells=rowItems(row)
    if (!cells) {complete=false;continue}
    if ((examined+=cells.length)>512) return null
    for (const cell of cells) {
      const item=parse(cell)
      if (!item) {complete=false;continue}
      if (items.has(item.key)) item.count+=items.get(item.key).count
      items.set(item.key,item)
    }
  }
  if (items.size>128) return null
  return {complete,entries:[...items.values()]}
}

export function summarizeLoot(groups,items) {
  if (!items) return
  for (const item of items.entries) {
    const group=groups.get(item.key) || {key:item.key,name:item.name,count:0,hits:0}
    if (!group.name) group.name=item.name
    group.count+=item.count
    if (items.complete) group.hits++
    groups.set(item.key,group)
  }
}

export function lootRows(groups) {
  const rows=new Map(groups)
  for (const [key,name] of rare) {
    if (!rows.has(key)) rows.set(key,{key,name,count:0,hits:0})
  }
  const priority=a=>Number(rare.has(a.key))
  return [...rows.values()].sort((a,b)=>priority(b)-priority(a)||b.count-a.count||a.key.localeCompare(b.key))
}
