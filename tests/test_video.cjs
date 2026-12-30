'use strict'
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')
const {gzipSync, gunzipSync} = require('node:zlib')
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8')
const scriptFile = 'Scripts/Bilibili-Plus-video.js'
const ruleFile = 'Scripts/Bilibili-Plus-video.conf'
const code = new vm.Script(read(scriptFile))
const local = read(ruleFile).trim().split('\n')
const source = read('Plugins/Bilibili-Plus.lpx')
const remote = source.split('[Script]\n')[1].split('\n[MITM]')[0].trim().split('\n')
const url = 'https://raw.githubusercontent.com/ccaadd110/loon-plus/main/' + scriptFile + '?v=0.3.2'
assert.deepEqual(remote, local.map(s => s.replace(path.basename(scriptFile), url)))
const mainRoutes = remote.filter(s => /enable=\$\{(video|comments)\}/.test(s))
const covers = url => mainRoutes.some(s => new RegExp(s.split(' ~= /')[1].split('/ then ')[0]).test(url))
const bytes = (...ns) => Buffer.from(ns)
const join = (...parts) => Buffer.concat(parts)
const base = 'https://grpc.biliapi.net/bilibili.'
const view = base + 'app.viewunite.v1.View/'
const old = base + 'app.view.v1.View/'
const reply = base + 'main.community.reply.v1.Reply/MainList'
const dm = base + 'community.service.dm.v1.DM/'
const v = n => n < 128 ? bytes(n) : join(bytes((n & 127) | 128), v(n >>> 7))
const bin = (id, b) => join(v(id * 8 + 2), v(b.length), b)
const nested = b => [22, 2, 2, 1, 5].reduce((acc, id) => bin(id, acc), b)

function frame(data, compressed) {
  const buf = compressed ? gzipSync(data) : data
  const head = Buffer.alloc(5)
  head[0] = compressed
  head.writeUInt32BE(buf.length, 1)
  return join(head, buf)
}

let count = 0
function run(url, body, options = {}) {
  let calls = 0
  let answer
  code.runInNewContext({
    Uint8Array, DataView,
    $request: {url, method: options.method || 'POST'},
    $response: {status: options.status || 200, body},
    $done(result) { calls++; answer = result.body },
    $utils: {gzip: gzipSync, ungzip: gunzipSync}
  })
  assert.equal(calls, 1)
  count++
  return answer
}

function expect(url, src, result) {
  assert.ok(covers(url))
  for (const compressed of [0, 1]) {
    const out = run(url, frame(src, compressed))
    assert.equal(out[0], compressed)
    assert.equal(Buffer.from(out).readUInt32BE(1), out.length - 5)
    const data = out.slice(5)
    assert.deepEqual(compressed ? gunzipSync(data) : Buffer.from(data), result)
    assert.equal(run(url, out), undefined)
  }
}

const normal = bin(1, bytes(8, 1, 18, 0))
const ad = bin(1, bytes(8, 5, 50, 0))
const padding = bin(90, Buffer.alloc(111, 1))
const unknown = join(bytes(8), Buffer.alloc(9, 255), bytes(1, 17), Buffer.alloc(8), bytes(29, 1, 2, 3, 4))
const list = join(normal, ad, ad, padding, normal)
const clean = join(normal, padding, normal)
const cm = bin(7, bytes(8, 1))
const comments = join(...[1, 3, 4, 5, 6, 14].map(id => bin(id, unknown)))
expect(reply, join(comments, bin(11, cm)), comments)
expect(view+'RelatesFeed', list, clean)
expect(view+'View', join(cm, nested(list), unknown), join(nested(clean), unknown))
expect(view.replace('grpc.biliapi.net','app.bilibili.com')+'View?x=1', join(cm, unknown), unknown)
const legacyAd = bin(28, cm)
expect(old+'RelatesFeed', join(normal, bin(1, legacyAd)), normal)
expect(old+'View', join(bin(10, legacyAd), ...[30, 31, 41, 48].map(id => bin(id, cm)), unknown), unknown)

for (const url of [dm+'DmView', dm+'DmSegMobile', view+'ViewProgress', view+'View/extra',
  base+'app.playerunite.v1.Player/PlayViewUnite', reply+'More', reply.replace('grpc.', 'fake.')]) {
  assert.ok(!covers(url))
  assert.equal(run(url, frame(join(cm, ad, bin(11, cm)), 0)), undefined)
}
const valid = frame(cm, 0)
for (const bad of [bytes(0), join(valid, valid), frame(join(cm, bytes(0)), 0),
  frame(join(cm, bytes(18, 255)), 0), join(bytes(1), valid.slice(1)),
  frame(join(cm, bytes(8), Buffer.alloc(10, 255)), 0), Buffer.alloc(5242881)]) {
  assert.equal(run(view+'View', bad), undefined)
}
assert.equal(run(view+'View', valid, {status: 401}), undefined)
assert.equal(run(view+'View', valid, {method: 'GET'}), undefined)
console.log('Passed ' + count + ' synthetic script calls')
