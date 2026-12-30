import {el,btn} from './plus-ui.mjs'

const key='gbf-plus-dock-v1', home={side:'right',ratio:0.29}
const width=44, height=24, gap=5, threshold=6
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value))
const px=n=>Math.round(n)+'px'

export function badgeText(label) {
  const match=/([0-9]+)ms$/.exec(label)
  if (!match) return 'GBF'
  const ms=Number(match[1])
  if (ms<1000) return ms+'ms'
  if (ms>99000) return '99s+'
  return (ms/1000).toFixed(ms<9950?1:0)+'s'
}

export function loadPoint(store) {
  try {
    const {side,ratio}=JSON.parse((store??window.localStorage).getItem(key))
    if (side!=='left' && side!=='right') return home
    if (Number.isFinite(ratio) && ratio>=0 && ratio<=1) return {side,ratio}
  } catch {}
  return home
}

export function savePoint({side,ratio},store) {
  try {
    const storage=store??window.localStorage
    storage.setItem(key,JSON.stringify({side,ratio}))
  } catch {}
}

// 坐标相对于布局视口。保留 iOS 安全区，工具栏伸缩后仍能点到整个按钮。
export function boxFor(view,insets) {
  const x=view.offsetLeft||0, y=view.offsetTop||0
  const left=x+(parseFloat(insets.paddingLeft)||0)
  const top=y+(parseFloat(insets.paddingTop)||0)+gap
  const right=x+view.width-(parseFloat(insets.paddingRight)||0)-width
  const bottom=y+view.height-(parseFloat(insets.paddingBottom)||0)-height-gap
  return {left,top,right:Math.max(right,left),bottom:Math.max(bottom,top)}
}

export function pointAt(box,x,y) {
  const side=x<(box.left+box.right)/2?'left':'right'
  const ratio=clamp((y-box.top)/Math.max(1,box.bottom-box.top),0,1)
  return {side,ratio:Math.round(ratio*10000)/10000}
}

export function locate(box,point) {
  const x=box[point.side]
  const y=box.top+point.ratio*(box.bottom-box.top)
  const up=y-box.top, down=box.bottom-y
  return {x,y,above:up>down,room:Math.max(0,Math.floor(Math.max(up,down)-gap))}
}

function measure(host) {
  const v=window.visualViewport||{width:window.innerWidth,height:window.innerHeight}
  return boxFor(v,getComputedStyle(host))
}

function placePanel(section,box,pos) {
  const right=pos.x===box.right
  Object.assign(section.style,{
    left:right?'auto':px(box.left+gap),
    right:right?'calc(100% - '+px(box.right+width-gap)+')':'auto',
    top:pos.above?'auto':px(pos.y+height+gap),
    bottom:pos.above?'calc(100% - '+px(pos.y-gap)+')':'auto',
    maxWidth:px(box.right+width-box.left-2*gap),
    maxHeight:'min(62vh,570px,'+px(pos.room)+')'
  })
}

function placeBadge(tab,x,y) {
  tab.style.left=px(x)
  tab.style.top=px(y)
}

function styleDock({shadow,tab}) {
  // 保持宿主样式固定，防止原浮标的自修复观察器把拖动当成页面破坏。
  Object.assign(shadow.host.style,{top:'0',right:'0',width:px(width),height:px(height),
    pointerEvents:'none',padding:'env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'})
  tab.className='dock'
  tab.title='轻点查看详情，拖动调整位置'
  shadow.append(el('style',[
    '.dock,section{position:fixed;pointer-events:auto;margin:0;box-sizing:border-box}',
    '.dock{width:'+px(width)+';height:'+px(height)+';padding:0;z-index:2;appearance:none;-webkit-appearance:none;',
    'background:rgba(10,38,59,.76);color:#f2fcff;border:1px solid #ffffff4d;border-right:0;border-radius:12px 0 0 12px;',
    'font:600 11px/1 system-ui;font-variant-numeric:tabular-nums;text-align:center;white-space:nowrap;',
    'touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;cursor:grab}',
    '.dock[data-alert="1"]{background:#714300;color:#ffefbe;border-color:#ffc361}',
    '.dock[data-alert="2"]{background:#922334;color:#fff;border-color:#ff9f9b}',
    '.dock.left{border-radius:0 12px 12px 0;border-left:0;border-right:1px solid #ffffff4d}',
    '.dock.moving{border-radius:12px;cursor:grabbing}.dock:active,.dock.open,.dock.moving{background:#144566;color:#a1ffe8}',
    '.dock-info{display:flex;align-items:center;justify-content:space-between;gap:3px;font-size:12px;color:#acf0e6;font-variant-numeric:tabular-nums}',
    '.dock-info button{margin:0;flex:none;font-size:12px;padding:4px 6px;background:transparent;color:#c9e5ff}',
    'section[hidden]{display:none}'
  ].join('')))
}

function controller(api,panel) {
  const {shadow,tab,details}=api
  let point=loadPoint(),box
  function render() {
    const pos=locate(box,point)
    placeBadge(tab,pos.x,pos.y)
    tab.classList.toggle('left',point.side==='left')
    tab.classList.remove('moving')
    placePanel(details,box,pos)
    placePanel(panel,box,pos)
  }
  function place(next) {
    point=next
    render()
    savePoint(point)
  }
  function refresh() {
    box=measure(shadow.host)
    render()
  }
  function preview(x,y) {
    tab.classList.add('moving')
    placeBadge(tab,clamp(x,box.left,box.right),clamp(y,box.top,box.bottom))
  }
  return {render,refresh,preview,place,origin:()=>locate(box,point),drop:(x,y)=>place(pointAt(box,x,y))}
}

function consume(e) {
  e.stopImmediatePropagation()
  e.preventDefault()
}

function insideBadge(tab,e) {
  const box=tab.getBoundingClientRect()
  return e.clientX>=box.left && e.clientX<=box.right && e.clientY>=box.top && e.clientY<=box.bottom
}

function toggler(tab,panel) {
  const openDetails=tab.onclick
  return ()=>{
    if (panel.hidden) openDetails()
    else panel.hidden=true
  }
}

function gestures(tab,control,panel) {
  const toggle=toggler(tab,panel)
  let drag,block=false
  function start(e) {
    if (!e.isPrimary || e.button!==0 || drag) return
    // 浏览器可能把按钮附近的触点修正为按钮点击。只接受可见区域内的起点。
    block=e.pointerType==='touch' && !insideBadge(tab,e)
    if (block) return
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,start:control.origin()}
    try {tab.setPointerCapture(e.pointerId)} catch {}
    e.stopPropagation()
  }
  function move(e) {
    if (!drag || drag.id!==e.pointerId) return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if (!block && Math.hypot(dx,dy)<threshold) return
    block=true
    control.preview(drag.start.x+dx,drag.start.y+dy)
    consume(e)
  }
  function end(e) {
    if (!drag || drag.id!==e.pointerId) return
    const first=drag
    if (e.type==='pointerup') move(e)
    drag=null
    e.stopPropagation()
    if (e.type!=='pointerup') {block=true;control.render();return}
    if (block) return control.drop(first.start.x+e.clientX-first.x,first.start.y+e.clientY-first.y)
    // 移动后的首个轻触可能只有 pointerup。立即响应并忽略后续合成点击。
    if (e.pointerType==='touch') {block=true;toggle()}
  }
  tab.addEventListener('pointerdown',start)
  tab.addEventListener('pointermove',move)
  for (const event of ['pointerup','pointercancel','lostpointercapture']) tab.addEventListener(event,end)
  tab.onclick=e=>{
    consume(e)
    if (!block || e.detail===0) toggle()
  }
  return ()=>{
    if (drag) block=true
    drag=null
    control.refresh()
  }
}

function foldState({tab,details},panel) {
  const observer=new MutationObserver(()=>{
    const open=!details.hidden||!panel.hidden
    tab.setAttribute('aria-expanded',String(open))
    tab.classList.toggle('open',open)
  })
  tab.setAttribute('aria-expanded','false')
  for (const section of [details,panel]) observer.observe(section,{attributeFilter:['hidden']})
}

export function dock(api,panel) {
  const {tab,nav}=api
  styleDock(api)
  const control=controller(api,panel)
  const info=el('header',null,'dock-info'),summary=el('span')
  info.append(summary,btn('重置位置',()=>control.place(home)))
  nav.before(info)
  foldState(api,panel)
  const refresh=gestures(tab,control,panel)
  for (const name of ['resize','pageshow','orientationchange']) window.addEventListener(name,refresh)
  for (const name of ['resize','scroll']) window.visualViewport?.addEventListener(name,refresh)
  // attach 调用时宿主尚未挂载，等 keepPanel 完成后再读取安全区。
  queueMicrotask(refresh)
  return label=>{
    if (summary.textContent===label) return
    summary.textContent=label
    const text=badgeText(label)
    const level=label.includes('很慢')?'2':label.includes('偏慢')?'1':'0'
    if (tab.textContent===text && tab.dataset.alert===level) return
    tab.dataset.alert=level
    tab.textContent=text
    tab.setAttribute('aria-label','GBF Plus 性能监控 '+label+'，轻点展开或收起，拖动调整位置')
  }
}
