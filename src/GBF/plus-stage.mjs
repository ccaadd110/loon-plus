const fight = /^#(raid_multi|raid)[/]([1-9][0-9]{0,19})(?=[/?]|$)/
const start = /^[/](?:rest[/])?(raid_multi|multiraid|raid)[/]start[.]json[/]?$/
const finish = /^[/](resultmulti|result)[/]content[/]index[/]([1-9][0-9]{0,19})[/]?$/
const supporter = /(?:^|[#/])quest[/]supporter[/]([1-9][0-9]{0,9})(?:[/]|$)/

export function object(v) {return v!==null && typeof v==='object' && !Array.isArray(v)}

export function numeric(v) {
  if (typeof v!=='string' && !Number.isSafeInteger(v)) return ''
  return /^[1-9][0-9]{0,9}$/.test(v) ? String(v) : ''
}

// 只接受短的游戏文案，不保留 HTML、URL、账号或长数字串。
export function label(v) {
  if (typeof v!=='string' || v.length>56 || /[0-9]{7}|[a-zA-Z0-9]{22}/.test(v)) return ''
  const text=v.trim()
  return /^[一-鿿ぁ-ヿ々ーＡ-Ｚａ-ｚ０-９a-zA-Z0-9 .・【】「」★☆×+＆&()（）！!～~-]+$/.test(text)?text:''
}

export function success(v) {
  if (!object(v) || v.error || v.is_error || v.success===false) return false
  return !['error','failed','fail','defeat','lose','retire'].includes(v.status)
}

function flavor(type) {return type.includes('multi')?'多人':'单人'}

export function route(hash) {
  const match=fight.exec(hash)
  if (match) return {mode:flavor(match[1]),id:match[2]}
}

export function matchBattle(path) {
  const end=finish.exec(path)
  if (end) return {mode:flavor(end[1]),id:end[2]}
  const init=start.exec(path)
  if (init) return {mode:flavor(init[1])}
}

function questCode(data) {
  const path=typeof data.url==='string'?data.url.split('?')[0]:''
  return numeric(data.quest_id) || numeric(data.quest?.id) || supporter.exec(path)?.[1] || ''
}

function stage(data) {
  const name=label(data.quest_name) || label(data.quest?.name) || label(data.boss?.param?.[0]?.name)
  return {quest:questCode(data),name}
}

function raidId(value) {
  if (typeof value!=='string' && !Number.isSafeInteger(value)) return ''
  return /^[1-9][0-9]{0,19}$/.test(value)?String(value):''
}

function compatible(id,fallback) {return !id || !fallback || id===fallback}

export function started(key,body,where) {
  if (!success(body)) return
  const id=raidId(body.raid_id)
  const fallback=where?.mode===key.mode?where.id:undefined
  if (!id && (!fallback || !body.boss)) return
  if (!compatible(id,fallback)) return
  return {mode:key.mode,id:id || fallback,...stage(body)}
}

function validFinish(data,id) {
  if (!success(data) || [true,1,'1'].includes(data.is_retire)) return false
  if ([false,0,'0'].includes(data.is_win)) return false
  if (data.raid_id!=null && raidId(data.raid_id)!==id) return false
  return object(data.rewards) || !!numeric(data.quest_id) || !!label(data.quest_name) || !!numeric(data.quest_type)
}

export function completed(key,body,extract) {
  if (!success(body)) return
  const data=body.option?.result_data
  if (!validFinish(data,key.id)) return
  return {...key,...stage(data),items:extract?extract(data.rewards?.reward_list):null}
}

// 仅保留去重摘要，不存战斗原始编号、账号或 URL。
export async function recordKey(entry) {
  const raw=new TextEncoder().encode('gbf-plus-v1/'+entry.mode+'/'+entry.id)
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',raw))
  return Array.from(bytes.slice(0,16),b=>b.toString(16).padStart(2,'0')).join('')
}
