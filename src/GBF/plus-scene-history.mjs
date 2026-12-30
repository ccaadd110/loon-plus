import {result,write} from './plus-db.mjs'
import {slots,shortlist,perScene,eligible} from './plus-scene.mjs'

export function sceneKey(name) {
  if (Object.prototype.hasOwnProperty.call(slots,name)) return 'gbf-plus-scene-v1:'+name
}

function accepted(item,accept) {
  if (!item || typeof item.url!=='string' || !accept(item.url)) return false
  return Number.isInteger(item.score) && item.score>=1 && item.score<=12
}

export function indexRows(value,accept) {
  if (!Array.isArray(value)) return []
  const seen=new Set(),rows=[]
  for (const item of value.slice(0,perScene)) {
    if (!accepted(item,accept) || seen.has(item.url)) continue
    seen.add(item.url)
    rows.push({url:item.url,score:item.score})
  }
  return rows
}

// 只查询有限条元数据，所有后续操作都在 IDB 回调中发起。
export function checked(table,urls,finish) {
  let remaining=urls.size
  const valid=new Set()
  for (const url of urls) {
    const query=table.get(url)
    query.onsuccess=()=>{
      if (eligible(query.result,key=>key===url,Date.now())) valid.add(url)
      if (!--remaining) finish(valid)
    }
  }
}

// 读旧分数、核对图库、写新分数在同一个事务中完成，避免并发标签互相覆盖。
function persist(api,id,keys) {
  return write(api.db,['usage','meta'],box=>{
    const store=box.store('usage'),query=store.get(id)
    query.onsuccess=()=>{
      const previous=indexRows(query.result,api.accept)
      const urls=new Set([...keys,...previous.map(row=>row.url)])
      checked(box.store('meta'),urls,valid=>{
        const prior=previous.filter(item=>valid.has(item.url))
        const usable=keys.filter(url=>valid.has(url))
        if (usable.length) store.put(shortlist(prior,usable),id)
      })
    }
  })
}

export function sceneBook(api,fail) {
  const memory=new Map()
  let limited=false
  function fallback() {
    if (!limited) fail()
    limited=true
  }
  async function read(name) {
    const id=sceneKey(name)
    if (!id) return []
    if (!limited) {
      try {
        const store=api.db.transaction('usage').objectStore('usage')
        const rows=indexRows(await result(store.get(id)),api.accept)
        return rows
      } catch { fallback() }
    }
    return memory.get(id)||[]
  }
  function learn(place) {
    const id=sceneKey(place.name)
    if (!id || !place.keys.size) return
    const keys=[...place.keys].filter(api.accept).slice(0,perScene)
    if (!keys.length) return
    memory.set(id,shortlist(memory.get(id)||[],keys))
    if (!limited) return persist(api,id,keys).catch(fallback)
  }
  // B3 会在统一的清空事务中清除 usage，这里只需同步丢弃内存副本。
  return {read,learn,clear(){memory.clear();limited=false}}
}
