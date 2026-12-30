import {database,write} from './plus-db.mjs'
import {recordKey} from './plus-stage.mjs'

export const startLimit=7200000
export const lifetime=180*86400000
const tables=['begins','runs']

function trim(table, cutoff, cap) {
  const total=table.count()
  total.onsuccess=()=>{
    let size=total.result
    const q=table.index('at').openKeyCursor()
    q.onsuccess=()=>{
      const cursor=q.result
      if (!cursor || (cursor.key>=cutoff && size<=cap)) return
      table.delete(cursor.primaryKey)
      size--
      cursor.continue()
    }
  }
}

function readOne(table,key,cb) {
  const q=table.get(key)
  q.onsuccess=()=>cb(q.result)
}

export function mergeStart(previous,record) {
  if (!previous || record.at-previous.at>startLimit) return record
  return {...record,at:Math.min(record.at,previous.at),
    quest:record.quest || previous.quest,name:record.name || previous.name}
}

export function elapsed(start,at) {
  if (!start) return null
  const ms=at-start.at
  return ms>=1000 && ms<=startLimit ? ms : null
}

function putStart(box,entry) {
  const runs=box.store('runs'), begins=box.store('begins')
  readOne(runs,entry.key,done=>{
    if (done) return
    readOne(begins,entry.key,old=>{
      begins.put(mergeStart(old,entry))
      trim(begins,entry.at-startLimit,128)
    })
  })
}

function putRun(box,entry) {
  const runs=box.store('runs'), begins=box.store('begins')
  readOne(runs,entry.key,prior=>{
    begins.delete(entry.key)
    if (prior) {box.value='duplicate'; return}
    runs.add(entry)
    trim(runs,entry.at-lifetime,20000)
    trim(begins,entry.at-startLimit,128)
    box.value='saved'
  })
}

function finish(box,entry) {
  readOne(box.store('begins'),entry.key,begin=>{
    const duration=elapsed(begin,entry.at)
    if (duration) {
      entry.quest ||= begin.quest
      entry.name ||= begin.name
    }
    putRun(box,{...entry,duration,recent:-entry.at})
  })
}

// 用时间和去重键合成稳定游标。分批取最近的记录，同毫秒完结的多场也不会遗漏。
function visit(db,span,accept) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('runs')
    tx.onabort=()=>reject(tx.error)
    tx.oncomplete=resolve
    const index=tx.objectStore('runs').index('byTime')
    const limit=128
    function page(from) {
      const range=IDBKeyRange.bound(from,[-span.from,[]],true)
      const batch=index.getAll(range,limit)
      batch.onsuccess=()=>{
        const rows=batch.result
        for (const row of rows) accept(row)
        const last=rows[rows.length-1]
        if (rows.length===limit) page([last.recent,last.key])
      }
    }
    page([-span.to,[]])
  })
}

export function historyStore() {
  const open=database('gbf-plus-battles-v1',db=>{
    for (const name of tables) {
      const store=db.createObjectStore(name,{keyPath:'key'})
      store.createIndex('at','at')
      if (name==='runs') store.createIndex('byTime',['recent','key'])
    }
  })
  let epoch=0, queue=Promise.resolve()
  function run(action) {
    const work=queue.then(action)
    queue=work.catch(()=>{})
    return work
  }
  function add(kind,record,at) {
    const expected=epoch
    return run(async()=>{
      const key=await recordKey(record)
      const db=await open()
      if (epoch!==expected) return
      const {mode,quest='',name='',items=null}=record
      const entry={key,at,mode,quest,name}
      return write(db,tables,box=>kind==='start'?putStart(box,entry):finish(box,{...entry,items}))
    })
  }
  async function scan(span,accept) {
    await queue
    const db=await open()
    await write(db,tables,box=>{
      trim(box.store('runs'),Date.now()-lifetime,20000)
      trim(box.store('begins'),Date.now()-startLimit,128)
    })
    if (span.to>span.from) await visit(db,span,accept)
  }
  function clear() {
    epoch++
    return run(async()=>write(await open(),tables,box=>{
      for(const name of tables) box.store(name).clear()
    }))
  }
  return {add,scan,clear,epoch:()=>epoch}
}
