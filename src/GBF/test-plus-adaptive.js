// 从 1.7 格式的索引开始，每轮重启隔离浏览器。四个场景各用不同的合成图片。
{
  const mode=location.search.slice(1),mock=window.mockPlus,reads=mock.reads
  const labels={fight:'战斗',home:'主页',party:'编成',rescue:'救援'}
  const routes={fight:'raid_multi/11111111111',home:'mypage',party:'party/index/1',rescue:'quest/assist'}
  const base=location.origin+'/assets/img/sp/smart-fixture/'
  const key=(name,n)=>base+name+'-'+n+'.png'
  const index=name=>'gbf-plus-scene-v1:'+name
  const config=name=>'gbf-plus-budget-v1:'+name
  const delay=ms=>new Promise(ok=>setTimeout(ok,ms))
  const fail=label=>{throw Error(label)}
  const assert=(ok,label)=>{if(!ok)fail(label)}
  const panel=()=>document.getElementById('gbf-cache-beta')?.shadowRoot
  const body=()=>panel()?.querySelector('section.plus .body')?.textContent||''
  let db,seed=181
  function query(req) {
    return new Promise((ok,no)=>{
      req.onsuccess=()=>ok(req.result)
      req.onerror=()=>no(req.error)
    })
  }
  const get=k=>query(db.transaction('usage').objectStore('usage').get(k))
  async function until(test,label) {
    for (let i=0;i<160;i++) {
      if (await test()) return
      await delay(25)
    }
    fail(label+' '+body().slice(0,255))
  }
  async function png(side) {
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=side
    const ctx=canvas.getContext('2d'),img=ctx.createImageData(side,side)
    for(let i=0;i<img.data.length;i++) {
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      img.data[i]=i%4===3?255:seed>>>24
    }
    ctx.putImageData(img,0,0)
    return new Promise(ok=>canvas.toBlob(ok,'image/png'))
  }
  async function setup() {
    const samples=[]
    for(const name of Object.keys(labels)) {
      const count=name==='fight'?144:24
      for(let i=0;i<count;i++) samples.push({url:key(name,i),blob:await png(name==='party'?202:4)})
    }
    const tx=db.transaction(['meta','pictures','usage'],'readwrite')
    const now=Date.now(),expiry=now+86400000
    let bytes=0
    for(const {url,blob} of samples) {
      tx.objectStore('pictures').put({blob,expiry,page:'previous'},url)
      tx.objectStore('meta').put({url,size:blob.size,expiry,heat:0,used:now})
      bytes+=blob.size
    }
    const store=tx.objectStore('usage')
    for(const name of Object.keys(labels)){
      store.put(Array.from({length:name==='fight'?40:24},(_,i)=>({url:key(name,i),score:10})),index(name))
    }
    store.put({count:samples.length,bytes,hits:0,reused:0,evicted:0},'total')
    await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error)})
  }
  function image(url) {
    const img=new Image()
    return new Promise((ok,no)=>{
      img.onload=()=>img.currentSrc.startsWith('blob:')?ok():no(Error('未用本地图库'))
      img.onerror=()=>no(Error('图片错误'))
      img.src=url
    })
  }
  async function display(name,n) {
    const urls=Array.from({length:n},(_,i)=>key(name,i))
    for(let i=0;i<n;i+=10) await Promise.all(urls.slice(i,i+10).map(image))
  }
  const states={fight:[28,4],home:[12,4],party:[12,5],rescue:[8,3]}
  async function verifyStored(round) {
    for(const name of Object.keys(states)) {
      const record=await get(config(name))
      const [amount,units]=round>=3?states[name]:[name==='fight'?24:12,4]
      assert(record?.amount===amount && record.units===units,name+' 档位 '+JSON.stringify(record))
      assert(record.visits===round%3,name+' 已结算次数')
      const fields='amount,byCount,bySize,'+(name==='fight'?'combat,':'')+'prepared,units,used,visits'
      assert(Object.keys(record).sort().join()===fields,'只保留合计数和档位')
      assert(Object.values(record).every(Number.isInteger),'不记录地址或文本')
    }
  }
  async function openPanel() {
    await until(()=>panel()?.querySelector('.plus-entry'),'面板入口')
    panel().querySelector('button').click()
    panel().querySelector('.plus-entry').click()
  }
  function count(name) {
    return reads.filter(url=>url.startsWith(base+name+'-')).length
  }
  async function enter(name) {
    if (name!=='fight') location.hash=routes[name]
    await until(()=>body().includes('预热场景 · '+labels[name]) &&
      body().includes('本轮用到 / 预热 0 / ') && count(name)>0 &&
      body().includes('等待有效使用样本'),'就绪 '+name)
    const prepared=count(name)
    if (name==='party') assert(prepared>0 && prepared<12,'按容量限制')
    else {
      const ids=reads.filter(url=>url.startsWith(base+name+'-')).map(url=>url.slice(base.length+name.length+1,-4))
      assert(prepared===(name==='fight'?24:12),name+' 普通图初始上限 '+prepared+' ID '+ids+' '+body().split('自适应预热').pop().slice(0,166))
    }
    return prepared
  }
  async function exercise(name,round) {
    const prepared=await enter(name)
    const needed={fight:36,home:12,party:24,rescue:4}[name]
    await display(name,needed)
    const used=Math.min(needed,prepared),omitted=needed-used
    await until(()=>body().includes('本轮用到 / 预热 '+used+' / '+prepared) &&
      body().includes('遗漏常用图 '+omitted+' 张'),'收益 '+name)
    assert(count(name)===prepared+omitted,'面板和前台读库次数不符 '+name)
    if (round!==3) return
    if (name==='home') assert(body().includes('预计保持'),'完全覆盖不可扩大')
    else assert(body().includes('下轮预计 '+states[name][0]+' 张 · '+states[name][1]/4+' MiB'),'调整预览 '+name)
  }
  async function roundTrip(n) {
    await openPanel()
    for(const name of Object.keys(labels)) await exercise(name,n)
    location.hash='result'
    await until(()=>body().includes('预热场景 · 其他'),'离开救援')
    await verifyStored(n)
  }
  async function off() {
    await delay(300)
    assert(!reads.length,'关闭后仍在预热')
    await verifyStored(3)
    await image(key('fight',0))
    location.hash='result'
    await delay(150)
    await verifyStored(3)
  }
  async function after() {
    await verifyStored(3)
    await openPanel()
    await until(()=>body().includes('本轮用到 / 预热 0 / 28'),'跨刷新自动增加到 28')
    assert(count('fight')===28,'实际预热张数')
    await display('fight',144)
    await until(()=>body().includes('本轮用到 / 预热 28 / 28'),'实际命中')
    assert(count('fight')===144,'重复读图')
    location.hash='result'
    await until(async()=>(await get(index('fight')))?.length===128,'场景索引扩容')
    assert((await get(config('fight'))).visits===1,'下个窗口')
  }
  async function run() {
    const out=document.getElementById('result')
    try {
      await until(async()=>document.readyState!=='loading' &&
        (await indexedDB.databases()).some(v=>v.name==='gbf-images-beta-v2'),'图库就绪')
      db=await query(indexedDB.open('gbf-images-beta-v2'))
      window.dispatchEvent(new Event('load'))
      const stages={adaptSeed:setup,adaptOff:off,adaptCheck:after}
      if (stages[mode]) await stages[mode]()
      else await roundTrip(Number(mode.slice(5)))
      assert(!mock.errors.length,mock.errors.join(','))
      out.textContent='PASS'
    } catch (error) {out.textContent='FAIL '+error.message+' '+mock.errors.slice(0,2).join(',')}
    finally {db?.close();await fetch('/done')}
  }
  run()
}
