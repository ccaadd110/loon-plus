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
    throw Error(body().slice(-250))
  }
  const rows=[]
  mock.preflight=(url,options)=>{
    if(url!=='/favicon.ico')return
    const value=options.headers['X-GBF-Metrics']
    if(value) rows.push(value.split(',').map(Number))
    const headers={'X-GBF-Plus':'entry-v1'}
    return Promise.resolve(new Response(value?'saved':'ready',{headers}))
  }
  async function run() {
    await wait(()=>panel()?.querySelector('.plus-entry'))
    panel().querySelector('button').click()
    panel().querySelector('.plus-entry').click()
    await wait(()=>body().includes('本机诊断 · 待命'))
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
    check(row.length===22 && row.every(Number.isInteger),'格式错误')
    check(row[0]>100 && row[1]>=1 && row[8]>=1 && row[13]>=1,'进场统计错误 '+row.join(','))
    check(mock.errors.length===0,mock.errors.join(' '))
  }
  run().then(()=>{out.textContent='PASS'},e=>{out.textContent='FAIL '+e.message}).finally(()=>fetch('/done'))
}
