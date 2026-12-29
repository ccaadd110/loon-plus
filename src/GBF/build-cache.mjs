import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { Script } from 'node:vm'
import assert from 'node:assert/strict'

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const release = process.argv.includes('--release')
const mobage = release || process.argv.includes('--mobage')
const originalCDN = 'https://prd-game-a-granbluefantasy.akamaized.net'
const mobileCDN = 'https://prd-game-a-gbf.akamaized.net'
const source = read('cache-beta.js').replace('/* markup */', () => read('cache-markup.js'))
  .replace('GBF_ASSET_ORIGIN', (mobage ? 'mob ? "'+mobileCDN+'" : ' : '') + JSON.stringify(originalCDN))
  .replace('GBF_MOBAGE_ORIGIN', mobage ? "location.hostname === 'gbf.game.mbga.jp'" : 'false')
  .replace('/* metrics */', () => read('cache-metrics.js'))
  .replace('/* store */', () => read('cache-store.js'))
  .replace('/* panel */', () => read('cache-panel.js').replace('/* panel option */',
    release ? "if (!document.getElementById('gbf-b3-display')) return;" : ''))
  .replace('/* sheets */', () => read('cache-sheets.js'))
function compactLine(line) {
  const code = line.trim().replace(/^((?:let|const) \w+) = /,'$1=')
  if (/['"/]/.test(code)) return code
  return code.replace(/ *([=,;{}:()]) */g, '$1').replaceAll(' =>','=>')
}
// Loon 单条规则限 32766 字节。只缩写这里列出的私有变量，保留对象键和成员名。
function shorten(code) {
  const names = ('generation update cssStats writeBlocked details bypass manual faults finishOpen protection activeLinks ' +
    'styleProto emptyUsage current groups pending flushTimer refreshUsage missingTransfer defaultImageLifetime ' +
    'retained storageInfo touches hotSize visibleTiming directives releaseCss outside delivery skipped observed ' +
    'requested queue bindImage fillCss noteCss prepare newSpeed recordReuse refreshTime skipReason ' +
    'copyUsed schedule elapsed writeJob speedRows observeImage result entry ' +
    'totals speed repairs eligible epoch cached volume waiting native ' +
    'panelTitle reportText storageRows timingRow applyBackground').split(' ')
  const aliases = new Map(names.map((key,i) => [key, '_'+i.toString(36)]))
  for (const alias of aliases.values()) assert.doesNotMatch(code,new RegExp('\\b'+alias+'\\b'))
  const pattern = new RegExp('(?:(?<![.\\w])|(?<=\\.\\.\\.))(?:'+names.join('|')+')(?![\\w:])','g')
  return code.replace(pattern, word => aliases.get(word))
}
const js = shorten(source.trim().split(/\r?\n/).map(compactLine)
  .map(line => /[;{}]$/.test(line) ? line : line + ' ').join(''))
assert.doesNotMatch(js, /[\x60]|\$\{|\$\d|<\/script/i)
new Script(js)
const measure = process.argv.includes('--measure')
assert.ok(!release || !measure)
const safeImage = [
  'response if ${request.method} == "GET"',
  '${url} ~= /^https:\\/\\/prd-game-a-granbluefantasy\\.akamaized\\.net\\/assets(?:_en)?\\/(?:\\d+\\/)?img\\/(?:sp|sprite)\\/[\\w.\\/-]+\\.(?:png|jpe?g|webp)(?:\\?(?:(?:v|ver|version|t|_)=)?[\\da-f.-]{1,48})?$/i',
  '${request.header[\'Range\']} == null',
  '${request.header[\'Authorization\']} == null',
  '${response.status} == 200',
  '${response.header[\'Content-Type\']} ~= /^image\\/(?:png|jpeg|webp)(?:;|$)/i',
  ...['Set-Cookie','Expires','Content-Range','Pragma','Vary'].map(k => "${response.header['" + k + "']} == null")
].join(' && ')
const rule = safeImage + " && ${response.header['Cache-Control']} == null"
const timing = [
  safeImage, "${request.header['Cookie']} == null",
  "${response.header['Timing-Allow-Origin']} == null",
  "(${response.header['Cache-Control']} == null || ${response.header['Cache-Control']} ~= /^public, *max-age=[0-9]+, *immutable$/i)"
].join(' && ') + ' then response.header.set("Timing-Allow-Origin", "https://game.granbluefantasy.jp")'
const page = 'response if ${request.method} == "GET" && ${url} ~= /^https:\\/\\/game\\.granbluefantasy\\.jp(?::443)?\\/(?:index\\.(?:php|html?))?(?:[?#].*)?$/ then response.body.replace(/<head>/i, '
const quote = String.fromCharCode(96)
const mobileHome = String.raw`gbf\.game\.mbga\.jp(?::443)?\/(?:#.*)?`
const template = read('GBF-SkyLeap-ZH.lpx').split(/\r?\n/).find(line => line.startsWith('response if '))
const mobileCondition = 'response if ${request.method} == "GET" && ${response.status} == 200 && ${url} ~= /^https:\\/\\/' + mobileHome + '$/ then '
const translation = mobileCondition + template.split(' then ')[1]
const dualPage = page.replace('game\\.granbluefantasy\\.jp', '(?:' + mobileHome + '|game\\.granbluefantasy\\.jp')
  .replace('$/ then', ')$/ then')
  .replace(' && ${url}', ' && ${response.status} == 200 && ${url}')
function sheetRule(condition, origin) {
  const prefix = '<link type="text/css" rel="stylesheet" href="' + origin + '/assets/'
  const escaped = prefix.replaceAll('/', '\\/').replaceAll('.', '\\.')
  return condition + 'response.body.replace(/' + escaped + '(?=[0-9]+\\/css\\/common\\/index\\.css">)/, ' +
    quote + prefix.replace('<link ', '<link crossorigin="anonymous" data-gbf-sheet ') + quote + ')'
}
const releaseHeader = [
  '#!name = GBF Plus',
  '#!desc = 碧蓝幻想增强插件，提供简体中文汉化、本地资源缓存、智能去重与网络诊断。',
  '#!icon = https://prd-game-a-granbluefantasy.akamaized.net/assets/img/sp/touch_icon.png',
  '#!version = 1.2.0',
  '', '[Argument]',
  'showPanel = switch,true,type=boolean,tag=显示性能监控悬浮窗,desc=关闭仅隐藏浮标，汉化和缓存继续运行。修改后请完整刷新游戏页面。'
]
const marker = dualPage.replace('response if ', 'response if ${showPanel} == true && ') +
  quote + '<head><meta id="gbf-b3-display" name="gbf-panel" content="on">' + quote + ')'
const betaHeader = [
  '#!name = GBF 图片与动画贴图缓存 · 测试版',
  '#!desc = B1 补充图片缓存头，B3 使用 IndexedDB。' + (mobage ? '临时支持 Mobage 游戏首页及 BLHXFY 2.9.5。' : '独立于汉化插件。'),
  '#!version = 0.3.7',
]
const plugin = [
  ...(release ? releaseHeader : betaHeader),
  '', '[Rewrite]',
  ...(measure ? [timing] : []),
  rule + ' then response.header.set("Cache-Control", "private, max-age=1800")',
  (mobage ? dualPage : page) + quote + '<head><script>' + js + '</script>' + quote + ')',
  sheetRule(page.split('response.body.replace')[0], originalCDN),
  ...(mobage ? [sheetRule(mobileCondition, mobileCDN), translation] : []),
  ...(release ? [template, marker] : []),
  '', '[MitM]',
  'hostname = game.granbluefantasy.jp, prd-game-a-granbluefantasy.akamaized.net' + (mobage ? ', gbf.game.mbga.jp' : ''), ''
].join('\n')
const file = (measure ? 'GBF-Cache-Measure' : 'GBF-Cache-Beta') + (mobage ? '-Mobage' : '') + '.lpx'
const variant = release ? plugin.replace('0.3.7 GBF_MODE', '1.1.0 正式') :
  plugin.replace('GBF_MODE', measure ? '测量' : '常规')
const label = '#!desc = '
const warning = '临时测量版。允许 GBF 游戏主域名读取符合条件的图片传输耗时和大小。'
for (const line of variant.split('\n')) assert.ok(Buffer.byteLength(line) <= 32766, 'Loon rewrite too large '+Buffer.byteLength(line))
if (release) mkdirSync(new URL('release/', import.meta.url), {recursive:true})
const path = release ? 'release/GBF-SkyLeap-ZH.lpx' : file
if (release && process.argv.includes('--test-base')) {
  // 仅为旧图库升级测试提供 1.1 缓存引擎，不覆盖正式插件。
  process.stdout.write(variant)
} else {
  const output=release ? (await import('./trial-build.mjs')).officialPlugin(variant) : variant
  writeFileSync(new URL(path, import.meta.url), measure ? output.replace(label, label + warning) : output)
}
