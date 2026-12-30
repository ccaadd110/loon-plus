import {observe} from './plus-observer.mjs'
import {started,completed,matchBattle,route} from './plus-stage.mjs'
import {historyStore} from './plus-history.mjs'
import {report,period} from './plus-report.mjs'

function counters(){return {saved:0,duplicate:0,skipped:0,errors:0}}

function monitor(kit,store,loot) {
  let stats=counters()
  function error() { stats.errors++; kit.notify?.('runs') }
  function add(kind,entry,at) {
    if (!entry) {stats.skipped++; return}
    const epoch=store.epoch()
    store.add(kind,entry,at).then(state=>{
      if (!state || epoch!==store.epoch()) return
      stats[state]++
      kit.notify?.('runs')
    }).catch(error)
  }
  function onRoute() {
    const where=route(location.hash)
    if (where) add('start',where,Date.now())
  }
  observe(kit,path=>{
    const key=matchBattle(path)
    if (!key) return
    const where=route(location.hash), epoch=store.epoch()
    return (body,now)=>{
      if (epoch!==store.epoch()) return
      if (key.id) add('result',completed(key,body,loot?.drops),now)
      else add('start',started(key,body,where),now)
    }
  })
  window.addEventListener('hashchange',onRoute)
  onRoute()
  return {state:()=>stats,reset:()=>{stats=counters()}}
}

export function battles(kit,loot) {
  const store=historyStore()
  const tracker=monitor(kit,store,loot)
  async function read(options) {
    const span=period(options.unit,options.offset)
    const {accept,summary}=report(options,loot)
    await store.scan(span,accept)
    const groups=[...summary.groups.values()].sort((a,b)=>b.count-a.count)
    const rows=loot?.lootRows(summary.items)
    return {...summary,span,groups,rows,session:tracker.state()}
  }
  async function clear() {
    await store.clear()
    tracker.reset()
  }
  kit.battle={read,clear,loot:!!loot}
}
