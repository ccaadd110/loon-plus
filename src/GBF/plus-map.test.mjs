import test from 'node:test'
import assert from 'node:assert/strict'
import {mapRoute,routeTo,meaning,mapReader} from './plus-map.mjs'

const node=(id,links,kind=0)=>({node_id:id,node_type:kind,position_x:id*10,position_y:id*12,adjacent_node_ids:links})
const nodes=[node(0,[1,2]),{...node(1,[4]),is_shrinking:true},node(2,[0,3]),node(3,[4],6),node(4,[],1),node(5,[])]
const dungeon={map_id:1,current_node_id:0,node_list:nodes,total_turn:2}
const packed={option:{dungeon}}

test('精确区分进入、移动、离开、非目标请求',()=>{
  assert.equal('full',mapRoute('/arcarum3/dungeon/content/index/0'))
  assert.equal('update',mapRoute('/rest/arcarum3/dungeon/move_node'))
  assert.equal('reset',mapRoute('/rest/arcarum3/dungeon/retire_dungeon'))
  assert.equal(undefined,mapRoute('/rest/arcarum3/dungeon/party_status'))
  assert.equal(undefined,mapRoute('/arcarum3/dungeon/content/index/0/hint'))
  assert.equal('宝箱',meaning(6))
})

test('按有向边最少步数，绕开瘴气，处理零号起点、回路和不可达',()=>{
  const map=mapReader(()=>{})
  map.apply('full',1,packed)
  const m=map.get().current
  assert.deepEqual([0,2,3,4],routeTo(m,4))
  assert.deepEqual([0,1,4],routeTo(m,4,false))
  assert.deepEqual([0],routeTo(m,0))
  assert.deepEqual([],routeTo(m,5))
  assert.deepEqual([],routeTo(m,1))
  assert.deepEqual([],routeTo({...m,current:4},0))
})

test('只复用同图有明确当前位置的更新，忽略迟到的快照，撤退清空',()=>{
  const map=mapReader(()=>{})
  map.apply('full',1,packed)
  map.apply('update',4,{map_id:1,current_node_id:'2',total_turn:4})
  map.apply('full',2,packed)
  assert.equal(2,map.get().current.current)
  assert.equal(true,map.get().current.nodes.get(2).visited)
  map.apply('update',5,{map_id:2,current_node_id:2})
  assert.equal(undefined,map.get().current)
  map.apply('full',6,{data:packed})
  assert.equal(0,map.get().current.current)
  map.apply('reset',7,{})
  assert.equal(undefined,map.get().current)
})

test('拒绝悬空连边、重复节点、无位置、过大响应和不明确的事件',()=>{
  const bad=[[node(0,[1])],[node(0,[]),node(0,[])],[{node_id:0}],Array(385).fill(nodes[0])]
  for(const list of bad) {
    const map=mapReader(()=>{})
    map.apply('full',1,{...dungeon,node_list:list})
    assert.equal(undefined,map.get().current)
  }
  const map=mapReader(()=>{})
  map.apply('full',1,packed)
  map.apply('update',2,{success:true})
  assert.equal(undefined,map.get().current)
})
