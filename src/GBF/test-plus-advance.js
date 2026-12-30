// 以合成图片模拟进入救援、战斗及结算，不进行任何真实游戏操作。
{
  const mode=location.search.slice(1),mock=window.mockPlus
  const base=location.origin+'/assets/img/sp/'
  const url=name=>base+name+'.png'
  const small=url('raid/pre-local-btn'),large=url('cjs/pre-local-sheet'),reward=url('result/pre-local-chest')
  const rescue=url('quest/assist/learned')
  const fresh=url('cjs/pre-new'),slow=url('cjs/pre-late'),denied=url('cjs/pre-blocked')
  const panel=()=>document.getElementById('gbf-cache-beta')?.shadowRoot
  const body=()=>panel()?.querySelector('section.plus .body')?.textContent||''
  const assert=(ok,label)=>{if (!ok) throw Error(label)}
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  let db
  async function wait(test,label) {
    for(let i=0;i<200;i++) {
      if (await test()) return
      await delay(30)
    }
    const lines=body().split('提前就绪并用到').pop()
    throw Error(label+' '+lines.slice(0,270))
  }
  function query(req) {
    return new Promise((ok,no)=>{
      req.onsuccess=()=>ok(req.result)
      req.onerror=()=>no(req.error)
    })
  }
  const get=key=>query(db.transaction('meta').objectStore('meta').get(key))
  async function seed(keys) {
    const canvas=document.createElement('canvas')
    canvas.height=canvas.width=16
    const png=await new Promise(ok=>canvas.toBlob(ok))
    const tx=db.transaction(['meta','pictures','usage'],'readwrite')
    const expiry=Date.now()+7200000
    let bytes=0
    for (const url of keys) {
      const blob=url===large?new Blob([png,new Uint8Array(474*1024)],{type:'image/png'}):png
      tx.objectStore('pictures').put({blob,expiry,page:'previous'},url)
      tx.objectStore('meta').put({url,size:blob.size,expiry,used:Date.now()})
      bytes+=blob.size
    }
    const store=tx.objectStore('usage')
    const total=store.get('total')
    total.onsuccess=()=>{
      const row=total.result||{bytes:0,count:0,hits:0,reused:0,evicted:0}
      row.bytes+=bytes;row.count+=keys.length
      store.put(row,'total')
    }
    store.put([{url:small,score:10}],'gbf-plus-scene-v1:fight')
    if (keys.includes(rescue)) store.put([{url:rescue,score:8}],'gbf-plus-scene-v1:rescue')
    await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error)})
  }
  function use(key) {
    return new Promise((ok,no)=>{
      const image=new Image()
      image.onload=()=>image.currentSrc.startsWith('blob:')?ok():no(Error('未通过 B3 显示'))
      image.onerror=()=>no(Error('解码失败'))
      image.src=key
    })
  }
  function list(key) {
    const items=[{src:key,type:'image'},key,small,location.origin+'/api/blocked',key+'?user=1']
    const result=new window.createjs.LoadQueue().loadManifest(items)
    assert(result===items.length,'清单返回值异常')
  }
  // 模拟恰好在救援图片读库期间快速切页，确保已经发出的那次读取不会白做。
  function switchDuringRead() {
    const proto=IDBObjectStore.prototype,read=proto.get
    let hits=0
    proto.get=function(key) {
      const req=read.apply(this,arguments)
      if (this.name==='pictures' && key===rescue && ++hits===1) {
        location.hash='resultmulti/2'
        window.dispatchEvent(new Event('hashchange'))
      }
      return req
    }
    return ()=>{proto.get=read;return hits}
  }
  async function local() {
    await wait(()=>body().includes('大动画 0 / 1'),'大图没有提前准备')
    assert(body().includes('下一场景 0 / 1'),'救援未提前准备战斗素材')
    await seed([reward,rescue])
    location.hash='raid_multi/123'
    await delay(200)
    const attack=document.createElement('button')
    attack.className='btn-attack-start'
    attack.textContent='test'
    document.body.appendChild(attack)
    const boss=document.createElement('div')
    boss.className='prt-enemy-info'
    boss.innerHTML='<span class="txt-hp-percent">75%</span>'
    document.body.appendChild(boss)
    await Promise.all([use(small),use(large)])
    await wait(()=>body().includes('大动画 1 / 1') && body().includes('下一场景 1 / 1'),'没有确认命中')
    await wait(()=>body().includes('有效 1 场'),'战斗时间未确认')
    await use(small)
    await wait(()=>body().includes('常用小图保护 1 张'),'没有保护常用图')
    await delay(2900)
    assert(!body().includes('下一场景 1 / 2'),'过早读结算图')
    boss.firstChild.textContent='18%'
    await wait(()=>body().includes('下一场景 1 / 2'),'未提前读结算图片')
    const complete=switchDuringRead()
    location.hash='resultmulti/1'
    await delay(60)
    await use(reward)
    await wait(()=>body().includes('下一场景 2 / 2'),'未使用结算图片')
    await wait(()=>body().includes('下一场景 2 / 3'),'结算未提前准备救援')
    location.hash='quest/assist'
    await wait(()=>body().includes('已在内存 1'),'救援重新读取了已热素材')
    await use(rescue)
    await wait(()=>body().includes('下一场景 3 / 3'),'救援未使用结算时预热的图')
    assert(complete()===1,'快速切页重复读取救援图片')
    assert(!mock.checks&&!mock.fetches,'本机预热出现网络流量')
  }
  async function blocked() {
    list(denied)
    await delay(450)
    const count=mode==='planOff'?0:1
    assert(mock.checks===count && mock.fetches===0,'关闭或蜂窝时发生预取')
    assert(!await get(denied),'写入不应保存的图片')
  }
  async function cancel() {
    list(denied)
    await wait(()=>mock.fetches===1,'未开始预取')
    if (mode==='planSleep') hide(true)
    else location.hash='mypage'
    await wait(()=>mock.cancelled===1,'切页或后台未中止')
    assert(!await get(denied),'取消之后仍写入')
  }
  function hide(value) {
    Object.defineProperty(document,'hidden',{value,configurable:true})
    document.dispatchEvent(new Event('visibilitychange'))
  }
  async function budget() {
    const keys=Array.from({length:6},(_,i)=>url('raid/pre-cap'+i))
    new window.createjs.LoadQueue().loadManifest(keys)
    await wait(async()=>!!await get(keys[3]),'未完成第四张')
    hide(true)
    hide(false)
    list(keys[4])
    await delay(450)
    assert(mock.fetches===4 && mock.checks===4,'后台恢复后预算被重置')
  }
  async function wifi() {
    list(fresh);list(fresh)
    await wait(async()=>!!await get(fresh),'没有写入 Wi-Fi 图片')
    await use(fresh)
    await wait(()=>body().includes('Wi-Fi 新图 1 / 1'),'同页未复用')
    assert(mock.fetches===1 && mock.checks===1,'重复请求')
  }
  async function late() {
    list(slow)
    await wait(()=>mock.fetches===1,'预取未开始')
    await Promise.all([use(slow),use(slow)])
    await wait(()=>body().includes('合并使用 1 次'),'前台没有合并预取')
    assert(body().includes('Wi-Fi 新图 0 / 1'),'迟到的预取误计为提前')
  }
  async function reuse() {
    list(fresh);list(slow)
    await delay(400)
    await Promise.all([use(fresh),use(slow)])
    assert(mock.fetches===0 && mock.checks===0,'有旧图时仍向外取图')
    assert((await get(large)).size>262144,'升级丢失大图')
  }
  async function run() {
    const out=document.getElementById('result')
    try {
      await wait(async()=>document.readyState!=='loading' &&
        (await indexedDB.databases()).some(v=>v.name==='gbf-images-beta-v2'),'图库未就绪')
      db=await query(indexedDB.open('gbf-images-beta-v2'))
      window.dispatchEvent(new Event('load'))
      if (mode==='planSeed') await seed([small,large])
      else {
        await wait(()=>panel()?.querySelector('.plus-entry'),'面板入口')
        panel().querySelector('button').click()
        panel().querySelector('.plus-entry').click()
        const marker=mode==='planBack'?'自适应预热':'Wi-Fi 预取'
        await wait(()=>body().includes(marker),'增强未启动')
        const play={planLocal:local,planOff:blocked,planNoWifi:blocked,planCancel:cancel,
          planSleep:cancel,planBudget:budget,planBack:reuse,planWifi:wifi,planLate:late,planReuse:reuse}
        await play[mode]()
      }
      assert(!mock.errors.length,mock.errors.join(','))
      out.textContent='PASS'
    } catch (error) {out.textContent='FAIL '+error.message+' '+mock.errors.slice(0,2).join(',')}
    finally {db?.close();await fetch('/done')}
  }
  run()
}
