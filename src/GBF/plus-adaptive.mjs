// 每轮只用当时的上限和几项合计数。三轮结算后清零，不记录单次访问的时间或顺序。
export const stepBytes=262144,windowSize=3
const minAmount=4,maxAmount=48,minUnits=2,maxUnits=12,step=4
const defaults={amount:12,units:4}
const reset={visits:0,prepared:0,used:0,byCount:0,bySize:0}
const desired=0.8,low=0.5,minExtra=3

export const quota=state=>state.units*stepBytes
const inRange=(value,min,max)=>Number.isInteger(value) && value>=min && value<=max

function validSettings(state,limit) {
  return state && inRange(state.amount,minAmount,limit) && state.amount%step===0 &&
    inRange(state.units,minUnits,maxUnits)
}
function validWindow(s) {
  if (!inRange(s.visits,0,windowSize-1)) return false
  return inRange(s.prepared,s.visits,s.amount*s.visits) && inRange(s.used,0,s.prepared) &&
    inRange(s.byCount,0,128*s.visits) && inRange(s.bySize,0,128*s.visits)
}
const combatMax=128
export function tuning(state,name) {
  const fight=name==='fight',combat=fight?{combat:1}:{}
  const fresh=fight?{amount:24,units:4}:defaults
  if (!validSettings(state,fight?combatMax:maxAmount)) return {...fresh,...combat,...reset}
  if (fight && state.combat!==1) return {...combat,amount:Math.max(24,state.amount),units:state.units,...reset}
  const {amount,units,visits,prepared,used,byCount,bySize}=state
  if (!validWindow(state)) return {amount,units,...combat,...reset}
  return {amount,units,visits,prepared,used,byCount,bySize,...combat}
}

// 战斗持续高复用且因条数遗漏明显时加两档，低复用时即使遗漏多也缩减一档。
function combatStep(s) {
  if(!s.combat||s.used*4<s.prepared*3)return step
  if(s.amount>=96&&s.used*10>=s.prepared*9)return step*2
  if(s.byCount<Math.max(windowSize*minExtra,s.prepared/2))return step
  return step*2
}
function combatRate(s,rate,miss) {
  if(rate<0.3&&s.amount>=24)return -1
  if(rate>=0.6&&miss>=Math.max(minExtra*windowSize,s.prepared/2))return 1
}
function direction(s) {
  const rate=s.used/s.prepared,miss=s.byCount+s.bySize
  const decision=s.combat?combatRate(s,rate,miss):undefined
  if(decision)return decision
  if (miss>=minExtra*windowSize && miss>s.prepared) return rate>=low?1:0
  if (rate<=low) return -1
  return rate>=desired && miss>=minExtra*windowSize?1:0
}

function ceiling(s) {
  if(!s.combat)return maxAmount
  if(s.used*10>=s.prepared*9&&s.byCount>=windowSize*minExtra)return combatMax
  return Math.max(96,s.amount)
}
function decide(s) {
  let {amount,units}=s
  const change=direction(s)
  if (change<0) {
    amount=Math.max(minAmount,amount-step)
    units=Math.max(minUnits,units-1)
  } else if (change>0) {
    if (s.byCount>=windowSize) amount=Math.min(ceiling(s),amount+combatStep(s))
    if (s.bySize>=windowSize) units=Math.min(maxUnits,units+1)
  }
  return {...s,amount,units,...reset}
}

export function adjust(state,sample) {
  if (!sample || sample.amount!==state.amount || sample.units!==state.units) return state
  if (!inRange(sample.prepared,1,state.amount) || !inRange(sample.used,0,sample.prepared)) return state
  const sum={...state,visits:state.visits+1}
  for (const key of ['prepared','used','byCount','bySize']) sum[key]+=sample[key]
  return sum.visits===windowSize?decide(sum):sum
}

export function completed(place) {
  const {round,state}=place
  if (!place.name || !state || !round.done || round.blocked || !round.prepared || !place.keys.size) return null
  const {amount,units}=state
  const {prepared,used,byCount,bySize}=round
  return {amount,units,prepared,used,byCount,bySize}
}
