// 每轮只用当时的上限和几项合计数。三轮结算后清零，不记录单次访问的时间或顺序。
export const stepBytes=262144,windowSize=3
const minAmount=4,maxAmount=48,minUnits=2,maxUnits=12,step=4
const defaults={amount:12,units:4}
const reset={visits:0,prepared:0,used:0,byCount:0,bySize:0}
const desired=0.8,low=0.5,minExtra=3

export const quota=state=>state.units*stepBytes
const inRange=(value,min,max)=>Number.isInteger(value) && value>=min && value<=max

function validSettings(state) {
  return state && inRange(state.amount,minAmount,maxAmount) && state.amount%step===0 &&
    inRange(state.units,minUnits,maxUnits)
}
function validWindow(s) {
  if (!inRange(s.visits,0,windowSize-1)) return false
  return inRange(s.prepared,s.visits,s.amount*s.visits) && inRange(s.used,0,s.prepared) &&
    inRange(s.byCount,0,128*s.visits) && inRange(s.bySize,0,128*s.visits)
}
export function tuning(state) {
  if (!validSettings(state)) return {...defaults,...reset}
  const {amount,units,visits,prepared,used,byCount,bySize}=state
  if (!validWindow(state)) return {amount,units,...reset}
  return {amount,units,visits,prepared,used,byCount,bySize}
}

function decide(s) {
  let {amount,units}=s
  const rate=s.used/s.prepared
  if (rate<=low) {
    amount=Math.max(minAmount,amount-step)
    units=Math.max(minUnits,units-1)
  } else if (rate>=desired && s.byCount+s.bySize>=minExtra*windowSize) {
    if (s.byCount>=windowSize) amount=Math.min(maxAmount,amount+step)
    if (s.bySize>=windowSize) units=Math.min(maxUnits,units+1)
  }
  return {amount,units,...reset}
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
