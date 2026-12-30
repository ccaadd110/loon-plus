import {readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {Script} from 'node:vm'
import assert from 'node:assert/strict'
import {integrate} from './trial-integrate.mjs'
import {visuals} from './trial-visual.mjs'
import {capacity} from './trial-capacity.mjs'
import {flow} from './trial-flow.mjs'
import {repairs} from './trial-repair-build.mjs'

const read = name => readFileSync(new URL(name,import.meta.url),'utf8').replaceAll('\r','')
const version = '1.2.0-beta.7'
const quote = String.fromCharCode(96)

// 试验版在构建时组合正式版模块，不修改 1.1.0 的打包输入。
// 锚点必须唯一，避免基础模块变更后悄悄漏装功能。
function patch(code, anchor, value) {
  assert.equal(code.split(anchor).length,2,'构建锚点不唯一 '+anchor)
  return code.replace(anchor,()=>value)
}
function metrics() {
  const src=read('cache-metrics.js')
  const from=src.indexOf('  const versioned =')
  const to=src.indexOf('  return {expiry:now + Math.min',from)
  assert.ok(from>0 && to>from)
  const classify=src.slice(from,to)
  const life='function imageTTL(key) {\n'+classify+'  return (versioned || numbered ? 30 : 7) * 86400000;\n}\n'
  const base=patch(src,classify,'')
  const capped=patch(base,'(versioned || numbered ? 30 : 7) * 86400000','imageTTL(key)')
  return life+patch(capped,'return 1800000;', 'return imageTTL(key);')
}
function sheets() {
  let src=read('cache-sheets.js')
  const oldReader=src.slice(src.indexOf('  async function fromLocal(key)'),src.indexOf('  async function bindImage('))
  src=patch(src,oldReader,'')
  src=patch(src,'      const keys = groups.keys();\n      loading = Promise.all([prepare(keys),prepare(keys)]);','      loading = loadSheets();')
  src=patch(src,'await fromLocal(key);','await fromLocal(key,id);')
  src=patch(src,'  function install(link)',read('trial-sheets.js')+'\n  function install(link)')
  src=patch(src,'for (const key of observed) schedule(key);',
    'for (const key of observed) schedule(key);\n      planSheetFill();')
  src=patch(src,'(full ? 40 : 16)','40')
  src=patch(src,'requested++;','requested++;\n    tried.add(key);\n    cssStats.fetches++;')
  src=patch(src,'observed.clear();','observed.clear();\n    tried.clear();')
  src=patch(src,'observed.add(key);','observed.add(key);\n    if (tried.has(key)) return;')
  return src
}
function markup() {
  let src=read('cache-markup.js')
  src=patch(src,'  function cssUrl(v)',read('trial-images.js')+'\n  function cssUrl(v)')
  src=patch(src,'/^<img /i','/^<img\\s/i')
  src=patch(src,' +(src|style) *= *','\\s+(src|style)\\s*=\\s*')
  src=patch(src,'li|a|p|i) (?:','li|a|p|i)\\s(?:')
  src=patch(src,'iframe|math)(?: |>)','iframe|math)(?:\\s|>)')
  src=patch(src,"const host = mob ? 'assets' : cdn.split('//')[1];","const host = 'assets';")
  src=patch(src,'/ (?:srcset|loading|crossorigin|usemap|ismap|onerror|referrerpolicy)(?:[ =>])/i.test(tag)',
    "/\\s(?:srcset|usemap|ismap|onerror|referrerpolicy|loading(?!\\s*=\\s*[\"']eager[\"'])|crossorigin(?!\\s*=\\s*[\"']anonymous[\"']))(?:[\\s=>])/i.test(tag)")
  return src
}
function panel() {
  let src=patch(read('cache-panel.js'),'0.3.7 GBF_MODE',version+' 测试')
  src=patch(src,"' · 动 ' + hits[1];","' · 动 ' + hits[1] + latencyLabel();")
  src=patch(src,"    '文件  ' + usage.count + ' / 20000',","    '文件  ' + usage.count + ' / 20000', ...duplicateRows(),")
  src=patch(src,"    '本页浮标恢复 '","    ...latencyRows(),\n    '本页浮标恢复 '")
  src=patch(src,"同源 XHR/Fetch","游戏请求样本")
  src=patch(src,"    speed = newSpeed();","    resetTiming();\n    speed = newSpeed();")
  src=patch(src,"  details.append(fill,","  const check = button('查重',scanImages);\n  details.append(check,fill,")
  src=patch(src,"    fill.hidden =", "    check.hidden = view !== 1;\n    check.disabled = !db;\n    check.textContent = scan.running ? '停止查重' : '查重';\n    fill.hidden =")
  src=patch(src,'releaseCss(); clear();',"stopScan(); scan = emptyScan('未开始'); releaseCss(); clear();")
  src=patch(src,'if (bypass) releaseCss();','if (bypass) releaseCss(); else scheduleRenewal(400);')
  src=patch(src,"    '样式表 识别/本地就绪/新存/失败',",
    "    '旧图累计续期 ' + renewed + ' 张 · ' + renewalState,\n    '样式表 识别/本地就绪/新存/失败',")
  src=patch(src,"    '浏览器图片 本地/联网/未知', delivery.join(' / '),",
    "    'CSS 未存 / 过期 / 取图  '+[cssStats.absent,cssStats.expired,cssStats.fetches].join(' / '),\n"+
    "    'CSS 本地读取 '+cssStats.batches+' 批',\n"+
    "    '浏览器图片 本地/联网/未知', delivery.join(' / '),")
  return src
}
function store() {
  let src=read('trial-renew.js')+'\n'+read('cache-store.js')
  src=patch(src,'done(q.result);','done(renewForUse(key,q.result));')
  // 图片库较大时首次打开可能超过 120ms，避免此时整页绕过缓存。
  src=patch(src,'}, 120);','}, 1000);')
  src=patch(src,'}, 100);','}, 250);')
  src=patch(src,"state = '就绪';","state = '就绪';\n    scheduleRenewal(1200);")
  src=patch(src,'  resetSession();','  resetRenewal();\n  resetSession();')
  src=patch(src,"  const size = entry.blob.size;\n  const id = generation;",
    "  if (entry.fallback) entry.ttlVersion = 2;\n  const size = entry.blob.size;\n  const id = generation;")
  return src
}
function scanner() {
  const data=patch(read('trial-duplicates.js'),
    "  const table = db.transaction('pictures').objectStore('pictures');\n  const entries = await Promise.all(batch.map(r=>snapshot(table.get(r.url))));",
    "  const entries = await Promise.all(batch.map(r=>pictureAt(r.url,false)));")
    .replaceAll('db.transaction','conn().transaction').replace('!db ||','!conn() ||')
    .replace('仅本次检查，不删除图片','查重含已合并的引用，不删除图片')
  return 'window.__gbfScan7=({conn,update,volume,mb,usableBlob,pictureAt})=>{\n'+data+
    '\nreturn {duplicateRows,scanImages,busy:()=>scan.running,reset(){stopScan();scan=emptyScan("未开始")}}};'
}
export function assemble() {
  let src=read('cache-beta.js')
  const old=src.slice(src.indexOf('  function requestTiming('),src.indexOf('  function observe()'))
  const timing='const {requestTiming,resetTiming,latencyRows,latencyLabel}=window.__gbfTime6?.(()=>speed,()=>update())||'+
    '{requestTiming(){},resetTiming(){},latencyRows:()=>[],latencyLabel:()=>""};delete window.__gbfTime6;\n'
  src=patch(src,old,timing+'const scanner=window.__gbfScan7?.({conn:()=>db,update:()=>update(),volume,mb,usableBlob,pictureAt});delete window.__gbfScan7;\n')
  const parts={markup:markup(),sheets:sheets(),panel:panel(),metrics:metrics(),store:store()}
  for(const [name,text] of Object.entries(parts)) src=patch(src,'/* '+name+' */',text)
  src=patch(src,'GBF_MOBAGE_ORIGIN',"location.hostname === 'gbf.game.mbga.jp'")
  src=patch(src,'GBF_ASSET_ORIGIN',
    "mob ? 'https://prd-game-a-gbf.akamaized.net' : 'https://prd-game-a-granbluefantasy.akamaized.net'")
  src=patch(src,'const cssStats = {','const cssStats = {batches:0,absent:0,expired:0,fetches:0,')
  const main=flow(capacity(visuals(integrate(src,patch,read),patch),patch,read),patch)
  return repairs(main,patch)
}
// 替换文本经历 Loon 的规则解析和正则替换。避免依赖两层的转义语义。
function forRewrite(raw) {
  const code=raw.replaceAll('join("\\n")','join(String.fromCharCode(10))')
    .replace(/\/([^/\n]*?\\s[^/\n]*)\/(gi|i|g)\b/g,(_,pattern,flags)=>{
      assert.doesNotMatch(pattern,/[§«]/)
      const value=pattern.replaceAll('\\','§').replaceAll('"','«')
      return '__b3rx("'+value+'","'+flags+'")'
    })
    .replaceAll('\\/','[/]').replaceAll('\\.','[.]')
  assert.equal(code.indexOf('\\'),-1,'规则内脚本含未处理的转义')
  if (!code.includes('__b3rx(')) return code
  const rx='function __b3rx(p,f){return new RegExp(p.replaceAll("§",String.fromCharCode(92)).replaceAll("«",String.fromCharCode(34)),f)}'
  return patch(code,'(()=>{"use strict";','(()=>{"use strict";'+rx)
}
function minify(src) {
  const binary=process.env.ESBUILD_BINARY_PATH || 'esbuild'
  const args=['--minify','--target=safari15','--charset=utf8','--supported:template-literal=false','--legal-comments=none']
  const code=forRewrite(execFileSync(binary,args,{input:src,encoding:'utf8'}).trim())
  assert.doesNotMatch(code,/[\x60\r\n]|\$\{|\$\d|<\/script/i)
  new Script(code)
  return code
}
function client(stable) {
  if (!stable) return assemble()
  return patch(assemble(),'function panel() {','function panel() {\n  if(!document.getElementById("gbf-b3-display"))return;')
    .replace(version+' 测试','1.2.0 正式')
    .replace('超过正式版容量，回退后可能淘汰旧图','超过旧版容量，降级可能淘汰旧图')
    .replace('清除 0.3 系列','清除 B3 ').replace('即使退出测试','即使停用插件')
}
function monitor(stable) {
  const code=read('trial-timing.js').replaceAll('speed.api','getSpeed().api')
  const result=stable ? read('api-errors.js')+`
    let ux;
    const errors=watchErrors(()=>ux,trace);
    window.__gbfUX7Start=init=>{
      delete window.__gbfUX7Start;
      try { ux=init({update,kindOf:errors.kindOf,trace}); } catch {}
    };
    document.addEventListener('DOMContentLoaded',()=>{delete window.__gbfUX7Start;},{once:true});
    return {requestTiming,resetTiming(){errors.reset();ux?.reset();resetTiming()},
      latencyRows:()=>[...latencyRows(),...(ux?.rows()||[]),...errors.rows()],latencyLabel}` :
    'return {requestTiming,resetTiming,latencyRows,latencyLabel}'
  const source=stable?patch(code,'recent.push({ms,',
    'ux?.request(e.startTime,e.duration,gameType(path));recent.push({ms,'):code
  return 'window.__gbfTime6=(getSpeed,update,trace)=>{\n'+source+'\n'+result+'};'
}
export function trialPlugin(base=read('release/GBF-SkyLeap-ZH.lpx'),stable=false,decorate=code=>code) {
  const release=base.split('\n')
  const injection=release.find(s=>s.includes('gbf-images-beta-v2'))
  const page=injection.split(quote)[0]
  assert.ok(page.endsWith('response.body.replace(/<head>/i, '))
  const head=stable?'<head data-gbf-b3="120">':'<head data-gbf-trial="12">'
  const script=head+'<script>'+minify(decorate(client(stable)))+'</script>'
  const helper=patch(read('trial-pool.js'),'/* pool-idb */',read('trial-pool-idb.js'))
  const hook=page.replace('/<head>/i','/'+head+'/i')
  let engine=patch(helper,'/* pool-buckets */',read('trial-buckets.js'))
  if(stable) engine=patch(engine,'停用测试前先还原独立图片','日常断开无需还原 · 降级到 1.1 前先还原')
  const display=patch(read('trial-display.js'),'/* decoder */',read('trial-decoder.js'))
  const boot=head+'<script>'+minify([decorate.extra||'',engine,display,monitor(stable),scanner(),read('trial-runtime.js'),read('trial-repair.js')].join('\n'))+'</script>'
  const header=release.find(s=>s.includes('max-age=1800')) || release.find(s=>s.includes('max-age=604800'))
    .replace(" && \${request.header['Cookie']} == null then "," then ").replace('max-age=604800','max-age=1800')
  const extra=header.replace(' then ', " && \${request.header['Cookie']} == null then ")
  const versioned=extra.replace(' then ', ' && \${url} ~= /(?:\\/assets(?:_en)?\\/[0-9]+\\/img\\/|\\?(?:v|ver|version)=[a-f0-9.-]+$|\\?[0-9]{9,13}$|-s[a-f0-9]{10}\\.(?:png|jpg|webp)$)/i then ')
  const lines=[
    '#!name = GBF B3 缓存增强 · 临时测试',
    '#!version = '+version,
    '#!desc = 配合 GBF 简中 1.1.0。分阶段释放、战斗贴图优先、共享取图、2 GiB。断开 VPN 前先还原独立图片。正式版仍为 1 GiB、2 万条。',
    '', '[Rewrite]',page+quote+script+quote+')',
    hook+quote+boot+quote+')',
    versioned.replace('max-age=1800','max-age=2592000'),
    extra.replace('max-age=1800','max-age=604800')
  ]
  for(const line of lines) assert.ok(Buffer.byteLength(line)<=32766,'rule bytes '+Buffer.byteLength(line))
  return lines.join('\n')+'\n'
}
function translationSwitch(base) {
  const option='enableZH = switch,true,type=boolean,tag=启用简体中文汉化,desc=关闭后不加载汉化脚本，缓存和浮标设置不变。修改后请完整刷新游戏页面。'
  const guard='response if ${enableZH} == true && '
  const rules=base.split('\n').filter(line=>line.includes('<script defer id="gbf-zh-295"'))
  assert.equal(rules.length,2,'检查两个入口的汉化规则')
  let text=patch(base,'[Argument]','[Argument]\n'+option)
  text=patch(text,'关闭仅隐藏浮标，汉化和缓存继续运行。','关闭仅隐藏浮标，缓存和汉化设置不变。')
  for(const rule of rules){
    assert.ok(rule.startsWith('response if '))
    text=patch(text,rule,rule.replace('response if ',guard))
  }
  return text
}
export function officialPlugin(base,decorate) {
  const [main,boot,...headers]=trialPlugin(base,true,decorate).split('\n').filter(r=>r.startsWith('response if '))
  const lines=translationSwitch(base).split('\n')
  const marker=lines.find(line=>line.includes('id="gbf-b3-display"'))
  // 原面板标记在两个引导脚本后解析，关闭开关时不注入额外监测。
  const panel=read('plus-translation.js')+'\n'+read('performance-panel.js')
  const ux=minify('window.__gbfUX7Start?.(bridge=>{'+panel+'\nreturn monitorPanel});')
  const visible=patch(marker,quote+')','<script>'+ux+'</script>'+quote+')')
  const body=lines.filter(line=>line!==marker).map(line=>{
    if(line.includes('max-age=1800'))return headers.join('\n')
    if(line.includes('gbf-images-beta-v2'))return [visible,main,boot].join('\n')
    return line
  }).join('\n')
  assert.ok(body.includes('1.2.0 正式') && body.includes('接口诊断') && body.includes('gbf-b3-display'))
  assert.doesNotMatch(body,/停用测试|beta[.]7|断开 VPN 前先还原/)
  return body
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const plugin=trialPlugin()
  mkdirSync(new URL('trial/',import.meta.url),{recursive:true})
  writeFileSync(new URL('trial/GBF-B3-Trial.lpx',import.meta.url),plugin)
}
