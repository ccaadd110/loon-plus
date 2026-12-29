import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const source = readFileSync(new URL('cache-metrics.js', import.meta.url), 'utf8')
const { classify, policy, observeImage, diagnostic, skipReason } = runInNewContext(
  'const mb = 1024 * 1024; const cdn = "https://cdn";' + source + ';({ classify, policy, observeImage, diagnostic, skipReason })'
)
const now = Date.parse('Mon, 01 Jan 2024 00:00:00 GMT')
const response = headers => policy(new Headers(headers), now)
const age = cc => response({'Cache-Control':cc})

test('不把缺失字段和跨域遮蔽当成本地缓存', () => {
  const hidden = {transferSize:0, decodedBodySize:44, responseStart:0}
  assert.equal(classify({}), 2)
  assert.equal(classify(hidden), 2)
  assert.equal(classify({...hidden, responseStart:2}), 0)
  assert.equal(classify({deliveryType:'cache'}), 0)
  assert.equal(classify({transferSize:300, deliveryType:'cache'}), 1)
  assert.equal(classify({transferSize:0, responseStart:3}), 2)
  observeImage({})
  observeImage({transferSize:0, decodedBodySize:0, encodedBodySize:0})
  observeImage({...hidden, responseStart:2})
  assert.match(diagnostic(), /计时可见 1 · 缺传输字段 1/)
  assert.match(diagnostic(), /大小全零 1/)
})
test('按明确期限写入并扣除已知缓存年龄', () => {
  assert.equal(age('private, max-age=1800').expiry, now+1800000)
  assert.equal(age('public, max-age="9000", immutable').expiry, now+9000000)
  assert.equal(response({Expires:new Date(now+20000).toUTCString()}).expiry, now+20000)
  assert.equal(response({'Cache-Control':'max-age=12',Age:'5'}).expiry, now+7000)
  assert.equal(response({'Cache-Control':'max-age=0',Expires:new Date(now+20000).toUTCString()}).reason, 'expired')
})
test('只允许明确版本的长效图片最多三十天，普通图片七天，绝不超过可见有效期', () => {
  const headers = new Headers({'Cache-Control':'public, max-age=31536000, immutable'})
  const day = 86400000
  for (const url of ['https://cdn/assets/img/sp/a.png','https://cdn/assets/img/sp/a.png?t=123']) {
    assert.equal(policy(headers, now, url).expiry, now + 7*day)
  }
  for (const url of ['https://cdn/assets/123/img/sp/a.png','https://cdn/assets/img/sp/a.png?v=123']) {
    assert.equal(policy(headers, now, url).expiry, now + 30*day)
    assert.equal(policy(new Headers({'Cache-Control':'max-age=30'}), now, url).expiry, now+30000)
  }
})
test('无期限兜底只用于无凭据获取的合格 CDN 静态图，不能替换显式限制', () => {
  const url='https://cdn/assets/img/sp/bg.png?1796936568'
  const rule = h => policy(new Headers(h),now,url)
  assert.equal(rule({}).expiry,now+1800000)
  assert.equal(rule({'Cache-Control':'public'}).fallback,true)
  for(const h of [{'Cache-Control':'private'},{'Cache-Control':'no-store'},{'Cache-Control':'no-cache'},
    {'Cache-Control':'max-age=0'},{'Cache-Control':'max-age=bad'},{'Cache-Control':'must-revalidate'},
    {Expires:'0'},{Vary:'Cookie'},{Pragma:'no-cache'},{'Content-Range':'bytes 1-2/5'},{'Cache-Control':'s-maxage=12'}]) {
    assert.equal(rule(h).expiry,0)
  }
  assert.equal(rule({'Cache-Control':'max-age=2'}).expiry,now+2000)
  assert.equal(policy(new Headers(),now,'https://other/assets/img/sp/bg.png').expiry,0)
})
test('失效、禁存、格式异常、大小不合规分开统计', () => {
  for (const cc of ['no-store','no-cache','must-revalidate']) {
    assert.equal(age(cc+', max-age=9').reason,'blocked')
  }
  assert.equal(response({Pragma:'no-cache', 'Cache-Control':'max-age=9'}).reason,'blocked')
  assert.equal(age('max-age=0').reason,'expired')
  assert.equal(response({Expires:new Date(now-20000).toUTCString()}).reason,'expired')
  for (const cc of ['','max-age=400oops','max-age=10, max-age=20','s-maxage=50']) {
    assert.equal(age(cc).reason, 'missing')
  }
  assert.equal(skipReason({blob:{size:4*1024*1024}, expiry:now+5000},now),'size')
  assert.equal(skipReason({blob:{size:1}, expiry:now+5000},now),'')
})
