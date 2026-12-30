import test from 'node:test'
import assert from 'node:assert/strict'
import {badgeText,loadPoint,savePoint,boxFor,pointAt,locate} from './plus-dock.mjs'

const initial={side:'right',ratio:0.29}
const phone=boxFor({width:320,height:580,offsetTop:0,offsetLeft:0},{})
test('收起仅显示延迟，无有效样本时有入口，长延迟也不挤大按钮',()=>{
  assert.equal('GBF',badgeText('图 0 · 动 0 · —'))
  assert.equal('225ms',badgeText('图 19000 · 动 200 · 225ms'))
  assert.equal('0ms',badgeText('图 0 · 动 1 · 0ms'))
  assert.equal('1.2s',badgeText('图 9 · 动 8 · 1202ms'))
  assert.equal('99s+',badgeText('图 9 · 动 8 · 100100ms'))
})

test('只保存边和纵向比例，拒绝错误或不可用的存储',()=>{
  let key='',saved=''
  const store={getItem:()=>saved,setItem:(k,v)=>{key=k;saved=v}}
  const next={side:'left',ratio:0.625}
  savePoint({...next,other:'private'},store)
  assert.equal('gbf-plus-dock-v1',key)
  assert.deepEqual(next,JSON.parse(saved))
  assert.deepEqual(next,loadPoint(store))
  for (const bad of ['', 'null', '{}', '[1]', 'broken',
    ...['0.6',null,1.1,-1].map(ratio=>JSON.stringify({side:'left',ratio})),
    JSON.stringify({side:'middle',ratio:0.4})]) {
    saved=bad
    assert.deepEqual(initial,loadPoint(store))
  }
  const deny=()=>{throw Error('denied')}
  assert.deepEqual(initial,loadPoint({getItem:deny}))
  assert.doesNotThrow(()=>savePoint(next,{setItem:deny}))
})

test('拖到屏外自动归边，面板在靠底位置向上展开',()=>{
  const left=pointAt(phone,-200,999)
  const right=pointAt(phone,900,-99)
  assert.deepEqual({side:'left',ratio:1},left)
  assert.deepEqual({side:'right',ratio:0},right)
  assert.deepEqual({side:'right',ratio:0.5},pointAt(phone,138,278))
  const a=locate(phone,left), b=locate(phone,right)
  assert.equal(0,a.x)
  assert.equal(276,b.x)
  assert.equal(true,a.above)
  assert.equal(false,b.above)
  assert.ok(a.y+24<=580 && b.y>=0)
  assert.ok(a.room>450 && b.room>450)
})

test('缩放与旋转后按可见视口、横屏安全区和比例重排',()=>{
  const insets={paddingLeft:'44px',paddingTop:'0px',paddingRight:'36px',paddingBottom:'21px'}
  const rect=boxFor({width:760,height:330,offsetTop:80,offsetLeft:30},insets)
  const fixed=locate(rect,{side:'right',ratio:0.5})
  assert.equal(710,fixed.x)
  assert.equal(74,locate(rect,{side:'left',ratio:0}).x)
  assert.ok(fixed.y>=215 && fixed.y<=230)
  for(const side of ['left','right']) for(const ratio of [0,0.1,0.49,0.5,0.9,1]) {
    const pos=locate(rect,{side,ratio})
    assert.ok(pos.x>=74 && pos.x+44<=754)
    assert.ok(pos.y>=80 && pos.y+24<=389)
    assert.ok(pos.room>120)
  }
})
