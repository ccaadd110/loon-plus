import {execFileSync} from 'node:child_process'
import {Script} from 'node:vm'
import assert from 'node:assert/strict'
import {officialPlugin} from './trial-build.mjs'

export const releaseVersion='1.9.6'
const wifiRule="request if ${assetsPlus} == true && ${wifiPrefetch} == true && ${request.method} == \"GET\" && ${request.header['X-GBF-Plus']} == \"wifi-v1\" && ${url} ~= /^https:\\/\\/(?:gbf\\.game\\.mbga\\.jp|game\\.granbluefantasy\\.jp)(?::443)?\\/favicon\\.ico$/ then script(\"https://raw.githubusercontent.com/ccaadd110/loon-plus/main/Scripts/GBF-Plus-wifi.js?v="+releaseVersion+"\") with timeout=2, tag=\"GBF Plus Wi-Fi\""
const entryRule=wifiRule.replace('wifiPrefetch','localReport').replace('wifi-v1','entry-v5')
  .replace('GBF-Plus-wifi.js','GBF-Plus-entry.js').replace('GBF Plus Wi-Fi','GBF Plus Entry')
function staticRules() {
  const url='https://raw.githubusercontent.com/ccaadd110/loon-plus/main/Scripts/GBF-Plus-static.js?v='+releaseVersion
  const path=/^https:\/\/prd-game-a-(?:gbf|granbluefantasy)\.akamaized\.net(?::443)?\/assets(?:_en)?\/[0-9]{8,14}\/(?:js\/(?:vendor\/require|require-config|main)\.js|css\/common\/index\.css)$/
  const match=' if $'+'{assetsPlus} == true && $'+'{request.method} == "GET" && $'+'{url} ~= '+path
  const run=' then script("'+url+'") with timeout=3, tag="GBF Plus Static '
  return ['request'+match+run+'Read"','response'+match+' && $'+'{response.status} == 200'+run+'Write", requires_body=true'].join('\n')
}
const head='<head data-gbf-b3="120">'
const quote=String.fromCharCode(96)
const descriptions={
  3:'提供简体中文汉化、图片去重、语音音效与译文缓存、性能监控。',
  4:'提供汉化、资源缓存与性能监控，可选本机战斗记录。',
  5:'提供汉化、资源缓存与性能监控，可选本机战绩和掉落报表。',
  6:'提供汉化、资源缓存与性能监控。战斗与掉落统计、肉鸽地图辅助均可选，默认关闭。'
}

function replaceOnce(text,from,to) {
  assert.equal(text.split(from).length,2,'GBF Plus 构建锚点 '+from.slice(0,80))
  return text.replace(from,()=>to)
}

// 前台图片最多等待原先的 1 秒。后台样式表可以继续等打开成功，避免慢启动时漏读整批。
function waitForSheets(source) {
  const lookup='async function loadSheets() {\n  const id = epoch;\n  if (!db) await ready;'
  let code=replaceOnce(source,lookup,lookup.replace('await ready','await sheetReady'))
  code=replaceOnce(code,'let finishOpen;','let finishOpen,signalSheet;const sheetReady=new Promise(ok=>{signalSheet=ok});')
  code=replaceOnce(code,'db = req.result;','db = req.result;signalSheet();')
  code=replaceOnce(code,"state = '存储不可用'; finishOpen();","state = '存储不可用'; signalSheet();finishOpen();")
  return replaceOnce(code,"state = '功能受限'; finishOpen();","state = '功能受限'; signalSheet();finishOpen();")
}

// 旧版本测试使用原入口。新构建不改变旧图库格式和去重实现。
function sceneBridge(code,smart) {
  const warm='runtime?.markDb();'
  const status=smart?'busy:()=>pending.size,room:()=>hot.size>=256?0:32*mb-hotSize-(visual?.used()||0),':''
  const timer=smart?'const stamp=performance.now();':''
  const elapsed=smart?'delay:entry.memory?0:performance.now()-stamp,':''
  const bridge='try{kit?.start?.({db,live:()=>db&&!bypass,valid:usable,accept:key=>target(key)?.key===key,'+status+
    'present:key=>hot.has(key)||pending.has(key),read:key=>runtime.local(key,k=>pictureAt(k,false)),'+
    'remember:(key,v)=>{remember(key,v);return hot.get(key)===v},refresh:()=>update(),idle:fn=>runtime.afterLoad(fn)})}catch{}'
  const insert=(anchor,more)=>{code=replaceOnce(code,anchor,anchor+more)}
  insert(warm,bridge)
  code=replaceOnce(code,'    const entry = await read(key);','    demand.place=kit?.place?.();'+timer+'const entry=await read(key);')
  insert('return { blob: entry.blob, previous: entry.page !== page,','place:demand.place,'+elapsed)
  insert('try { save(key, record, kind);','result.place=demand.place;')
  insert('function recordReuse(result, key) {','if(result.place&&!result.counted)kit?.shown?.(key,result);')
  insert('    job.dispose = dispose;', 'const unwatch=kit?.watch?.(el,{key:job.key,link},result);')
  insert('function dispose(broken) {','unwatch?.();')
  insert('function cool(){','kit?.release?.();')
  insert('    bypass = !bypass;','kit?.pause?.(bypass);')
  insert('function resetSession() {','kit?.resetScenes?.();')
  insert("'', '【概览】', ...overview(),","...(kit?.sceneDetails?['预热来源 · 用到 / 提前读入',...kit.sceneDetails()]:[]),")
  return code
}

export function connect(code,scenes=false,smart=false) {
  const start='window.__gbfImagesBeta=true;'
  const warm='runtime?.markDb();'
  const panel='shadow.append(style, tab, details);'
  const badge='if (tab.textContent !== label) tab.textContent = label;'
  const overview='function overview() {\n  return ['
  code=waitForSheets(code)
  code=replaceOnce(code,start,start+'const kit=window.__gbfPlus16;delete window.__gbfPlus16;')
  if (scenes) code=sceneBridge(code,smart)
  else code=replaceOnce(code,warm,warm+
    'const epoch=generation;runtime?.afterLoad(()=>{try{kit?.warm?.({db,live:()=>db&&!bypass&&epoch===generation,'+
    'valid:usable,present:key=>hot.has(key)||pending.has(key)||!target(key),read:key=>pictureAt(key,false),remember})}catch{}});')
  code=replaceOnce(code,panel,panel+'try{kit?.attach?.({shadow,details,nav,tab})}catch{}')
  code=replaceOnce(code,badge,'if(kit?.badge)kit.badge(label);else '+badge)
  return replaceOnce(code,overview,overview+'...(kit?.assetRows?.()||[]),')
}

// 把无状态的有效期解析放进先执行的引导规则。主规则必须留在 Loon 的单行字节限制内。
function expanded(base) {
  function decorate(input) {
    let src=connect(input,true,true)
    const pure=src.slice(src.indexOf('function freshness('),src.indexOf('function defaultImageLifetime('))
    assert.ok(pure.startsWith('function freshness('))
    decorate.extra='window.__gbfFresh19='+pure+';'
    src=replaceOnce(src,pure,'const freshness=window.__gbfFresh19;delete window.__gbfFresh19;')
    src=replaceOnce(src,'kit?.start?.({db,','kit?.start?.({db,hot,policy,save,page,cdn,')
    src=replaceOnce(src,'room:()=>hot.size>=256?0:32*mb-hotSize-(visual?.used()||0),',
      'free:()=>(visual?.totalMiB?.()||32)*mb-hotSize-(visual?.used()||0),'+
      'room:()=>hot.size>=256?0:(visual?.totalMiB?.()||32)*mb-hotSize-(visual?.used()||0),'+
      'drop:k=>{hotSize-=hot.get(k).blob.size;hot.delete(k)},')
    src=replaceOnce(src,'const entry=await read(key);',
      'const early=kit?.need?.(key);const entry=(early&&await early)||await read(key);')
    src=replaceOnce(src,'const first = hot.keys().next().value;',
      'const first=kit?.victim?.(hot)??hot.keys().next().value;')
    return instrument(src)
  }
  return officialPlugin(base,decorate)
}

function instrument(src) {
  const add=(before,after)=>{src=replaceOnce(src,before,after)}
  add('__gbfTime6?.(()=>speed,()=>update())','__gbfTime6?.(()=>speed,()=>update(),kit?.timeline)')
  add('window.__gbfPool4?.({','window.__gbfPool4?.({hold:kit?.timeline?.hold,')
  add('function runRenewal(key) {','function runRenewal(key) {if(!key&&kit?.timeline?.hold())return scheduleRenewal(200);')
  add('setTimeout(flush, 800)','setTimeout(function retry(){if(kit?.timeline?.hold())flushTimer=setTimeout(retry,200);else flush()},800)')
  add('runtime?.asset(e);requestTiming(e);','runtime?.asset(e);if(requestTiming(e))kit?.probe?.api(e);')
  add('||await read(key);','||await read(key);if(entry&&!entry.memory)kit?.probe?.image(1,stamp);')
  add('info?.headers();','const headAt=performance.now();info?.headers();')
  add('info?.body(blob.size);','info?.body(blob.size);kit?.probe?.image(2,start,headAt);')
  add('const link = visual ?', 'const decoding=performance.now();const link = visual ?')
  add('if(!link){visual.retry', 'if(link)kit?.probe?.image(3,decoding);if(!link){visual.retry')
  return src
}

function compile(imports,call) {
  const binary=process.env.ESBUILD_BINARY_PATH || 'esbuild'
  const args=['--bundle','--format=iife','--minify','--target=safari15','--charset=utf8',
    '--supported:template-literal=false','--legal-comments=none']
  const input=imports+';if(window===window.top&&!window.__gbfImagesBeta){'+
    'try{const kit=window.__gbfPlus16??={};'+call+'}catch{}}'
  const code=execFileSync(binary,args,{input,encoding:'utf8',cwd:new URL('.',import.meta.url)}).trim()
    .replace(/[$](?=&&)/g,'$ ')
    .replaceAll('join("\\n")','join(String.fromCharCode(10))')
  const unsafe=/[\\\x60\r\n]|\$[0-9{&\x27\x60$]|<\/script/i.exec(code)
  if (unsafe) throw Error('规则中包含特殊字符 '+code.slice(unsafe.index-30,unsafe.index+30))
  new Script(code)
  return code
}

function sceneImport(stage) {
  if (stage>=8) return "import {attachSmart as attachScenes} from './plus-smart-scene.mjs';"
  return stage>=7?"import {attachScenes} from './plus-scene-controller.mjs';":''
}

function additions(stage) {
  const scenes=stage>=7
  const learn=sceneImport(stage)
  const assets=compile(learn+"import {resources} from './plus-resources.mjs'",scenes?'resources(kit,attachScenes)':'resources(kit)')
  const scripts=[['assetsPlus',assets]]
  if (stage>=9) {
    scripts.push(['localReport',compile("import {report} from './plus-local-report.mjs'",'report(kit)')])
    scripts.push(['assetsPlus',compile("import {timeline} from './plus-timeline.mjs'",'timeline(kit)')])
    scripts.push(['assetsPlus',compile("import {advance} from './plus-advance.mjs'",'advance(kit)')])
    scripts.push(['wifiPrefetch',compile('','kit.wifi=true')])
  }
  let deps="import {view} from './plus-view.mjs';", tabs=[]
  if (stage>=4) {
    const loot=stage>=5
    const imports="import {battles} from './plus-battle.mjs';"+(loot?"import * as loot from './plus-drops.mjs'":"")
    scripts.push(['trackRuns',compile(imports,loot?'battles(kit,loot)':'battles(kit)')])
    deps+="import {records} from './plus-record-view.mjs';"
    tabs.push('runs:records')
    if (loot) tabs.push('drops:records')
  }
  if (stage>=6) {
    scripts.push(['mapGuide',compile("import {guide} from './plus-map.mjs'",'guide(kit)')])
    deps+="import {mapView} from './plus-map-view.mjs';import {dock} from './plus-dock.mjs';"
    tabs.push('map:mapView')
  }
  scripts.push(['showPanel',compile(deps,'view(kit,{'+tabs.join(',')+'}'+(stage>=6?',dock':'')+')')])
  return scripts
}

function options(stage) {
  const intro=stage>=8?'按场景自动调节本地预热并统计收益':stage===7?'按场景预热本地图片并统计实际复用':'仅预热本地常用图'
  const lines=['assetsPlus = switch,true,type=boolean,tag=资源缓存增强,desc='+intro+'，复用符合条件的语音、音效和版本化译文。关闭不影响原图库。']
  if(stage>=9)lines[0]+='另在 Loon 缓存两条 CDN 的版本化启动脚本和样式，每类仅保留最新一版。'
  if (stage>=9) lines.push('wifiPrefetch = switch,true,type=boolean,tag=Wi-Fi 智能预取,desc=需开启资源缓存增强。只在确认连接 Wi-Fi 时提前读取清单中的公开图片，每场景最多 4 张或 2 MiB，整页最多 6 MiB。关闭保留本地预热。')
  if (stage>=9) lines.push('localReport = switch,false,type=boolean,tag=本机诊断,desc=需资源增强和脚本。最近 20 场诊断保留 24 小时，读写时清理。跨页标记限同标签 10 分钟。探测后若规则突然失效，数字可能随图标请求到达游戏站。')
  const tag=stage>=5?'战斗与掉落统计':'战斗统计'
  if (stage>=4) lines.push('trackRuns = switch,false,type=boolean,tag='+tag+
    ',desc=开启后只读战斗开始和结算，在游戏站点本地保存摘要。最多 180 天或 2 万场，关闭后保留历史。')
  if (stage>=6) lines.push('mapGuide = switch,false,type=boolean,tag=肉鸽地图辅助,desc=实验功能。只读当前地下城地图，显示已知连线和建议路线，不执行移动。')
  return lines
}

function languageHint(plugin) {
  const tag=plugin.match(/<script defer id="gbf-zh-295" src="([^"]+)" integrity="([^"]+)"/)
  assert.ok(tag && tag[1]==='https://blhx.danmu9.com/blhxfy/extension.user.js')
  const link='<link rel="preload" as="script" href="'+tag[1]+'" integrity="'+tag[2]+'" crossorigin="anonymous" referrerpolicy="no-referrer">'
  const anchor=plugin.split('\n').find(row=>row.includes('response.body.replace(/'+head+'/i, '))
  const prefix=anchor.split(quote)[0].replace('response if ','response if '+String.fromCharCode(36)+'{enableZH} == true && ')
  return replaceOnce(plugin,'\n[Script]', '\n'+prefix+quote+head+link+quote+')\n\n[Script]')
}

function insert(plugin,scripts) {
  const marker='response.body.replace(/'+head+'/i, '
  const lines=plugin.split('\n')
  const boot=lines.find(line=>line.includes(marker))
  assert.ok(boot && boot.startsWith('response if '))
  const prefix=boot.split(quote)[0]
  // Loon 每次在同一 head 后插入，最后添加的脚本最先运行。
  const linesAdded=scripts.reverse().map(([option,script])=>{
    const required=['wifiPrefetch','localReport'].includes(option)?'$'+'{assetsPlus} == true && ':''
    const guard='response if '+required+'$'+'{'+option+'} == true && '
    return prefix.replace('response if ',guard)+quote+head+'<script>'+script+'</script>'+quote+')'
  })
  return replaceOnce(plugin,boot,[boot,...linesAdded].join('\n'))
}

export function buildPlus(base,stage=9) {
  assert.ok([3,4,5,6,7,8,9].includes(stage))
  const version=stage>=9?releaseVersion:stage===6?'1.6.1':'1.'+stage+'.0'
  let body=stage>=9?expanded(base):officialPlugin(base,code=>connect(code,stage>=7,stage>=8))
  body=replaceOnce(body,'#!version = 1.2.0','#!version = '+version)
  body=replaceOnce(body,'1.2.0 正式',version+' 正式')
  body=replaceOnce(body,body.split('\n').find(line=>line.startsWith('#!desc = ')),
    '#!desc = 碧蓝幻想增强插件。'+descriptions[Math.min(stage,6)])
  body=replaceOnce(body,'\n\n[Rewrite]','\n'+options(stage).join('\n')+'\n\n[Rewrite]')
  if (stage>=6) body=replaceOnce(body,'关闭仅隐藏浮标，缓存和汉化设置不变。',
    '轻点看详情，拖动贴边并在本站记住位置。关闭仅隐藏悬浮窗。')
  body=insert(body,additions(stage))
  if (stage>=9) body=replaceOnce(body,'[MitM]','[Script]\n'+wifiRule+'\n'+entryRule+'\n'+staticRules()+'\n\n[MitM]')
  if(stage>=9){
    body=languageHint(body)
    const hosts=body.split('\n').find(line=>line.startsWith('hostname = '))
    body=replaceOnce(body,hosts,hosts+', prd-game-a-gbf.akamaized.net')
  }
  for (const line of body.split('\n')) assert.ok(Buffer.byteLength(line)<=32766,'单条规则超过 32766 字节')
  return body
}
