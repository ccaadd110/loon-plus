// Bilibili 去广告 Plus 0.2.0。只读指定的 protobuf 字段，不转换视频和评论 ID。
(function () {
  'use strict'
  const limit = 5 * 1024 * 1024
  const drop = Symbol('ad')
  const address = /^https:\/\/(?:grpc\.biliapi\.net|app\.bilibili\.com)\/bilibili\.(app\.view(?:unite)?\.v1\.View\/(?:View|RelatesFeed)|main\.community\.reply\.v1\.Reply\/MainList)(?:\?.*)?$/
  let remaining = 80000

  // 仅解析长度和字段标签。值可能是 64 位整数，只跳过，不做数值转换。
  function number(bytes, cursor) {
    let value = 0
    for (let shift = 0; shift <= 28 && cursor.i < bytes.length; shift += 7) {
      const byte = bytes[cursor.i++]
      value += (byte & 127) * 2 ** shift
      if (byte < 128 && value <= 0xffffffff) return value
    }
    throw Error('varint')
  }

  function skipInt(bytes, cursor) {
    for (let n = 0; n < 10 && cursor.i < bytes.length; n++) {
      const byte = bytes[cursor.i++]
      if (n === 9 && byte > 1) break
      if (byte < 128) return
    }
    throw Error('int')
  }

  function field(bytes, cursor) {
    if (--remaining < 0) throw Error('budget')
    const start = cursor.i
    const tag = number(bytes, cursor)
    const id = tag >>> 3
    const wire = tag & 7
    const prefix = cursor.i
    if (!id) throw Error('field')
    let begin = prefix
    if (wire === 2) {
      const size = number(bytes, cursor)
      begin = cursor.i
      cursor.i += size
    } else if (wire === 0) skipInt(bytes, cursor)
    else if (wire === 1) cursor.i += 8
    else if (wire === 5) cursor.i += 4
    else throw Error('wire')
    if (cursor.i > bytes.length) throw Error('bounds')
    return {start, prefix, id, wire, begin, end: cursor.i}
  }

  function lengthBytes(n) {
    const out = []
    while (n >= 128) {
      out.push((n & 127) | 128)
      n >>>= 7
    }
    return Uint8Array.from(out.concat(n))
  }

  function join(parts) {
    const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let offset = 0
    for (const part of parts) {
      result.set(part, offset)
      offset += part.length
    }
    return result
  }

  // 没有命中原样返回。同一消息内的未知字段、次序和未修改内容逐字节保留。
  function rewrite(bytes, rules) {
    const pos = {i: 0}
    const parts = []
    let start = 0
    while (pos.i < bytes.length) {
      const f = field(bytes, pos)
      const action = rules[f.id]
      if (f.wire !== 2 || !action) continue
      const before = bytes.subarray(f.begin, f.end)
      const after = action(before)
      if (after === before) continue
      parts.push(bytes.subarray(start, f.start))
      if (after !== drop) parts.push(bytes.subarray(f.start, f.prefix), lengthBytes(after.length), after)
      start = f.end
    }
    if (!parts.length) return bytes
    parts.push(bytes.subarray(start))
    return join(parts)
  }

  function relatedCard(bytes) {
    const pos = {i: 0}
    let kind = 0
    let cm = false
    while (pos.i < bytes.length) {
      const f = field(bytes, pos)
      if (f.id === 1 && f.wire === 0) kind = number(bytes, {i: f.begin})
      if (f.id === 6 && f.wire === 2) cm = true
    }
    if (kind === 5 || (!kind && cm)) return drop
    return bytes
  }

  const remove = () => drop
  const child = rules => bytes => rewrite(bytes, rules)
  const relates = child({1: relatedCard})
  // ViewReply.tab → TabModule.introduction → modules → Relates.cards
  const tab = child({1: child({2: child({2: child({22: relates})})})})
  const legacyCard = bytes => {
    let cm = false
    const pos = {i: 0}
    while (pos.i < bytes.length) {
      const f = field(bytes, pos)
      if (f.id === 28 && f.wire === 2 && f.end > f.begin) cm = true
    }
    return cm ? drop : bytes
  }
  const routes = {
    'app.viewunite.v1.View/View': child({5: tab, 7: remove}),
    'app.viewunite.v1.View/RelatesFeed': relates,
    'app.view.v1.View/View': child({10: legacyCard, 30: remove, 31: remove, 41: remove, 48: remove}),
    'app.view.v1.View/RelatesFeed': child({1: legacyCard}),
    'main.community.reply.v1.Reply/MainList': child({11: remove})
  }

  function readFrame(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 5 || bytes.length > limit) return
    const header = new DataView(bytes.buffer, bytes.byteOffset, 5)
    if (bytes[0] > 1 || header.getUint32(1) !== bytes.length - 5) return
    const src = bytes.subarray(5)
    return bytes[0] ? inflate(src) : src
  }

  function inflate(src) {
    if (src[0] !== 31 || src[1] !== 139 || src.length < 18) return
    const size = new DataView(src.buffer, src.byteOffset, src.length).getUint32(src.length - 4, true)
    if (size > limit) return
    const raw = $utils.ungzip(src.slice())
    if (raw.length === size) return raw
  }

  function frame(bytes, edit) {
    const input = readFrame(bytes)
    if (!(input instanceof Uint8Array) || input.length > limit) return
    const output = edit(input)
    if (input === output) return
    const encoded = bytes[0] ? $utils.gzip(output) : output
    if (!(encoded instanceof Uint8Array) || encoded.length > limit) return
    const result = new Uint8Array(5 + encoded.length)
    result[0] = bytes[0]
    new DataView(result.buffer).setUint32(1, encoded.length)
    result.set(encoded, 5)
    return result
  }

  function run() {
    const match = address.exec($request.url)
    if (!match || $request.method !== 'POST' || Number($response.status) !== 200) return
    return frame($response.body, routes[match[1]])
  }

  let body
  try { body = run() } catch (_) { /* 格式变化、解压失败等情况一律放行。 */ }
  $done(body ? {body} : {})
})()
