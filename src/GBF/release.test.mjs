import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const plugin = read('./release/GBF-SkyLeap-ZH.lpx')
const lines = plugin.split(/\r?\n/)
const rules = lines.filter(line => line.startsWith('response if ') && line.includes('response.body.replace('))
const translation = read('./GBF-SkyLeap-ZH.lpx').split(' then ')[1].split(/\r?\n/)[0]

function matching(url) {
  const request = new URL(url)
  request.hash = ''
  return rules.filter(rule => new RegExp(rule.match(/~= \/(.+?)\/ then/)[1]).test(request.href))
}

test('GBF Plus 使用官方游戏图标，保留原文件名和浮标开关',()=>{
  assert.ok(lines.includes('#!name = GBF Plus'))
  assert.ok(lines.includes('#!desc = 碧蓝幻想增强插件，提供简体中文汉化、本地资源缓存、智能去重与网络诊断。'))
  assert.ok(lines.includes('#!icon = https://prd-game-a-granbluefantasy.akamaized.net/assets/img/sp/touch_icon.png'))
  assert.equal(lines.filter(line=>line.startsWith('#!icon')).length,1)
})

test('正式版只包含预期的模块和域名，不含测试计时头', () => {
  assert.deepEqual(lines.filter(line => line.startsWith('[')), ['[Argument]', '[Rewrite]', '[MitM]'])
  assert.deepEqual(lines.filter(line => line.startsWith('hostname')), [
    'hostname = game.granbluefantasy.jp, prd-game-a-granbluefantasy.akamaized.net, gbf.game.mbga.jp'
  ])
  assert.doesNotMatch(plugin, /Timing-Allow-Origin|GBF_MODE|GBF_ASSET_ORIGIN/)
  assert.ok(lines.every(line => Buffer.byteLength(line) <= 32766))
})

test('两个入口都保留汉化和缓存，开关只控制面板标记', () => {
  assert.match(plugin, /^showPanel = switch,true,type=boolean,/m)
  for (const url of ['https://gbf.game.mbga.jp/#quest/assist', 'https://game.granbluefantasy.jp/#mypage']) {
    const matched = matching(url)
    const optional = matched.filter(rule => rule.includes('$' + '{showPanel}'))
    const always = matched.filter(rule => !optional.includes(rule))
    assert.equal(optional.length, 1)
    assert.ok(optional[0].includes('<meta id="gbf-b3-display"'))
    assert.equal(always.filter(rule => rule.endsWith(translation)).length, 1)
    assert.equal(always.filter(rule => rule.includes('gbf-images-beta-v2') &&
      rule.includes('if(!document.getElementById("gbf-b3-display"))return;')).length, 1)
    assert.equal(always.filter(rule=>rule.includes('b3blob:')&&rule.includes('接口诊断')).length,1)
    assert.ok(matched.indexOf(optional[0])<matched.findIndex(line=>line.includes('gbf-images-beta-v2')))
  }
})

test('带会话参数的 Mobage 入口和其他路径不注入脚本', () => {
  for (const path of ['?example=1#quest/assist', 'payment', 'login', 'api/data']) {
    assert.equal(matching('https://gbf.game.mbga.jp/' + path).length, 0)
  }
})

test('1.2 正式版加载同一图库和合并索引，无断开前还原提示',()=>{
  assert.match(plugin,/^#!version = 1\.2\.0$/m)
  for(const mark of ['1.2.0 正式','b5-index','b3blob:','还原独立图片','gbf-images-beta-v2','50000','2 GiB'])assert.ok(plugin.includes(mark),mark)
  assert.doesNotMatch(plugin,/停用测试前|断开 VPN 前先|beta\.7|indexedDB\.deleteDatabase/)
  for(const line of rules.filter(r=>r.includes('data-gbf-b3='))){
    const body=line.split(String.fromCharCode(96))[1].split('<script>')[1].split('</script>')[0]
    assert.ok(!body.includes('\\'))
    assert.doesNotThrow(()=>new Function(body))
  }
})
