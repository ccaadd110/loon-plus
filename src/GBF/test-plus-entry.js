// 只访问回环测试页，图标请求由合成响应接管。
{
  const out=document.getElementById('result'),mock=window.mockPlus
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const panel=()=>document.getElementById('gbf-cache-beta')?.shadowRoot
  const body=()=>panel()?.querySelector('section.plus .body')?.textContent||''
  const check=(ok,msg)=>{if(!ok)throw Error(msg)}
  async function wait(fn) {
    for(let i=0;i<160;i++){
      if(fn())return
      await sleep(35)
    }
    throw Error(String(fn)+'|'+mock.errors.join(',')+'|'+rows.length+'|'+rows.at(-1)?.slice(51)+'|'+body().match(/本机诊断.{0,40}/))
  }
  const rows=[]
  mock.preflight=(url,options)=>{
    if(url!=='/favicon.ico')return
    const value=options.headers['X-GBF-Metrics']
    if(value) rows.push(value.split(',').map(Number))
    const headers={'X-GBF-Plus':'entry-v5'}
    return Promise.resolve(new Response(value?'saved':'ready',{headers}))
  }
  async function run() {
    await wait(()=>panel()?.querySelector('.plus-entry'))
    panel().querySelector('button').click()
    panel().querySelector('.plus-entry').click()
    await wait(()=>body().includes('本机诊断 · 待命'))
    await sleep(60)
    const end=performance.now()+120
    while(performance.now()<end) {} // 仅本地合成测试，模拟主线程停顿
    const img=new Image()
    img.src=location.origin+'/assets/img/sp/probe.png?v='+Date.now()
    await Promise.all([fetch('/probe/game').then(res=>res.text()),img.decode().catch(()=>{})])
    await wait(()=>img.complete && img.naturalWidth)
    await sleep(180)
    const el=document.createElement('button')
    el.className='btn-attack-start'
    el.textContent='attack'
    document.body.appendChild(el)
    await wait(()=>body().includes('本机诊断 · 已存入 Loon'))
    check(rows.length===1,'重复发送')
    const [row]=rows
    check(row.length===116 && row.every(Number.isInteger),'格式错误')
    check(row[0]>100 && row[1]>=1 && row[8]>=1 && row[13]>=1,'进场统计错误 '+row.join(','))
    check(row[87]>=60&&row[87]<30000&&row[88]>0,'唤醒延迟 '+row.slice(87))
    check(row[78]===30000&&row[80]===30000,'缺测汉化')
    check(!!sessionStorage.getItem('gbf-plus-hop-v1'),'未留临时标记')
    verify(row)
    await cycle(row)
  }
  function verify(row) {
    check(row[25]===1&&row[26]>=row[0]&&row[29]<30000&&row[33]>=row[29]&&row[33]<30000&&row[75]<30000,'首接口 '+row.slice(25,35))
    check(row[77]===Math.round(row[29]-row[75])||Math.abs(row[77]-row[29]+row[75])===1,'文档计时')
  }
  async function cycle(row) {
    const request=path=>fetch(path).then(r=>r.text())
    await request('/raid/normal_attack_result.json')
    await request('/raid/ability_result.json')
    await sleep(10200)
    check(rows.some(r=>r[51]===10000&&r[55]===1&&r[58]===1),'追踪窗口 '+rows.at(-1).slice(51))
    location.hash='#result_multi/11'
    await sleep(120)
    await request('/result_multi/index')
    await wait(()=>rows.at(-1)[61]===1)
    location.hash='#quest/assist'
    await sleep(120)
    await request('/quest/assist')
    await wait(()=>rows.at(-1)[64]===1)
    check(rows.every(r=>r[22]===row[22]&&r[23]===row[23]),'误新增场次')
    check(rows.at(-1)[67]<30000&&rows.at(-1)[68]<30000,'缺结算或救援')
    check(mock.errors.length===0,mock.errors.join(' '))
  }
  async function hop() {
    await fetch('/result_multi/index').then(r=>r.text())
    await wait(()=>rows.length===1)
    check(rows[0].length===8&&rows[0].slice(0,5).join(',')==='51,45,3,3,1','结算关联')
    location.hash='#quest/assist'
    await sleep(100)
    await fetch('/quest/assist').then(r=>r.text())
    await wait(()=>rows.length===2)
    check(rows[1].slice(0,5).join(',')==='51,45,4,4,1','救援关联')
    check(sessionStorage.getItem('gbf-plus-hop-v1')===null,'救援完成后残留')
  }
  async function quick() {
    await wait(()=>panel()?.querySelector('.plus-entry'))
    await fetch('/resultmulti/content/index/123').then(r=>r.text())
    await wait(()=>rows.length===1)
    await fetch('/resultmulti/content/index/123').then(r=>r.text())
    await sleep(150)
    check(rows.length===1&&rows[0].length===10&&rows[0][8]===1,'快速结算重复或缺失')
    check(!sessionStorage.getItem('gbf-plus-hop-v1'),'快速结算不应创建跨页标记')
    location.hash='#quest/assist'
    await sleep(100)
    await fetch('/resultmulti/content/index/456').then(r=>r.text())
    await sleep(60)
    location.hash='#result_multi/456'
    await wait(()=>rows.length===2)
    check(rows[1][8]===2&&rows[1][9]>0&&rows[1][4]===0,'提前完成未补记')
    await fetch('/resultmulti/content/index/456').then(r=>r.text())
    await sleep(150)
    check(rows.length===2,'重复补记')
  }
  const start=location.search==='?quick'?quick:location.search==='?hop'?hop:run
  start().then(()=>{out.textContent='PASS'},e=>{out.textContent='FAIL '+e.message}).finally(()=>fetch('/done'))
}
