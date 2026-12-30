// 使用同一个临时浏览器配置多次启动，读取发布包的实际界面和 pictures 访问记录。
{
  const mode=location.search.slice(1),mock=window.mockPlus,reads=mock.reads
  const prefix='gbf-plus-scene-v1:'
  const dirs=['raid','mypage','party','quest/assist','ui']
  const [fight,home,party,rescue,shared]=dirs.map(d=>location.origin+'/assets/img/sp/'+d+'/scene.png')
  const panel=()=>document.getElementById('gbf-cache-beta')?.shadowRoot
  const body=()=>panel()?.querySelector('section.plus .body')?.textContent||''
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const assert=(ok,text)=>{if(!ok)throw Error(text)}
  let db
  function query(req) {
    return new Promise((ok,fail)=>{
      req.onsuccess=()=>ok(req.result)
      req.onerror=()=>fail(req.error)
    })
  }
  const store=table=>db.transaction(table).objectStore(table)
  const list=name=>query(store('usage').get(prefix+name))
  async function until(test,stage) {
    for(let i=0;i<160;i++) {
      if (await test()) return
      await delay(25)
    }
    throw Error(stage+' '+body().slice(0,145)+' reads='+reads.map(key=>key.split('/').at(-2)).join())
  }
  function image(url) {
    const img=new Image()
    return new Promise((ok,fail)=>{
      img.onload=()=>img.naturalWidth===2 && img.currentSrc.startsWith('blob:')?ok():fail(Error('图源'))
      img.onerror=()=>fail(Error('图片错误'))
      img.src=url
    })
  }
  function click(name) {
    const button=[...panel().querySelectorAll('button')].find(b=>b.textContent===name)
    assert(!!button,'找不到 '+name)
    button.click()
  }
  async function openPanel() {
    await until(()=>panel()?.querySelector('.plus-entry'),'入口')
    panel().querySelector('button').click()
    panel().querySelector('.plus-entry').click()
    await until(()=>body().includes('本页预热'),'资源面板')
  }
  async function seed() {
    for(const url of [fight,home,party,rescue,shared]) await image(url)
    await until(async()=>await query(store('pictures').count())===5,'初始图库')
    const rows=await query(store('meta').getAll())
    const table=db.transaction('meta','readwrite').objectStore('meta')
    await Promise.all(rows.map(row=>query(table.put({...row,heat:row.url===shared?0:3}))))
  }
  async function copied() {
    let report=''
    Object.defineProperty(navigator,'clipboard',{value:{writeText(text){report=text}}})
    click('返回')
    click('复制全部')
    assert(report.includes('预热来源') && report.includes('免前台读库 1 次'),'复制统计')
    assert(!report.includes('11111111111') && !report.includes('scene.png'),'复制泄露')
    panel().querySelector('.plus-entry').click()
  }
  async function learn() {
    await openPanel()
    await until(()=>body().includes('实际用到 0 / 1'),'战斗初次预热')
    assert(reads.length===1 && reads[0]===fight,'只预热战斗')
    for(let i=0;i<10;i++) await image(fight)
    await until(()=>body().includes('实际用到 1 / 1'),'战斗实际命中')
    assert(reads.length===1,'重复显示额外读库')
    await copied()
    await image(shared)
    location.hash='party/index/1'
    await until(()=>body().includes('编成  0 / 1'),'编成预热')
    assert(reads.length===3 && reads.at(-1)===party,'编成读库顺序')
    await image(party)
    const saved=await list('fight')
    assert(saved?.length===2 && saved.some(item=>item.url===shared),'学习通用目录')
    assert(saved.every(row=>Object.keys(row).sort().join()==='age,lag,recent,score,url'),'索引最小化')
    assert(saved.every(row=>row.age===0 && row.recent===1 && row.score===2 && row.lag>=0 && row.lag<=96),'索引值范围')
    assert(!JSON.stringify(saved).includes('11111111111'),'排除战斗编号')
    location.hash='quest/assist'
    window.dispatchEvent(new Event('hashchange'))
    location.hash='mypage'
    await until(()=>body().includes('主页  0 / 1'),'主页预热')
    assert(!reads.includes(rescue),'切页未取消')
    await image(home)
    window.dispatchEvent(new Event('pagehide'))
    assert((await list('home'))?.length===1,'退出前保存')
    assert((await list('party'))?.length===1,'切页保存')
    assert(!await list('rescue'),'未显示也写入')
    const old=await query(store('meta').get(shared))
    await query(db.transaction('meta','readwrite').objectStore('meta').put({...old,heat:0}))
  }
  async function off() {
    await delay(400)
    assert(!reads.length,'关闭资源增强仍预热')
    const before=JSON.stringify(await list('fight'))
    await image(fight)
    window.dispatchEvent(new Event('pagehide'))
    assert(reads.length===1,'关闭后原图库失效')
    assert(before===JSON.stringify(await list('fight')),'关闭后改动场景记录')
  }
  async function hidden() {
    await until(()=>reads.includes(shared),'关闭浮窗后仍预热')
    assert(!panel(),'悬浮窗开关失效')
    await delay(150)
    const before=reads.length
    await image(shared)
    assert(reads.length===before,'隐藏浮窗后预热失效')
  }
  async function sleep() {
    await openPanel()
    await until(()=>body().includes('战斗  0 / 2'),'战斗学到两张')
    Object.defineProperty(document,'hidden',{value:true,configurable:true})
    document.dispatchEvent(new Event('visibilitychange'))
    location.hash='quest/assist'
    await delay(300)
    assert(!reads.includes(rescue),'后台读图')
    Object.defineProperty(document,'hidden',{value:false})
    document.dispatchEvent(new Event('visibilitychange'))
    await until(()=>body().includes('救援  0 / 1'),'前台恢复')
    const canceled=new Image()
    canceled.src=rescue
    canceled.removeAttribute('src')
    await delay(250)
    click('刷新')
    await delay(100)
    assert(body().includes('免前台读库 0 次'),'取消的图片误计收益')
    await image(rescue)
    await until(()=>body().includes('免前台读库 1 次'),'恢复后成功显示')
    location.hash='result'
    await until(async()=>(await list('rescue'))?.length===1,'恢复后记住救援')
  }
  async function repeat() {
    await openPanel()
    await until(()=>body().includes('战斗  0 / 2'),'刷新后读取已学图片')
    assert(reads.length===2 && reads.includes(shared),'跨页索引')
    await Promise.all([image(fight),image(shared)])
    await until(()=>body().includes('免前台读库 2 次'),'跨页命中')
    assert(reads.length===2,'命中后又读库')
    click('返回')
    click('暂停 B3')
    location.hash='quest/assist'
    await delay(250)
    assert(reads.length===2,'暂停时预热')
    click('继续 B3')
    await until(()=>reads.includes(rescue),'恢复后预热')
    await image(rescue)
    window.confirm=()=>true
    click('存储')
    click('清空 B3')
    await until(async()=>!(await query(store('pictures').count())),'清空图片')
    panel().querySelector('.plus-entry').click()
    await until(()=>body().includes('实际用到 0 / 0'),'清空本页统计')
    for(const name of ['fight','home','rescue','party']) {
      assert(!await list(name),'残余 '+name)
      assert(!await query(store('usage').get('gbf-plus-budget-v1:'+name)),'调整结果未清空')
    }
  }
  async function empty() {
    await openPanel()
    await delay(250)
    assert(!reads.length && body().includes('本地预热 0 张'),'清空后又读图')
    assert(!await list('fight'),'重复清空')
  }
  async function verify() {
    const out=document.getElementById('result')
    try {
      await until(async()=>document.readyState!=='loading' &&
        (await indexedDB.databases()).some(v=>v.name==='gbf-images-beta-v2'),'图库就绪')
      db=await query(indexedDB.open('gbf-images-beta-v2'))
      await delay(80)
      if (mode==='sceneRepeat') {
        await until(()=>reads.includes(shared),'不等待整页 load 也能读到跨页索引')
        assert(document.readyState!=='complete','未隔离整页加载')
      }
      window.dispatchEvent(new Event('load'))
      const stages={sceneSeed:seed,sceneLearn:learn,sceneOff:off,sceneHidden:hidden,sceneSleep:sleep,sceneRepeat:repeat,sceneEmpty:empty}
      await stages[mode]()
      assert(!mock.errors.length,mock.errors.join(','))
      out.textContent='PASS'
    } catch (e) {out.textContent='FAIL '+e.message+' '+mock.errors.slice(0,2).join(',')}
    finally {db?.close();await fetch('/done')}
  }
  verify()
}
