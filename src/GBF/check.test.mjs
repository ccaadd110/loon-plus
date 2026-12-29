import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'

const plugin = readFileSync(new URL('./GBF-SkyLeap-ZH.lpx', import.meta.url), 'utf8')
const home = 'https://game.granbluefantasy.jp/'
const rule = plugin.split(/\r?\n/).find(line => line.startsWith('response if '))
const fragment = rule.split(String.fromCharCode(96))[1]
const notice = fragment.match(/<script>(.*?)<\/script>/)[1]

test('只改写游戏首页，不附带节点或分流配置', () => {
  assert.deepEqual(plugin.match(/^\[.+\]$/gm), ['[Rewrite]', '[MitM]'])
  assert.deepEqual(plugin.match(/^hostname = .+$/gm), ['hostname = game.granbluefantasy.jp'])
  assert.equal(1, plugin.match(/^response if /gm).length)
  assert.ok(rule.includes('request.method} == "GET"'))
  const matches = new RegExp(rule.match(/~= \/(.+)\/ then/)[1])
  for (const suffix of ['', '#mypage', '?v=1', 'index.php', 'index.html']) {
    assert.match(home + suffix, matches)
  }
  for (const url of [home + 'login', home + 'payment', home + 'api/1', 'https://example.org/']) {
    assert.doesNotMatch(url, matches)
  }
})

test('保留经过验证的 BLHXFY 2.9.5 脚本和完整性校验', () => {
  assert.deepEqual(fragment.match(/src="[^"]+"/g), ['src="https://blhx.danmu9.com/blhxfy/extension.user.js"'])
  assert.ok(fragment.includes('integrity="sha384-mBrC/HMnosXX6f03nUFGcieU1wfOYsrkAUp/hvzo9fsOUMyAJKDBCsRc9XZEZBPU"'))
  assert.ok(fragment.includes('crossorigin="anonymous" referrerpolicy="no-referrer"'))
})

async function simulate(loaded, ok) {
  const messages = []
  const root = { hasAttribute: () => false, setAttribute() {}, appendChild: el => messages.push(el.textContent) }
  const document = { documentElement: root, createElement: () => ({ style: {} }) }
  const window = { BLHXFY: loaded, blhxfy: { sendEvent() {} }, addEventListener: (_, fn) => fn() }
  const fetch = async () => ({ ok, json: async () => ({ hashes: { 'phrase.csv': 'test' } }) })
  const setTimeout = (fn, delay) => { if (!delay) fn() }
  runInNewContext(notice, { document, window, fetch, setTimeout, clearTimeout, AbortController }, { timeout: 500 })
  await new Promise(resolve => setImmediate(resolve))
  return messages
}

test('成功时静默，脚本或翻译清单失败时提示', async () => {
  assert.deepEqual(await simulate(true, true), [])
  assert.match((await simulate(false, true))[0], /脚本未就绪/)
  assert.match((await simulate(true, false))[0], /翻译清单加载失败/)
})
