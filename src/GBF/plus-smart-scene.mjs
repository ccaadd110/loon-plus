import {attach} from './plus-scene-controller.mjs'
import {adaptiveBook} from './plus-adaptive-history.mjs'
import {begin,adaptiveWarm,attribute} from './plus-adaptive-warm.mjs'
import {adjust,completed,windowSize} from './plus-adaptive.mjs'
import {capacity,collect} from './plus-observed.mjs'

function visit(name) {
  return {name,prior:new Map(),keys:new Map(),round:begin()}
}
function observe(place,key,row) {
  if (!place.name) return false
  collect(place,key,row)
  return attribute(place,key,row)
}

const limits=s=>s.amount+' 张 · '+(s.units/4)+' MiB'
function forecast(place) {
  const sample=completed(place),{state,round}=place
  if (!sample) {
    if (round.noSlots) return '热图条数已满，不计入调整'
    if (round.noBytes) return '热图空间不足，不计入调整'
    if (round.blocked) return '前台忙，停止本轮预热'
    if (!round.done) return '等待本轮预热完成'
    if (!round.prepared) return '没有新增场景预热，不计入调整'
    return '等待有效使用样本'
  }
  const next=adjust(state,sample)
  if (next.visits) return '含本轮 '+next.visits+' / '+windowSize+' 次 · 暂不调整'
  if (next.amount===state.amount && next.units===state.units) return '含本轮 3 / 3 次 · 预计保持'
  return '下轮预计 '+limits(next)
}

export function summary(place,book) {
  if (!place.name) return ['其他页面沿用常用图预热']
  if (!place.state) return ['自适应预热 · 等待空闲']
  const {round:r,state}=place
  const rate=r.prepared?Math.round(100*r.used/r.prepared)+'%':'—'
  const memory=book.limited()?' · 仅本页':''
  return ['自适应预热 · 已记住 '+place.prior.size+' / '+capacity+' 张'+memory,
    '当前上限 '+limits(state),
    '本轮用到 / 预热 '+r.used+' / '+r.prepared+' · '+rate,
    '本轮含上页提前准备 '+r.advanced+' 张',
    '已在内存 '+r.inMemory+' · 加载中 '+r.loading+' · 无效 '+r.invalid,
    '条数满 '+r.noSlots+' · 空间不足 '+r.noBytes+' · 腾位 '+r.reclaimed,
    '遗漏常用图 '+(r.byCount+r.bySize)+' 张 · 张数 '+r.byCount+' · 容量 '+r.bySize,
    '前台让路 '+r.yields+' 次 · 已结算 '+state.visits+' / '+windowSize+' 次',
    forecast(place)]
}

export function attachSmart(kit,support) {
  attach(kit,support,{limit:capacity,visit,observe,history:adaptiveBook,warm:adaptiveWarm,summary})
}
