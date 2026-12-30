import {clock,duration,rates,stamp} from './plus-report.mjs'
import {el,btn,picker,line,note,confirmClear} from './plus-ui.mjs'

function periodBar(ctx,info) {
  const {state,change}=ctx
  const wrap=el('div'), tabs=el('div',null,'tabs')
  const options={day:'按日',month:'按月',all:'累计'}
  for(const [unit,title] of Object.entries(options)) {
    tabs.append(btn(title,()=>change({unit,offset:0,filter:''}),unit===state.unit?'active':''))
  }
  const time=el('div',null,'row')
  const on=n=>()=>change({offset:state.offset+n,filter:''})
  const before=btn('上一期',on(-1)), next=btn('下一期',on(1))
  before.disabled=!info.span.back
  next.disabled=state.offset>=0
  before.hidden=next.hidden=state.unit==='all'
  time.append(before,el('strong',info.span.title),next)
  wrap.append(time,tabs)
  return wrap
}

function questPicker(ctx,groups) {
  const options=[{text:'全部副本',value:''}]
  for (const g of groups) {
    options.push({text:g.title+'  ·  '+g.count+' 场',value:g.key,selected:ctx.state.filter===g.key})
  }
  return picker('选择副本',options,value=>ctx.change({filter:value}))
}

function performance(total) {
  const segment=el('div'),{mean,hourly}=rates(total)
  const hero=el('div',null,'hero')
  hero.append(el('b',total.count+' 场'),' 已记录  ·  可计时 '+total.timed+' 场')
  segment.append(hero,line('平均观测耗时',mean),line('折算每小时',hourly==='—'?'—':hourly+' 场'),
    line('累计观测耗时',total.timed?duration(total.ms):'—'),
    note('从首次看到战斗到收到结算，包括切后台的时间。缺开战、少于 1 秒或超过 2 小时不计时。效率不含场间等待。'))
  return segment
}

function details(title) {
  const block=el('details')
  block.append(el('summary',title))
  return block
}

function showRuns(container,info) {
  container.append(performance(info.total))
  const list=details('最近结算 · 最多 30 场')
  for (const row of info.last) {
    list.append(line(stamp(row.at).slice(5)+' '+clock(row.at)+' '+row.title,duration(row.ms)))
  }
  if (info.last.length) container.append(list)
  if (info.dates.size<2) return
  const history=details('每日次数与平均耗时')
  for (const row of info.dates.values()) history.append(line(row.title,row.count+' 场 · '+rates(row).mean))
  container.append(history)
}

function itemText(item,total) {
  if (!item.count && !total.complete) return '—'
  const chance=total.complete?(100*item.hits/total.complete).toFixed(3)+'%':'—'
  return item.count+' 件 · '+chance
}
function itemTitle(row) {return row.name || '物品 '+row.key}

function renderItems(container,info) {
  const {rows,total}=info
  let limit=0
  const list=el('div')
  const more=btn('更多物品',page)
  function page() {
    const end=Math.min(rows.length,limit+30)
    while (limit<end) {
      const item=rows[limit++]
      list.append(line(itemTitle(item),itemText(item,total)))
    }
    more.hidden=limit>=rows.length
  }
  page()
  container.append(list,more)
}

function showDrops(container,info) {
  const {total,rare}=info
  container.append(line('完整掉落样本',total.complete+' / '+total.count+' 场'),
    note('件数含可识别的部分记录。出现率按完整样本中有该物品的场次计算，同场多件只算一次。'))
  if (rare.length) {
    const timeline=details('稀有掉落明细 · 最近 100 场')
    for (const hit of rare) {
      const title=stamp(hit.at).slice(5)+' '+clock(hit.at)+' '+hit.title
      timeline.append(line(title,hit.rare.map(r=>r.name+' ×'+r.count).join('、')))
    }
    container.append(timeline)
  }
  if (!total.complete) container.append(note('当前没有完整样本，无法计算出现率。'))
  const sum=info.rows.reduce((n,v)=>n+v.count,0)
  if (sum) container.append(line('已识别物品合计',sum+' 件'))
  renderItems(container,info)
}

function exportButton(info) {
  const bar=el('div'),manual=el('textarea')
  const {total,rows,span}=info
  const {mean,hourly}=rates(total)
  const lines=['GBF Plus  '+span.title+'  '+info.selected,'结算 '+total.count+' 场 · 计时 '+total.timed+' 场',
    '平均耗时 '+mean+' · 每小时折算 '+hourly,'完整样本 '+total.complete+' 场']
  function summaryText() {
    const loot=rows?.map(item=>itemTitle(item)+'  '+itemText(item,total)) || []
    return lines.concat(loot).join(String.fromCharCode(10))
  }
  const copy=btn('复制本期汇总',async()=>{
    const report=summaryText()
    try {await navigator.clipboard.writeText(report);copy.textContent='已复制'}
    catch {manual.hidden=false;manual.value=report;manual.focus();manual.select()}
  })
  manual.hidden=true
  manual.readOnly=true
  manual.setAttribute('aria-label','长按复制本期汇总')
  bar.append(copy,manual)
  return bar
}

export async function records(ctx,container) {
  const data=await ctx.kit.battle.read(ctx.state)
  const {session,groups}=data
  data.selected=groups.find(g=>g.key===ctx.state.filter)?.title || '全部副本'
  container.append(periodBar(ctx,data),questPicker(ctx,groups))
  if (!data.total.count) container.append(note('本期尚无有效结算。开启后从正常战斗开始记录，不补算过去的战斗。'))
  else {
    if (ctx.state.page==='drops') showDrops(container,data)
    else showRuns(container,data)
    container.append(exportButton(data))
  }
  container.append(note('本页新增 '+session.saved+' · 重复 '+session.duplicate+
    ' · 跳过 '+session.skipped+' · 异常 '+session.errors),
    note('按设备日期统计。此游戏域名下共用记录，不区分账号。最近 180 天，最多 2 万场。'),
    confirmClear('清空战绩和掉落',ctx.kit.battle.clear,()=>ctx.change({filter:'',offset:0})))
}
