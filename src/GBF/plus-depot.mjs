import {database, result, write} from './plus-db.mjs'
import {validBlob} from './plus-assets.mjs'

export const limits = {
  sound:{bytes:64*1048576, count:1200},
  zh:{bytes:16*1048576, count:400}
}
const group = item => item.kind === 'zh' ? 'zh' : 'sound'
const tables = ['files','index']

export function trimList(rows, entry, now) {
  const cap = limits[group(entry)]
  let count = 1, size = entry.size
  const keep = [entry], drop = []
  for (const row of rows) {
    if (row.key === entry.key) continue
    if (row.expiry <= now || count >= cap.count || size + row.size > cap.bytes) {
      drop.push(row.key)
      continue
    }
    keep.push(row)
    count++
    size += row.size
  }
  return {keep,drop}
}

function insert(box, entry) {
  const files = box.store('files'), index = box.store('index')
  const key = group(entry)
  const q = index.get(key)
  q.onsuccess = () => {
    const {blob,...meta} = entry
    const {keep,drop} = trimList(q.result || [],meta,Date.now())
    for (const k of drop) files.delete(k)
    files.put(entry,entry.key)
    index.put(keep,key)
  }
}

export function depot() {
  const open=database('gbf-plus-resources-v1',db=>{
    for (const name of tables) db.createObjectStore(name)
  })
  let generation=0
  async function read(item) {
    const epoch = generation
    const db = await open()
    const file = await result(db.transaction('files').objectStore('files').get(item.key))
    if (generation===epoch && validBlob(file,item)) return file
  }
  async function save(meta, blob, epoch) {
    if (epoch!==generation || !blob.size || blob.size > meta.limit) return false
    const db=await open()
    if (epoch!==generation || meta.expiry<=Date.now()) return false
    await write(db,tables,box=>insert(box,{...meta,blob,size:blob.size}))
    return true
  }
  async function recent() {
    const db=await open()
    const index=db.transaction('index').objectStore('index')
    const rows=await result(index.get('sound')) || []
    return rows.filter(row=>row.expiry>Date.now() && row.size<=524288).slice(0,16)
  }
  async function usage() {
    const db=await open()
    const index=db.transaction('index').objectStore('index')
    return Promise.all(['sound','zh'].map(async key=>{
      const rows=await result(index.get(key)) || []
      const bytes=rows.reduce((n,r)=>n+r.size,0)
      return {count:rows.length,bytes}
    }))
  }
  async function clear() {
    generation++
    const db=await open()
    await write(db,tables,box=>{for(const key of tables) box.store(key).clear()})
  }
  return {read,save,recent,usage,clear,epoch:()=>generation}
}
