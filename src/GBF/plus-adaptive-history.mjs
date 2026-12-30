import {write,result} from './plus-db.mjs'
import {sceneKey,checked} from './plus-scene-history.mjs'
import {tuning,adjust,completed} from './plus-adaptive.mjs'
import {normalize,ranked,capacity} from './plus-observed.mjs'

const empty=name=>({images:[],state:tuning(undefined,name)})
const budgetKey=name=>'gbf-plus-budget-v1:'+name

async function readPair(api,name) {
  const store=api.db.transaction('usage').objectStore('usage')
  const [images,state]=await Promise.all([
    result(store.get(sceneKey(name))),result(store.get(budgetKey(name)))])
  return {images:normalize(images,api.accept),state:tuning(state,name)}
}

// 保留 1.7 的数组结构和图片键。调节结果单独存为合计数，旧版可以直接忽略。
function save(box,api,change) {
  const store=box.store('usage')
  const {name,keys,sample}=change
  const images=store.get(sceneKey(name)),budget=store.get(budgetKey(name))
  // 同一事务的请求按入队顺序返回。更新前重读最新状态，避免覆盖其他标签的学习结果。
  budget.onsuccess=()=>{
    const previous=normalize(images.result,api.accept)
    const rows=ranked(previous,keys,name), state=adjust(tuning(budget.result,name),sample)
    const urls=new Set(rows.map(row=>row.url))
    checked(box.store('meta'),urls,valid=>{
      if (!valid.size) return
      const retained=rows.filter(row=>valid.has(row.url))
      store.put(retained,sceneKey(name))
      store.put(state,budgetKey(name))
    })
  }
}

export function adaptiveBook(api,fail) {
  const memory=new Map()
  let limited=false,epoch=0
  function fallback(id) {
    if (epoch!==id || limited) return
    limited=true
    fail()
  }
  async function read(name) {
    if (!sceneKey(name)) return empty()
    const id=epoch,prior=memory.get(name)
    if (!limited) {
      try {
        const value=await readPair(api,name)
        if (id===epoch && memory.get(name)===prior) memory.set(name,value)
        return value
      } catch { fallback(id) }
    }
    return memory.get(name)||empty(name)
  }
  function learn(place) {
    const {name}=place
    if (!sceneKey(name) || !place.keys.size) return
    const keys=new Map([...place.keys].slice(0,capacity).filter(([url])=>api.accept(url)))
    if (!keys.size) return
    const sample=completed(place),id=epoch
    const previous=memory.get(name)||empty(name)
    memory.set(name,{images:ranked(previous.images,keys,name),state:adjust(previous.state,sample)})
    if (limited) return
    return write(api.db,['usage','meta'],box=>save(box,api,{name,keys,sample})).catch(()=>fallback(id))
  }
  function clear() {epoch++;memory.clear();limited=false}
  return {read,learn,clear,limited:()=>limited}
}
