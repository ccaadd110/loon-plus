import {el,btn,skin,note,confirmClear} from './plus-ui.mjs'

const names={assets:'资源',runs:'战绩',drops:'掉落',map:'地图'}
function disabled(container,text) {
  container.append(el('div',text+'已关闭','hero'),note('到 Loon → GBF Plus 打开「'+text+'」，再完整刷新游戏页。'))
}

async function assets(ctx,container) {
  const {kit}=ctx
  if (!kit.usage) return disabled(container,'资源缓存增强')
  const rows=kit.assetRows()
  container.append(el('b',rows[0]))
  for (const text of rows.slice(1)) container.append(el('div',text))
  if (kit.sceneDetails) {
    container.append(el('h3','本页预热 · 用到 / 提前读入'))
    for (const row of kit.sceneDetails()) container.append(el('div',row))
    container.append(note('按预热来源统计。同一份预热图首次成功复用记一次，重复显示不累加。预热仍需后台读库，不代表省下联网流量。'))
    container.append(note('每个场景在本机记住最多 '+kit.sceneLimit+' 个常用图片索引，随「清空 B3」一起清除。'))
    if (kit.sceneLimit===128) container.append(note('每 3 次有效访问按场景调整。遗漏只计因上限跳过、随后实际从图库读取并显示的图片。离开场景时结算，后台让路中断不参与调整。'))
  }
  container.append(el('h3','本地文件'))
  try {
    for (const text of await kit.usage()) container.append(el('div',text))
  } catch {container.append(note('没有读到资源库，原始请求仍可继续。'))}
  container.append(note(kit.advanced?'下一场景与大动画优先读本机。Wi-Fi 智能预取只处理已加载清单中的公开图片。提前量是就绪到用图的间隔，不代表节省时长。':'只复用已访问过的语音、音效和带版本的译文。预热只读本地图片。'),
    confirmClear('清除语音、音效和译文缓存',kit.clearAssets,()=>ctx.change({})),
    note('保留 B3 图库、去重数据、汉化设置和战绩。'))
}

function layout(api,pages,change) {
  const panel=el('section',null,'plus'), header=el('header')
  const row=el('div',null,'row'), tabs=el('div',null,'tabs')
  const buttons={}
  function back() { panel.hidden=true;api.details.hidden=false }
  function show() {
    api.details.hidden=true
    panel.hidden=false
    change({})
  }
  row.append(el('b','GBF Plus'),btn('刷新',()=>change({})),btn('返回',back))
  for (const page of pages) {
    buttons[page]=btn(names[page],()=>change({page}))
    tabs.append(buttons[page])
  }
  header.append(row,tabs)
  const main=el('div',null,'body')
  panel.append(header,main)
  panel.hidden=true
  const entry=pages.map(key=>names[key]).join(' · ')+'  ›'
  api.nav.after(btn(entry,show,'plus-entry'))
  api.shadow.append(skin(),panel)
  panel.addEventListener('click',e=>e.stopPropagation())
  return {panel,buttons,main}
}

function disabledReason(page,kit) {
  if (page==='map' && !kit.map) return '肉鸽地图辅助'
  if ((page==='runs'||page==='drops') && !kit.battle) return '战斗与掉落统计'
}

function mount(kit,display,api) {
  const state={page:'assets',unit:'day',offset:0,filter:'',avoid:true}
  const ui=layout(api,Object.keys(display),change)
  const ctx={kit,state,change}
  let serial=0, timer
  function change(patch) {
    Object.assign(state,patch)
    ui.panel.scrollTop=0
    render()
  }
  async function render() {
    if (ui.panel.hidden) return
    const {page}=state, request=++serial
    for (const [id,b] of Object.entries(ui.buttons)) b.className=id===page?'active':''
    const result=el('div')
    if (ui.main.dataset.page!==page) {
      ui.main.dataset.page=page
      ui.main.replaceChildren(note('读取中…'))
    }
    try {
      const name=disabledReason(page,kit)
      if (name) disabled(result,name)
      else await display[page](ctx,result)
    } catch {result.replaceChildren(note('暂时无法读取，请稍后刷新。游戏可继续使用。'))}
    if (request===serial && !ui.panel.hidden) ui.main.replaceChildren(result)
  }
  kit.notify=area=>{
    const target=state.page==='drops'?'runs':state.page
    if (ui.panel.hidden || target!==area) return
    clearTimeout(timer)
    timer=setTimeout(render,180)
  }
  return ui.panel
}

export function view(kit,overrides,dock) {
  kit.attach=api=>{
    const panel=mount(kit,{assets,...overrides},api)
    if (dock) kit.badge=dock(api,panel)
    else api.tab.addEventListener('click',()=>{panel.hidden=true},true)
  }
}
