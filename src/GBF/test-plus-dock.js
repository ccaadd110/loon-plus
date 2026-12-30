// 只在 test-plus.py 的回环样例中加载。多次启动共用临时浏览器目录。
window.checkDock=async function(mode,root,assert) {
  if (!['default','late','record','limited'].includes(mode)) return
  const tab=root.querySelector('button.dock'),main=root.querySelector('section')
  const plus=root.querySelector('section.plus'),key='gbf-plus-dock-v1'
  const rect=()=>tab.getBoundingClientRect()
  const inside=node=>{
    const b=node.getBoundingClientRect()
    assert(b.left>=0 && b.top>=0 && b.right<=innerWidth && b.bottom<=innerHeight,'面板越界')
    assert(b.width>150 && b.height>60 && node.scrollWidth<=node.clientWidth+1,'面板宽度')
  }
  assert(!!tab && rect().width===44 && rect().height===24,'紧凑入口')
  assert(getComputedStyle(tab).touchAction==='none','拖动不触发滚动')
  assert(document.elementFromPoint(12,18)!==root.host,'空白区域穿透')
  const helpers={root,tab,main,plus,rect,key,inside,assert}
  if (mode==='default') await checkInitial(helpers)
  if (mode==='late') await checkRestored(helpers)
  if (mode==='record') assert(rect().right===innerWidth && rect().top<innerHeight/2,'重置已记住')
  if (mode==='limited') {
    shiftBadge(tab,1,innerHeight)
    assert(rect().left===0 && main.hidden,'无存储仍可移动')
    clickDock(tab)
    inside(main)
    clickDock(tab)
  }
}

function tapPart(tab,type,[x,y,id=1]) {
  tab.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',isPrimary:id===1,
    clientX:x,clientY:y,bubbles:true,cancelable:true,composed:true}))
}
function clickDock(tab) {
  const {left,top}=tab.getBoundingClientRect()
  tapPart(tab,'pointerdown',[left+22,top+12])
  tapPart(tab,'pointerup',[left+24,top+14])
  tab.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1,cancelable:true}))
}
function shiftBadge(tab,x,y) {
  const {left,top}=tab.getBoundingClientRect()
  tapPart(tab,'pointerdown',[left+22,top+12])
  tapPart(tab,'pointermove',[x,y])
  tapPart(tab,'pointermove',[innerWidth,0,2])
  tapPart(tab,'pointerup',[x,y])
  tab.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1,cancelable:true}))
}

async function checkInitial({root,tab,main,plus,rect,key,inside,assert}) {
  assert(tab.textContent==='GBF' && rect().right===innerWidth,'初始位置与空样本')
  assert(!localStorage.getItem(key),'移动前不写入')
  const y=rect().top
  tapPart(tab,'pointerdown',[rect().left-3,y+8])
  tapPart(tab,'pointerup',[rect().left-3,y+8])
  tab.dispatchEvent(new MouseEvent('click',{detail:1}))
  assert(main.hidden,'按钮外触点不展开')
  tapPart(tab,'pointerdown',[rect().left+22,y+12])
  tapPart(tab,'pointermove',[1,innerHeight])
  tapPart(tab,'pointercancel',[1,innerHeight])
  assert(rect().top===y && rect().right===innerWidth && !localStorage.getItem(key),'取消恢复')
  shiftBadge(tab,-40,innerHeight+100)
  assert(main.hidden && plus.hidden && rect().left===0 && rect().bottom===innerHeight-5,'拖动不展开')
  tapPart(tab,'pointerdown',[22,rect().top+12])
  tapPart(tab,'pointerup',[22,rect().top+12])
  assert(!main.hidden,'拖动后首次轻触无 click 也响应')
  tab.dispatchEvent(new MouseEvent('click',{detail:1}))
  assert(!main.hidden,'不重复切换')
  clickDock(tab)
  assert(JSON.stringify({side:'left',ratio:1})===localStorage.getItem(key),'只存边和高度比例')
  clickDock(tab)
  await Promise.resolve()
  assert(tab.getAttribute('aria-expanded')==='true','读取展开状态')
  assert(!main.hidden && main.getBoundingClientRect().bottom<rect().top,'底部向上展开')
  inside(main)
  assert(root.querySelector('.dock-info span').textContent.includes('图 0 · 动 0'),'保留完整统计')
  root.querySelector('.plus-entry').click()
  inside(plus)
  clickDock(tab)
  assert(plus.hidden && main.hidden,'直接收起增强面板')
}

async function checkRestored({root,tab,main,rect,inside,assert}) {
  assert(rect().left===0 && rect().bottom===innerHeight-5,'跨页面保留位置')
  shiftBadge(tab,innerWidth,0)
  clickDock(tab)
  assert(main.getBoundingClientRect().top>rect().bottom,'顶部向下展开')
  inside(main)
  shiftBadge(tab,0,innerHeight/2)
  assert(!main.hidden && rect().left===0,'展开时拖动不收起')
  inside(main)
  window.dispatchEvent(new Event('resize'))
  assert(rect().left===0,'重排保留边')
  root.querySelector('.dock-info button').click()
  assert(rect().right===innerWidth && rect().top<innerHeight/2,'可复位')
  clickDock(tab)
  await Promise.resolve()
  assert(main.hidden && tab.getAttribute('aria-expanded')==='false','复位后轻点正常')
}
