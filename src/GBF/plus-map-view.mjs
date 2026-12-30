import {el,btn,picker,note} from './plus-ui.mjs'
import {routeTo,meaning} from './plus-map.mjs'

function svg(tag,attrs) {
  const item=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for (const [name,value] of Object.entries(attrs)) item.setAttribute(name,String(value))
  return item
}

function layout(map) {
  const all=[...map.nodes.values()], xs=all.map(n=>n.x), ys=all.map(n=>n.y)
  const center=v=>(Math.min(...v)+Math.max(...v))/2
  const span=v=>Math.max(1,Math.max(...v)-Math.min(...v))
  const scale=Math.min(302/span(xs),212/span(ys))
  const x=center(xs),y=center(ys)
  const pos=new Map()
  for (const n of all) pos.set(n.id,{x:160+(n.x-x)*scale,y:115+(n.y-y)*scale})
  return pos
}

function edges(nodes,pos,route) {
  const seen=new Set(),path=[]
  for (const n of nodes.values()) {
    for (const id of n.links) {
      if (seen.has(id+'-'+n.id)) continue
      seen.add(n.id+'-'+id)
      const a=pos.get(n.id),b=pos.get(id)
      path.push('M'+a.x+' '+a.y+'L'+b.x+' '+b.y)
    }
  }
  const points=route.map(id=>pos.get(id).x+','+pos.get(id).y).join(' ')
  return [svg('path',{d:path.join(' '),stroke:'#35526b',fill:'none'}),
    svg('polyline',{points,stroke:'#71e8ca',fill:'none','stroke-width':3})]
}

function color(node,map,target) {
  if (node.id===map.current) return '#72f4d0'
  if (node.id===target) return '#ffcb5d'
  if (node.danger) return '#ef8984'
  if (node.visited) return '#70818d'
  if (node.type===1 || node.type===6) return '#e5ab66'
  return '#a7c6e1'
}

function chart(map,selection,select) {
  const {target,route}=selection
  const graph=svg('svg',{viewBox:'0 0 320 230','aria-label':'地下城节点示意图，选择目的地查看路线'})
  const pos=layout(map)
  graph.append(...edges(map.nodes,pos,route))
  for (const n of map.nodes.values()) {
    const {x,y}=pos.get(n.id)
    const focus=map.current===n.id || target===n.id
    const group=svg('g',{'aria-label':nodeText(n)})
    const fill=color(n,map,target)
    const title=svg('title',{})
    title.textContent=nodeText(n)
    group.append(title,svg('circle',{cx:x,cy:y,r:7,fill:'transparent'}),
      svg('circle',{cx:x,cy:y,r:focus?6:3.6,fill,stroke:focus?'white':'#0b2234'}))
    group.onclick=()=>select(n.id)
    graph.append(group)
  }
  for (const id of new Set([map.current,route[1],target])) {
    if (id!=null) mark(graph,pos.get(id),id)
  }
  return graph
}

function mark(graph,point,id) {
  const {x,y}=point
  const attrs={x:Math.max(26,Math.min(294,x)),y:y>26?y-10:y+21,'text-anchor':'middle',
    'font-size':14,'font-weight':600,'pointer-events':'none',fill:'#ddf7ff',
    stroke:'#0b2234','stroke-width':3,'paint-order':'stroke'}
  const text=svg('text',attrs)
  text.textContent='#'+id
  graph.append(text)
}

function nodeText(node) {
  const hazard=node.danger?' · 瘴气':''
  return '#'+node.id+' '+meaning(node.type)+hazard+(node.visited?' · 已到达':'')
}

function itinerary(route,map,target) {
  const box=el('div',null,'hero')
  if (!route.length) box.textContent='已知连线中没有符合条件的路线。'
  else if (route.length===1) box.textContent='你已在目标节点。'
  else {
    const danger=route.slice(1).some(id=>map.nodes.get(id).danger)
    const text='到 #'+target+' 最少 '+(route.length-1)+' 步'
    box.append(el('b','下一步 #'+route[1]),el('div',text+(danger?' · 经过瘴气':'')),el('div',route.join(' → ')))
  }
  return box
}

export function mapView(ctx,container) {
  const {current:map,message}=ctx.kit.map()
  if (!map) return container.append(note(message))
  const {avoid}=ctx.state
  const same=ctx.state.mapId===map.id
  const target=same && map.nodes.has(ctx.state.target)?ctx.state.target:map.current
  const select=id=>ctx.change({mapId:map.id,target:id})
  const route=routeTo(map,target,avoid)
  const list=[...map.nodes.values()].sort((a,b)=>a.id-b.id)
  const options=list.map(n=>({text:nodeText(n),value:n.id,selected:n.id===target}))
  const turn=map.turn==null?'':'  ·  回合 '+map.turn
  container.append(el('b','当前 #'+map.current+'  ·  节点 '+map.nodes.size+turn),
    chart(map,{route,target},select),note('绿色为当前位置，金色大点为目标，红色为瘴气。点图或下拉选择目标。'),
    picker('地图目标',options,v=>select(Number(v))),
    btn(avoid?'✓ 绕开已知瘴气':'允许经过瘴气',()=>ctx.change({avoid:!avoid}),avoid?'active':''),
    itinerary(route,map,target))
  if (map.partial) container.append(note('仅更新了当前位置，连线和瘴气沿用上次完整地图。'))
  container.append(note('只读示意图。按已知连线计算，不推算传送、缩圈或事件消耗。以游戏当前状态为准。'))
}
