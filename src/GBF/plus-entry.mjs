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

export function entryRows(n,status) {
  if (!n) return ['进场分段 · 等待有效战斗','本机诊断 · '+status]
  return ['进场至攻击按钮 · '+n[0]+' ms'+(n[21]?' · 样本已截断':''),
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
export function probe(send,refresh) {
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
    latest=row
    if (!send) return
    status='等待 Loon'
    Promise.resolve().then(()=>send(row)).then(ok=>received(row,ok),()=>received(row,false))
  }
  function reset() {current=latest=null;status=send?'待命':'已关闭'}
  return {api,image,begin(start){current={start,rows:[]}},end,reset,rows:()=>entryRows(latest,status)}
}
