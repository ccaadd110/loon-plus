import {missing,ms} from './plus-phases.mjs'

const hosts=new Map([
  ['gbf.game.mbga.jp','prd-game-a-gbf.akamaized.net'],
  ['game.granbluefantasy.jp','prd-game-a-granbluefantasy.akamaized.net']
])
const version=/^https:[/][/]([a-z0-9.-]+)[/](assets(?:_en)?[/][0-9]{8,14}[/])(?:css[/]common[/]index[.]css|js[/]vendor[/]core-js-bundle@[0-9.]+[/]minified[.]js)$/
export function targets(value,host) {
  const hit=version.exec(value)
  if(!hit||hit[1]!==hosts.get(host))return []
  const root='https://'+hit[1]+'/'+hit[2]+'js/'
  return [root+'vendor/require.js',root+'require-config.js',root+'main.js']
}

function hint(url) {
  if(document.querySelector('script[src="'+url+'"],link[href="'+url+'"]'))return 0
  const tag=document.createElement('link')
  const module=url.endsWith('/main.js')
  if(module&&!tag.relList?.supports?.('modulepreload'))return 0
  tag.rel=module?'modulepreload':'preload'
  tag.as='script'
  tag.href=url
  document.head.appendChild(tag)
  return 1
}

// 只在解析 head 时观察版本锚点，绝不自行执行脚本。
export function preload(kit) {
  if(!document.head||navigator.connection?.saveData||!hosts.has(location.hostname))return
  const scan=()=>{
    const urls=Array.from(document.head.querySelectorAll('link[rel="stylesheet"][href],script[src]'),
      tag=>targets(tag.href||tag.src,location.hostname)).find(list=>list.length)
    if(!urls)return
    stop()
    kit.hints=urls.reduce((n,url)=>n+hint(url),0)
  }
  const observer=new MutationObserver(scan)
  function stop() {
    observer.disconnect()
    document.removeEventListener('DOMContentLoaded',stop)
  }
  observer.observe(document.head,{childList:true})
  document.addEventListener('DOMContentLoaded',stop,{once:true})
  scan()
}

export function paused(s,now) {
  if(!s||s.candidate||s.closed||s.write||s.calls.length||now-s.route>=1200)return false
  s.holds=(s.holds||0)+1
  return true
}

const labels=['RequireJS','模块配置','主脚本','游戏 CSS','汉化脚本','其他游戏脚本','第三方脚本','外部 CSS']
const files=['require.js','require-config.js','main.js']
function group(url) {
  if(url.hostname==='blhx.danmu9.com'&&url.pathname.startsWith('/blhxfy/')&&url.pathname.endsWith('.js'))return 4
  const css=url.pathname.endsWith('.css')
  const inside=hosts.has(url.hostname)||Array.from(hosts.values()).includes(url.hostname)
  if(!inside)return css?7:6
  if(css)return 3
  const id=files.indexOf(url.pathname.split('/').pop())
  return id<0?5:id
}
export function measure(s,e) {
  if(!s?.launch||s.write||s.launch.length>=256)return
  if(!['script','link','css'].includes(e.initiatorType))return
  const url=new URL(e.name)
  if(url.protocol!=='https:')return
  if(e.initiatorType!=='script'&&!/[.](?:css|m?js)$/i.test(url.pathname))return
  const from=e.startTime,to=e.responseEnd
  if(!Number.isFinite(from)||!Number.isFinite(to)||to<from||to<s.begin)return
  const id=group(url)
  if(id<=3)usage(s,e,{url,id})
  s.launch.push({id,from:from-s.begin,to:to-s.begin})
}

// 仅使用白名单下的版本化公开文件路径作本页去重，跨域全零不推断命中。
function usage(s,e,{url,id}) {
  if(!Array.from(hosts.values()).includes(url.hostname)||url.search||url.hash)return
  if(!/^[/]assets(?:_en)?[/][0-9]{8,14}[/](?:js[/](?:vendor[/]require|require-config|main)[.]js|css[/]common[/]index[.]css)$/.test(url.pathname))return
  const counts=s.counts??=Array(8).fill(0),base=id===3?4:0
  if(e.transferSize>0){
    counts[base+1]++
    const seen=s.seen??=new Set(),key=url.hostname+url.pathname
    if(seen.has(key))counts[base+3]++
    seen.add(key)
  }else if(e.deliveryType==='cache'||e.transferSize===0&&e.decodedBodySize>0)counts[base]++
  else counts[base+2]++
}

const valid=v=>Number.isFinite(v)&&v<missing
const diff=(a,b)=>valid(a)&&valid(b)&&a>=b?a-b:missing
function maxima(entries,begin,end) {
  const times=labels.map(()=>missing)
  if(!valid(end))return times
  for(const e of entries) {
    const span=Math.min(end,e.to)-Math.max(begin,e.from)
    if(span<0||e.from>=end||e.to<begin)continue
    const last=times[e.id]
    times[e.id]=ms(valid(last)?Math.max(last,span):span)
  }
  return times
}
const steps=['页面解析及同步依赖','延迟脚本及 DOM 就绪','就绪后游戏调度','浏览器发送前','首接口等首字节','首接口接收','末次响应到按钮','本地读图','新图获取','图片解码']
function largest(numbers) {
  const values=numbers.map(v=>valid(v)?v:0)
  const max=Math.max(...values)
  return max>0?values.indexOf(max)+1:0
}

// 94..107，保留旧位置。图像覆盖和阶段耗时可能重叠，只提供排查顺序。
export function segment(s,row) {
  const [doc,interactive,dom,call]=[row[75],row[85],row[86],row[29]]
  const full=row[25]===1
  const parts=full?[diff(interactive,doc),diff(dom,interactive),diff(call,dom)]:[missing,missing,missing]
  const spans=maxima(s.launch||[],full&&valid(doc)?doc:0,call)
  const suspect=largest([...parts,row[72],diff(row[32],row[31]),diff(row[33],row[32]),row[49],row[7],row[9],row[14]])
  return [...parts,...spans,suspect,ms(s.holds||0),full?s.hints?.()||0:0,...(s.counts||Array(8).fill(0))]
}

export function analysis(row) {
  if(![108,116].includes(row.length))return []
  const worst=steps[row[105]-1]
  const spans=row.slice(97,105)
  const show=v=>valid(v)?v:'—'
  const lines=['优先排查 · '+(worst||'样本不足'),
    '解析 / 延迟脚本 / 就绪后 (ms) '+row.slice(94,97).map(show).join(' / '),
    '游戏脚本预加载提示 '+row[107]+' · 图片让路 '+row[106]+' 次',
    '首调用前最长资源重叠 (ms)']
  for(let i=0;i<labels.length;i+=2)lines.push(labels[i]+' '+show(spans[i])+' · '+labels[i+1]+' '+show(spans[i+1]))
  if(row.length===116)lines.push('启动资源 · 本地 / 传输 / 未知 / 重复传输',
    'JS '+row.slice(108,112).join(' / '),'CSS '+row.slice(112,116).join(' / '))
  lines.push('重叠不代表阻塞，缺测显示 —')
  return lines
}
