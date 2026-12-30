// Bilibili 去广告 Plus 0.3.2。只读指定的 protobuf 字段，不转换视频和评论 ID。
(function () {
  'use strict'
  const limit = 5 * 1024 * 1024
  const drop = Symbol('ad')
  const address = /^https:\/\/(?:grpc\.biliapi\.net|app\.bilibili\.com|app\.biliapi\.net|app\.biliapi\.com)(?::443)?\/bilibili\.(app\.(?:viewunite\.v1\.View\/(?:View|RelatesFeed|AIRelateAsync)|view\.v1\.View\/(?:View|RelatesFeed|PlayerRelates))|app\.viewunite\.v1\.View\/ViewProgress|main\.community\.reply\.v1\.Reply\/MainList|app\.dynamic\.v2\.Dynamic\/Dyn(?:All|Video)(?:Personal)?|polymer\.app\.search\.v1\.Search\/SearchAll)(?:\?[^#]*)?$/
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

  // 仅识别经过核对的字段。普通视频、游戏和直播卡片不因类别被删。
  function some(bytes, test) {
    const pos = {i: 0}
    while (pos.i < bytes.length) {
      const f = field(bytes, pos)
      if (test(f)) return true
    }
    return false
  }
  const nested = (b, id, test) => some(b, f =>
    f.id === id && f.wire === 2 && test(b.subarray(f.begin, f.end)))
  const tagged = (b, id, n) => some(b, f =>
    f.id === id && f.wire === 0 && number(b, {i:f.begin}) === n)
  const payload = (b, id) => nested(b, id, value => value.length > 0)
  const remove = () => drop
  const child = rules => bytes => rewrite(bytes, rules)
  const where = test => b => test(b) ? drop : b
  const relatedCard = where(b => tagged(b,1,5) || payload(b,6) || payload(b,11))
  const legacyCard = where(b => payload(b,28))
  const relates = child({1:relatedCard})
  const moduleCards = child({22:relates})
  const tab = child({1:child({2:child({2:moduleCards})})})
  const dynamic = child({1:where(b=>tagged(b,1,15))})
  // 只看置顶项的结构化商品标记或明确商业链接，不按商品名或普通短链删评论。
  function commercialLink(b) {
    if (!b.length || b.length>4096) return false
    const url = String.fromCharCode.apply(null,b)
    return /^https?:\/\/(?:b23\.tv\/(?:cm|mall)(?:\/|[?#]|$)|cm\.bilibili\.com\/ad-showcase-h5\/?#\/goods-select(?:[/?#]|$))/i.test(url)
  }
  const product = b => some(b,f => f.id===1 && f.wire===0 && b[f.begin]!==0)
  const goods = b => nested(b,10,product) || nested(b,4,commercialLink) || nested(b,13,commercialLink)
  const link = b => nested(b,1,commercialLink) || nested(b,2,goods)
  const pin = where(b => nested(b,12,c=>nested(c,5,link)))
  const routes = {
    'app.viewunite.v1.View/View': child({5:tab,7:remove}),
    'app.viewunite.v1.View/RelatesFeed': relates,
    'app.viewunite.v1.View/AIRelateAsync': child({1:remove,2:child({1:moduleCards})}),
    // 仅删除 video_guide.material，保留章节、缩略图、弹幕和互动数据。
    'app.viewunite.v1.View/ViewProgress': child({1:child({1:remove})}),
    'app.view.v1.View/View': child({10:legacyCard,30:remove,31:remove,41:remove,48:remove}),
    'app.view.v1.View/RelatesFeed': child({1:legacyCard}),
    'app.view.v1.View/PlayerRelates': child({1:legacyCard}),
    'main.community.reply.v1.Reply/MainList': child({4:pin,11:remove,14:pin,28:where(b=>tagged(b,1,3))}),
    'app.dynamic.v2.Dynamic/DynAll': child({1:dynamic}),
    'app.dynamic.v2.Dynamic/DynVideo': child({1:dynamic}),
    'app.dynamic.v2.Dynamic/DynAllPersonal': dynamic,
    'app.dynamic.v2.Dynamic/DynVideoPersonal': dynamic,
    'polymer.app.search.v1.Search/SearchAll': child({4:where(b=>payload(b,25))})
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
