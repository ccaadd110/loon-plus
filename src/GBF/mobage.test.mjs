import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
const read = name => readFileSync(new URL(name,import.meta.url),'utf8')
const plugin = read('GBF-Cache-Measure-Mobage.lpx')
const rules = plugin.split(/\r?\n/).filter(s => s.startsWith('response if '))
function applicable(url) {
  return rules.filter(line => new RegExp(line.match(/[$]\{url\} ~= \/(.*?)\/(?:i? &&| then)/)[1]).test(url))
}
test('Mobage 普通游戏地址同时匹配 B3 和锁定版本的汉化', () => {
  for (const path of ['/','/#mypage','/#quest/assist',':443/']) {
    const items=applicable('https://gbf.game.mbga.jp'+path)
    assert.equal(items.length,3)
    assert.ok(items.every(s=>s.includes('== "GET"') && s.includes('status} == 200')))
    assert.ok(items[0].includes('gbf-images-beta-v2'))
    assert.ok(items[1].includes('data-gbf-sheet type='))
    assert.equal(items[2].split(' then ')[1],read('GBF-SkyLeap-ZH.lpx').split(' then ')[1].split(/\r?\n/)[0])
  }
  assert.equal(applicable('https://game.granbluefantasy.jp/#mypage').length,2)
})
test('两个入口各自只匹配对应的素材源和样式表，Mobage CDN 不参与解密', () => {
  const mb = 'https://gbf.game.mbga.jp/'
  const gb = 'https://game.granbluefantasy.jp/'
  const a = 'https://prd-game-a-gbf.akamaized.net'
  const b = 'https://prd-game-a-granbluefantasy.akamaized.net'
  const asset = '/assets/img/sp/card.png?1796936568'
  for (const [home,allow,deny] of [[mb,a,b],[gb,b,a]]) {
    const [main,sheet] = applicable(home)
    const js = main.split(String.fromCharCode(96))[1].split('<script>')[1]
    const init = js.slice(js.indexOf('const name='),js.indexOf('const format='))
    const match = js.slice(js.indexOf('function target('),js.indexOf('function cancel('))
    const target = runInNewContext(init+match+';target',{URL,location:new URL(home),document:{baseURI:home}})
    assert.equal(target(allow+asset).key,allow+asset)
    assert.equal(target(allow+'/assets/img/sp/cjs/effect.png').kind,1)
    assert.equal(target(deny+asset),null)
    assert.equal(target(allow+'.example.org'+asset),null)
    assert.equal(target(allow+asset+'&token=private'),null)
    assert.equal(target(allow+'/login'),null)
    assert.ok(sheet.includes(allow+'/assets/'))
    assert.ok(!sheet.includes(deny+'/assets/'))
  }
  assert.equal(applicable(a+asset).length,0)
})
test('不接管 Mobage 登录、查询参数、其他域名或接口', () => {
  const blocked=['gbf.game.mbga.jp/login','gbf.game.mbga.jp/?code=123','gbf.game.mbga.jp/api/1',
    'gbf.game.mbga.jp/payment','gbf.game.mbga.jp.example.org/','g12016007.sp.pf.mbga.jp/','www.mbga.jp/']
  for(const host of blocked) assert.equal(applicable('https://'+host).length,0)
  assert.equal(applicable('http://gbf.game.mbga.jp/').length,0)
  assert.equal(plugin.match(/^hostname = (.*)$/m)[1],'game.granbluefantasy.jp, prd-game-a-granbluefantasy.akamaized.net, gbf.game.mbga.jp')
  assert.ok(!read('GBF-Cache-Beta.lpx').includes('gbf.game.mbga.jp'))
})
