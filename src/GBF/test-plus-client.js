{
  const mode=location.search.slice(1)
  const mock=window.mockPlus, battleDB='gbf-plus-battles-v1', assetDB='gbf-plus-resources-v1'
  const original='gbf-images-beta-v2', result='/resultmulti/content/index/11111111111?token=PRIVATE_TEST'
  const shown=()=>document.getElementById('gbf-cache-beta')?.shadowRoot
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const assert=(ok,why)=>{if(!ok)throw Error(why)}
  function query(req) {
    return new Promise((resolve,reject)=>{
      req.onsuccess=()=>resolve(req.result)
      req.onerror=()=>reject(req.error)
    })
  }
  async function waitFor(check,desc) {
    for(let i=0;i<(mode==='archive'?450:180);i++){
      if (await check()) return
      await delay(23)
    }
    throw Error('timeout '+desc+' '+(shown()?.querySelector('section.plus .body')?.textContent || '—').slice(0,165))
  }
  async function rows(db,table) {
    const conn=await query(indexedDB.open(db))
    try{return await query(conn.transaction(table).objectStore(table).getAll())}
    finally{conn.close()}
  }
  async function hasDB(name) {
    return (await indexedDB.databases()).some(v=>v.name===name)
  }
  async function image() {
    const img=new Image()
    const path=location.origin+'/assets/img/sp/old.png'
    const job=new Promise((ok,fail)=>{
      img.onload=()=>ok(img.naturalWidth)
      img.onerror=()=>fail(Error('IMG'))
    })
    img.src=path
    assert(await job===2,'尺寸')
    await waitFor(async()=>(await rows(original,'pictures')).length===1,'旧图片')
    if(mode!=='before') return
    const db=await query(indexedDB.open(original))
    const meta=await query(db.transaction('meta').objectStore('meta').get(path))
    assert(!!meta,'meta')
    const store=db.transaction('meta','readwrite').objectStore('meta')
    await query(store.put({...meta,heat:5}))
    db.close()
  }
  function xhr(path,kind='json') {
    return new Promise((resolve,reject)=>{
      const r=new XMLHttpRequest()
      r.open('GET',path)
      r.responseType=kind
      r.onerror=()=>reject(Error('XHR '+kind))
      r.onload=()=>resolve(r.response)
      r.send()
    })
  }
  function openPlus() {
    const shadow=shown()
    shadow.querySelector('button').click()
    assert(!shadow.querySelector('section').hidden,'浮标打开')
    shadow.querySelector('.plus-entry').click()
    const section=shadow.querySelector('section.plus')
    assert(!section.hidden,'增强面板')
    return section
  }
  function click(section,label) {
    const target=[...section.querySelectorAll('button')].find(b=>b.textContent===label)
    assert(!!target,'按钮 '+label)
    target.click()
  }
  function includes(section,value) {return section.textContent.includes(value)}
  async function openTab(s,tab,label) {
    click(s,tab)
    await waitFor(()=>includes(s,label),label)
    assert(s.scrollWidth<=s.clientWidth+1,'面板水平溢出')
  }
  async function defaults() {
    const data=await xhr(result)
    assert(data.profile.nickname==='PRIVATE_TEST','XHR 原文')
    assert(!await hasDB(battleDB),'默认关闭不建战绩库')
    const s=openPlus()
    await openTab(s,'战绩','战斗与掉落统计已关闭')
    await openTab(s,'地图','肉鸽地图辅助已关闭')
    await openTab(s,'资源','语音与音效')
    await waitFor(()=>shown().textContent.includes('本地预热 1 张'),'预热')
    await image()
    const a=await fetch(mock.sound)
    const [b,duplicate]=await Promise.all([fetch(mock.zh),fetch(mock.zh)])
    assert(await duplicate.text()==='abc,def','译文并发读取')
    assert((await a.arrayBuffer()).byteLength===4 && (await b.text())==='abc,def','首次使用')
    await waitFor(async()=>(await rows(assetDB,'files')).length===2,'资源库')
    assert(mock.calls===2,'资源首次')
    assert(await (await fetch(mock.zh)).text()==='abc,def' && mock.calls===2,'译文热缓存')
    const bytes=await (await fetch(mock.sound)).arrayBuffer()
    assert(bytes.byteLength===4 && mock.calls===2,'资源复用')
    await fetch(mock.sound,{headers:{Range:'bytes=1-'}})
    assert(mock.calls===3,'跳过 Range')
  }
  async function late() {
    const shadow=shown()
    shadow.querySelector('button').click()
    const info=()=>shadow.querySelector('section div').textContent
    await waitFor(()=>info().includes('就绪'),'图库延迟')
    await waitFor(()=>info().includes('1 / 1 / 0 / 0'),'旧背景图加载 '+info().split('样式表').pop().slice(0,60))
    const sheet=[...document.styleSheets].find(s=>s.href?.endsWith('/css/common/index.css'))
    const css=sheet?.cssRules[0]?.style.getPropertyValue('background-image')
    assert(css?.includes('blob:'),'CSS 未替换 '+css)
    const probe=document.createElement('div')
    probe.className='unused'
    document.body.append(probe)
    assert(getComputedStyle(probe).backgroundImage.includes('blob:'),'实际显示未命中')
  }
  async function record() {
    assert(await (await fetch(mock.zh)).text()==='abc,def','旧译文')
    assert(mock.calls===0,'跨页复用')
    const audio=await xhr(mock.sound,'arraybuffer')
    assert(audio.byteLength===4 && new Uint8Array(audio)[2]===5,'热音效')
    await delay(1000)
    const jobs=[xhr(result),fetch(result).then(r=>r.json())]
    const responses=await Promise.all(jobs)
    assert(responses.every(v=>v.profile.nickname==='PRIVATE_TEST'),'原始响应')
    await waitFor(async()=>(await rows(battleDB,'runs')).length===1,'结算')
    const saved=await rows(battleDB,'runs')
    assert(saved[0].duration>0,'观测时长')
    assert(!/PRIVATE_TEST|11111111111|token|http/.test(JSON.stringify(saved)),'本地隐私')
    const s=openPlus()
    await openTab(s,'战绩','重复 1')
    assert(includes(s,'可计时 1 场'),'结算汇总')
    await openTab(s,'掉落','金条2 件 · 100.000%')
    assert(includes(s,'刻之流砂1 件'),'流砂')
    await openTab(s,'地图','等待游戏载入地图')
    await xhr('/arcarum3/dungeon/content/index/0')
    await waitFor(()=>s.querySelector('svg'),'地图')
    const select=s.querySelector('select')
    select.value='4'
    select.dispatchEvent(new Event('change'))
    await waitFor(()=>includes(s,'最少 2 步'),'路线')
    await fetch('/rest/arcarum3/dungeon/move_node')
    await waitFor(()=>includes(s,'最少 1 步'),'更新')
    await fetch('/rest/arcarum3/dungeon/retire_dungeon')
    await waitFor(()=>!s.querySelector('svg'),'撤退')
    click(s,'返回')
    assert(s.hidden && !shown().querySelector('section').hidden,'返回')
  }
  async function warm() {
    await xhr(result)
    const s=openPlus()
    await openTab(s,'战绩','重复 1')
    assert(includes(s,'本页新增 0'),'防重记')
    await openTab(s,'按月','上一期')
    await waitFor(()=>includes(s,'可计时 1 场'),'跨页按月')
    assert((await rows(battleDB,'runs')).length===1,'仅一场')
  }
  async function off() {
    assert(!shown(),'隐藏面板')
    await xhr(result)
    await fetch(mock.sound)
    await fetch(mock.zh)
    assert(mock.calls===2,'关闭后不取增强缓存')
    assert(!document.getElementById('gbf-zh-295'),'汉化开关')
    assert((await rows(battleDB,'runs')).length===1,'关闭后历史保留')
    await image()
  }
  async function clear() {
    const s=openPlus()
    await openTab(s,'战绩','清空战绩和掉落')
    window.confirm=()=>false
    click(s,'清空战绩和掉落')
    assert((await rows(battleDB,'runs')).length===1,'取消清除')
    window.confirm=()=>true
    click(s,'清空战绩和掉落')
    await waitFor(async()=>(await rows(battleDB,'runs')).length===0,'战绩清空')
    assert((await rows(assetDB,'files')).length===2,'不伤其他库')
    await openTab(s,'资源','清除语音、音效和译文缓存')
    click(s,'清除语音、音效和译文缓存')
    await waitFor(async()=>(await rows(assetDB,'files')).length===0,'资源清空')
    await image()
  }
  async function seed() {
    const db=await query(indexedDB.open(battleDB))
    const batch=db.transaction('runs','readwrite')
    const runs=batch.objectStore('runs')
    const now=Date.now()-10
    const sample={mode:'单人',quest:'1',name:'上限测试',duration:42000,items:null}
    const add=(key,at)=>runs.add({...sample,key,at,recent:-at})
    add('old',now-181*86400000)
    for(let i=0;i<20001;i++) add('key'+i,now)
    await new Promise((ok,fail)=>{batch.oncomplete=ok;batch.onabort=()=>fail(batch.error)})
    db.close()
  }
  async function archive() {
    await seed()
    const s=openPlus()
    await openTab(s,'战绩','累计观测耗时')
    click(s,'累计')
    await waitFor(()=>includes(s,'近 180 天') && includes(s,'20000 场'),'保留 2 万场')
    assert(includes(s,'85.7 场'),'效率')
    assert(!includes(s,'未识别副本'),'不混入其他副本')
    const db=await query(indexedDB.open(battleDB))
    const table=()=>db.transaction('runs').objectStore('runs')
    assert(await query(table().count())===20000,'数量上限')
    assert(await query(table().get('old'))===undefined,'过期记录')
    db.close()
  }
  async function limited() {
    assert(await (await fetch(mock.zh)).text()==='abc,def','存储失败正常取译文')
    await image()
    const s=openPlus()
    await openTab(s,'资源','没有读到资源库')
    await openTab(s,'战绩','暂时无法读取')
    await openTab(s,'地图','等待游戏载入地图')
  }
  // 只模拟约定的回调顺序，不加载任何第三方脚本或外部词典。
  function simulateTranslation() {
    const tag=document.createElement('script')
    tag.id='gbf-zh-295'
    document.getElementById(tag.id).replaceWith(tag)
    const proto=XMLHttpRequest.prototype,send=proto.send
    window.BLHXFY=true
    window.blhxfy={}
    proto.send=function(...args){
      const state={}
      state.sent=performance.now()
      state.onload=this.onload,this.onload=async e=>{
        const res=await fetch(mock.zh)
        assert(await res.text()==='abc,def','模拟词典')
        state.onload.call(this,e)
      }
      return Reflect.apply(send,this,args)
    }
    tag.dispatchEvent(new Event('load'))
  }
  async function metrics() {
    simulateTranslation()
    const dock=shown().querySelector('button.dock')
    await (await fetch('/probe/slow')).text()
    await waitFor(()=>dock.dataset.alert==='2','红色慢请求提示')
    assert(await xhr('/probe/fast','text')==='ok','原回调数据')
    await (await fetch('/probe/quick')).text()
    await waitFor(()=>dock.dataset.alert==='2'&&dock.textContent.endsWith('ms'),'快请求后仍保留警告')
    assert(dock.getBoundingClientRect().width===44,'不加宽浮窗')
    let report=''
    Object.defineProperty(navigator,'clipboard',{value:{writeText(text){report=text}}})
    dock.click()
    click(shown(),'复制全部')
    assert(report.includes('汉化 XHR 交回 1 次'),'汉化回调未计时')
    assert(report.includes('首段同步 1 次'),'汉化同步段未接入 '+report.split('汉化 XHR 交回').pop().slice(0,205))
    const overlap=report.match(/译文请求重叠 · 均.慢 ([0-9]+) ms/)
    assert(Number(overlap?.[1])>=50,'未计入延迟的模拟词典')
    assert(!/quest[.]csv|lacia=|probe[/]/.test(report),'诊断不应包含资源名')
  }
  async function verify(){
    const resultNode=document.getElementById('result')
    try {
      await waitFor(async()=>document.readyState!=='loading' && await hasDB(original),'B3 打开')
      window.dispatchEvent(new Event('load'))
      await delay(300)
      assert(!('__gbfPlus16' in window),'临时对象未释放')
      if (mode!=='off') await waitFor(()=>shown()?.querySelector('button'),'浮标')
      const check={before:image,default:defaults,metrics,late,record,warm,off,rollback:image,clear,archive,limited}
      await window.checkDock(mode,shown(),assert)
      await check[mode]()
      assert(!mock.errors.length,mock.errors.join(' '))
      resultNode.textContent='PASS'
    } catch(error) {
      resultNode.textContent='FAIL '+error.message+' '+mock.errors.slice(0,2).join(' ')
    } finally {await fetch('/done')}
  }
  verify()
}
