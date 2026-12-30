import {observe} from './plus-observer.mjs'
import {numeric,object,success} from './plus-stage.mjs'

const full=/^[/]arcarum3[/]dungeon[/]content[/]index(?:[/][0-9]+)?[/]?$/
const event=/^[/]rest[/]arcarum3[/]dungeon[/](?:move_node|finish_node_event|proceed_node_event[a-z0-9_]*|incident_choose)[/]?$/
const reset=/^[/]rest[/]arcarum3[/](?:start_dungeon|dungeon[/]retire_dungeon)[/]?$/
const maxNodes=384, maxEdges=32
const types=['空地','首领','战斗','强敌','领主','事件','宝箱','回复','商店','传送门','特殊','超强敌']
export function meaning(type) {return types[type] || '未知'}

export function mapRoute(path) {
  if (full.test(path)) return 'full'
  if (reset.test(path)) return 'reset'
  if (event.test(path)) return 'update'
}

function integer(n) {
  if (typeof n==='string' && /^[0-9]{1,8}$/.test(n)) n=Number(n)
  if (Number.isSafeInteger(n) && n>=0 && n<100000000) return n
}

function nodeInfo(row) {
  const id=integer(row.node_id), x=integer(row.position_x), y=integer(row.position_y)
  if (id==null || x==null || y==null) return
  if (!Array.isArray(row.adjacent_node_ids) || row.adjacent_node_ids.length>maxEdges) return
  const links=[...new Set(row.adjacent_node_ids.map(integer))]
  if (links.includes(undefined)) return
  return {id,x,y,links,type:integer(row.node_type),
    visited:yes(row.is_visited),danger:yes(row.is_shrinking)}
}

function yes(v) {return v===true || v===1 || v==='1'}

function nodesFrom(list) {
  if (!Array.isArray(list) || !list.length || list.length>maxNodes) return
  const nodes=new Map()
  for (const row of list) {
    const info=object(row) && nodeInfo(row)
    if (!info || nodes.has(info.id)) return
    nodes.set(info.id,info)
  }
  for (const node of nodes.values()) if (node.links.some(id=>!nodes.has(id))) return
  return nodes
}

function readMap(data) {
  const id=numeric(data.map_id) || (integer(data.map_id)===0?'0':'')
  const current=integer(data.current_node_id)
  const nodes=nodesFrom(data.node_list)
  if (!id || !nodes?.has(current)) return
  return {id,current,nodes,turn:integer(data.total_turn)}
}

function applyDelta(prev,data) {
  if (!prev || data.node_list!=null || data.miasma_info || data.changed_nodes) return
  if (data.map_id!=null && String(data.map_id)!==prev.id) return
  const current=integer(data.current_node_id)
  if (!prev.nodes.has(current)) return
  const turn=integer(data.total_turn)
  if (turn!=null && turn<prev.turn) return
  const nodes=new Map(prev.nodes)
  nodes.set(current,{...nodes.get(current),visited:true})
  return {...prev,current,nodes,turn,partial:true}
}

// 坐标仅作示意。路径完全由已收到的有向邻接表决定，不推测隐藏节点和传送门。
function blocked(map,next,avoid) {
  return avoid && map.nodes.get(next).danger
}
export function routeTo(map,target,avoid=true) {
  if (!map.nodes.has(target)) return []
  const queue=[map.current], parent=new Map([[map.current,null]])
  for (const id of queue) {
    if (id===target) break
    for (const next of map.nodes.get(id).links) {
      if (parent.has(next) || blocked(map,next,avoid)) continue
      parent.set(next,id)
      queue.push(next)
    }
  }
  if (!parent.has(target)) return []
  const route=[]
  for (let id=target;id!=null;id=parent.get(id)) route.push(id)
  return route.reverse()
}

function findDungeon(body) {
  return body.option?.dungeon ?? body.data?.option?.dungeon ?? body.dungeon ?? body
}

export function mapReader(notify) {
  let current, latest=0, message='进入肉鸽地下城后，等待游戏载入地图。'
  function apply(action,serial,body) {
    if (serial<=latest || !success(body)) return
    latest=serial
    current=nextMap(current,findDungeon(body),action)
    if (action==='reset') message='本次地图已结束，等待新地图。'
    else if (!current) message='地图信息不完整，已暂停指路。请回游戏重新打开地图。'
    notify('map')
  }
  return {apply,get:()=>({current,message})}
}

function nextMap(previous,data,action) {
  if (action==='reset' || !success(data)) return
  if (data.node_list!=null) return readMap(data)
  if (action==='update') return applyDelta(previous,data)
}

export function guide(kit) {
  const reader=mapReader(section=>kit.notify?.(section))
  kit.map=reader.get
  observe(kit,(path,serial)=>{
    const action=mapRoute(path)
    if (action) return body=>reader.apply(action,serial,body)
  })
}
