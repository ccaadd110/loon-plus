import {analysis} from './plus-launch.mjs'
// 只保留当前进场窗口内的数字，四类区间可以交叠。按钮采样精度约 120 ms。
const cap=2048
const ms=n=>Math.round(Math.max(0,Math.min(n,30000)))
function union(rows) {
  let end=0,total=0
  for(const row of [...rows].sort((a,b)=>a.from-b.from)) {
    total+=Math.max(0,row.to-Math.max(end,row.from))
    end=Math.max(end,row.to)
  }
  return total
}
function worst(rows) {
  let max=0,first=0,body=0
  for(const item of rows) {
    if(item.to-item.from<=max)continue
    max=item.to-item.from
    first=item.first
    body=item.body
  }
  return [ms(max),ms(first),ms(body)]
}
function group(items) {
  return [items.length,ms(union(items))]
}
export function summarize(rows,total,round) {
  const groups=[0,1,2,3].map(kind=>rows.filter(e=>e.kind===kind))
  const [api,local,net,decode]=groups
  const pictures=rows.filter(e=>e.kind!==0)
  const covered=union(rows),overlap=union(api)+union(pictures)-covered
  const last=rows.reduce((end,r)=>Math.max(r.to,end),0)
  return [ms(total),...group(api),...worst(api),...group(local),...group(net),...worst(net),
    ...group(decode),ms(overlap),ms(total-covered),ms(total-last),
    round?.prepared||0,round?.used||0,(round?.byCount||0)+(round?.bySize||0),Number(rows.length===cap)]
}

function detail(n) {
  if(![94,108,116].includes(n.length))return []
  const show=i=>n[i]===30000?'—':n[i]
  const origin=['','整页','近期触摸','路由'][n[25]]
  return [...analysis(n),origin+'起算至按钮 '+show(26)+' ms · 路由 / 探测 '+show(27)+' / '+show(28),
    '文档首字节 / 收完 / 监测安装 '+[74,75,76].map(show).join(' / ')+' ms',
    '文档收完至首接口 '+show(77)+' ms',
    '首接口 · 调用 / 资源开始 / 发送 '+[29,30,31].map(show).join(' / ')+' ms',
    '首字节 / 读完 '+show(32)+' / '+show(33)+' ms · 未返回 '+n[34],
    '文档可交互 / DOM 就绪 '+show(85)+' / '+show(86)+' ms',
    '汉化资源结束 / 加载事件 '+show(78)+' / '+show(79)+' ms',
    '汉化初始化窗口 '+show(80)+' ms · 长帧归因 '+show(81)+' ms',
    '初始化窗口含等待和其他脚本，不能当成执行耗时',
    '汉化回调 '+n[82]+' 次 · 最慢同步 / 交回 '+show(83)+' / '+show(84)+' ms',
    '首次调用前定时器最迟 '+show(87)+' ms · ≥50 ms '+show(88)+' 次',
    '最大延迟区间 '+show(89)+' 至 '+show(90)+' ms',
    '维护推迟 '+n[91]+' 次 · 战斗预热让帧 '+n[92]+' 次',
    '战斗开始接口 调用 / 读完 '+show(70)+' / '+show(71)+' ms',
    '首接口前 JS / 动画 / 长任务 '+[41,42,46].map(show).join(' / ')+' ms',
    '含文档并集 '+show(43)+' ms · 未归因 '+show(44)+' ms',
    '调用前最长帧间隔 '+show(45)+' ms · 发送前准备 '+show(72)+' ms',
    '进场 JS / 动画覆盖 '+show(36)+' / '+show(39)+' ms',
    '场景元素 / 画布出现 '+show(47)+' / '+show(48)+' ms',
    '最后响应至按钮 '+show(49)+' ms · 丢弃 '+show(50),
    '按钮后观察 '+show(51)+' ms · 累计用到 '+n[53]+' / '+n[52],
    '接口次数 · 平均 / 最慢 (ms)',
    ...['攻击','技能','结算','救援'].map((name,i)=>{
      const k=55+3*i
      return name+' '+n[k]+' · '+show(k+1)+' / '+show(k+2)
    }),
    '— 表示未测，资源重叠不能证明阻塞']
}

export function entryRows(n,status) {
  if (!n) return ['进场分段 · 等待有效战斗','本机诊断 · '+status]
  return [...detail(n),'探测至攻击按钮 · '+n[0]+' ms'+(n[21]?' · 样本已截断':''),
    '接口 '+n[1]+' 次 · 覆盖 '+n[2]+' ms',
    '最慢接口 '+n[3]+' · 首字节 / 接收 '+n[4]+' / '+n[5]+' ms',
    '本地读取 '+n[6]+' 次 · 覆盖 '+n[7]+' ms',
    '取图 '+n[8]+' 次 · 覆盖 '+n[9]+' ms',
    '最慢取图 '+n[10]+' · 等头 / 读完 '+n[11]+' / '+n[12]+' ms',
    'IMG 解码等待 '+n[13]+' 次 · 覆盖 '+n[14]+' ms',
    '接口与图片重叠 '+n[15]+' ms',
    '未覆盖 '+n[16]+' ms · 其中末段 '+n[17]+' ms',
    '只计窗口内完成的样本，分段可重叠，0 可能缺测',
    '本机诊断 · '+status]
}

function interval(start,kind,times) {
  const {from,to,head,sent}=times
  if (!(from>=start && to>=from)) return
  const known=sent>=from && head>=sent && head<=to && head>0
  return {kind,from:from-start,to:to-start,first:known?head-sent:0,body:known?to-head:0}
}
export function probe(send,refresh,trace) {
  let current,latest,status=send?'待命':'已关闭'
  function log(kind,data) {
    if (!current || current.rows.length>=cap) return
    const row=interval(current.start,kind,data)
    if (row) current.rows.push(row)
  }
  function api(e) {
    if (current) log(0,{from:e.startTime,sent:e.requestStart,head:e.responseStart,to:e.responseEnd})
  }
  function image(kind,from,head) {
    if (current) log(kind,{from,sent:from,head,to:performance.now()})
  }
  function received(row,ok) {
    if (latest!==row) return
    status=ok?'已存入 Loon':'未确认保存'
    refresh()
  }
  function end(total,round) {
    const session=current
    current=null
    if (total===null || !session) return
    const row=summarize(session.rows,total,round)
    if(trace)return trace.finish({base:row,round,write})
    write(row)
  }
  function write(row) {
    latest=row
    refresh()
    if (!send) return
    status='等待 Loon'
    Promise.resolve().then(()=>send(row)).then(ok=>received(row,ok),()=>received(row,false))
  }
  function reset() {trace?.reset();trace?.clear?.();current=latest=null;status=send?'待命':'已关闭'}
  return {api,image,suspend:()=>trace?.reset(),begin(start){trace?.begin(start);current={start,rows:[]}},end,reset,rows:()=>[...(trace?.quick?.rows()||[]),...entryRows(latest,status)]}
}
