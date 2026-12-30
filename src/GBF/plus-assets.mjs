// 只接受游戏实际加载的公共静态素材。不缓存脚本、清单、BGM、签名链接及分段响应。
const day = 86400000
const suffix = /^[?](?:(?:v|ver|version|t|_)=)?[a-f0-9.-]{1,48}$/i
const audioPath = /^[/]assets(?:_en)?[/](?:[0-9]+[/])?sound[/](voice|se)[/][a-z0-9_./-]+[.](mp3|m4a|aac|ogg|wav)$/i
const dictionary = /^[/]blhxfy[/]data[/][a-z0-9_./-]+[.](?:csv|json)$/i
const soundType = /^audio[/](?:mpeg|mp3|mp4|x-m4a|aac|wav|x-wav|ogg)$/i
const textType = /^(?:application[/](?:json|csv|octet-stream)|text[/](?:plain|csv|json))$/i

function publicFile(value,site) {
  if (typeof value !== 'string' || value.length > 512) return
  if (!value.includes('/sound/') && !value.includes('/blhxfy/data/')) return
  let url
  try { url = new URL(value, site) } catch { return }
  if (!url.username && !url.password && !url.hash && url.protocol === 'https:') return url
}

export function classify(value, site, zh) {
  const url=publicFile(value,site)
  if (!url) return
  if (url.origin !== 'https://blhx.danmu9.com') return sound(url,site)
  if (zh && dictionary.test(url.pathname) && /^[?]lacia=[0-9a-f]{6,64}$/i.test(url.search))
    return {key:url.href, kind:'zh'}
}

function sound(url,site) {
  const cdn = site === 'https://gbf.game.mbga.jp'
    ? 'https://prd-game-a-gbf.akamaized.net' : 'https://prd-game-a-granbluefantasy.akamaized.net'
  if (url.origin !== cdn || (url.search && !suffix.test(url.search))) return
  const match = audioPath.exec(url.pathname)
  if (!match || /(?:bgm|music|song|vocal|karaoke|soundtrack|theme_song)/i.test(url.pathname)) return
  return {key:url.href, kind:match[1].toLowerCase()}
}

function ordinaryRequest(init) {
  return (!init.method || init.method==='GET') && init.body==null && !init.integrity &&
    !init.keepalive && (!init.mode || init.mode==='cors') && !init.signal?.aborted
}

export function safeOptions(init) {
  if (!init) return true
  if (!ordinaryRequest(init) || init.credentials==='include') return false
  if (init.cache && init.cache!=='default') return false
  if (init.redirect && init.redirect!=='follow') return false
  return !init.headers || new Headers(init.headers).entries().next().done
}

function forbidden(get) {
  if (get('content-range') || get('set-cookie')) return true
  if (/[*]|cookie|authorization/i.test(get('vary') || '')) return true
  return /no-cache/i.test(get('pragma') || '')
}

export function ttl(get, kind, now) {
  const control = get('cache-control') || ''
  if (/no-store|no-cache|private/i.test(control)) return 0
  if (forbidden(get)) return 0
  const max = /(?:^|,)[ ]*max-age[ ]*=[ ]*"?([0-9]+)/i.exec(control)
  const cap = kind === 'zh' ? day * 7 : day
  const age = Math.max(0, Number(get('age')) || 0) * 1000
  if (max) return Math.min(cap, Number(max[1]) * 1000 - age)
  if (get('expires')) return Math.min(cap, Date.parse(get('expires')) - now)
  return cap
}

export function metadata(item, get) {
  const type = (get('content-type') || '').split(';')[0].trim().toLowerCase()
  const limit = item.kind === 'zh' ? 2 * 1048576 : 3 * 1048576
  if (!(item.kind === 'zh' ? textType : soundType).test(type)) return
  if (Number(get('content-length')) > limit) return
  const now = Date.now(), duration = ttl(get, item.kind, now)
  if (!(duration > 0)) return
  return {...item, limit, type, expiry:now + duration}
}

export function validBlob(row, item) {
  if (!row || row.key !== item.key || row.kind !== item.kind || !(row.expiry > Date.now())) return false
  const limit = (item.kind==='zh'?2:3)*1048576
  if (!(row.blob instanceof Blob) || !row.blob.size || row.blob.size > limit) return false
  return (item.kind === 'zh' ? textType : soundType).test(row.type)
}

// 按近 64 项的历史复用热度挑选，优先于单次浏览的大图。每次最多 12 张 / 1 MiB。
export function candidates(rows, now) {
  return rows.filter(r => r.heat > 0 && r.expiry > now && r.size > 0 && r.size <= 262144)
    .sort((a,b) => b.heat-a.heat || b.used-a.used)
}

export function recentImages(api) {
  return new Promise((ok,fail) => {
    const req = api.db.transaction('meta').objectStore('meta').index('used').openCursor(null,'prev')
    const list = []
    req.onerror = () => fail(req.error)
    req.onsuccess = () => {
      if (!req.result || list.length >= 64 || !api.live()) return ok(list)
      list.push(req.result.value)
      req.result.continue()
    }
  })
}

function ready(api,entry,remaining) {
  return api.valid(entry) && entry.blob.size<=remaining
}

export async function warmImages(api, counters) {
  const stopped=()=>document.hidden || !api.live()
  if (stopped()) return
  const rows=await recentImages(api)
  let size=0, reads=0
  for (const row of candidates(rows,Date.now())) {
    if (stopped() || reads >= 12) break
    if (api.present(row.url) || size+row.size>1048576) continue
    reads++
    const entry=await api.read(row.url)
    if (api.present(row.url) || !ready(api,entry,1048576-size)) continue
    if (stopped()) break
    api.remember(row.url,entry)
    size+=entry.blob.size
    counters.warm++
    counters.warmBytes+=entry.blob.size
  }
}
