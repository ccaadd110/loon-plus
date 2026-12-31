"""隔离浏览器按正式版、两种临时加载顺序、回退正式版验证同一图片库。"""
import pathlib
import os
import subprocess
import sys
import re
import runpy
import tempfile
import threading
from http.server import ThreadingHTTPServer

root = pathlib.Path(__file__).resolve().parent
ctx = runpy.run_path(str(root/'test-cache.py'))
read = lambda path:(root/path).read_text('utf8')
choose,diagnose,respond,modes,fixtures=runpy.run_path(str(root/'release_cases.py'))['helpers']
official,trial=fixtures()
origins = ['https://prd-game-a-gbf.akamaized.net','https://prd-game-a-granbluefantasy.akamaized.net']
panel = 'gbf-cache-beta'
counts = ctx['counts']


def inject(html, plugin, host):
    for rule in plugin.splitlines():
        if not rule.startswith('response if ') or 'response.body.replace' not in rule:
            continue
        if '<link rel="preload"' in rule:
            continue
        target = re.search(r'~= /(.+?)/ then',rule)[1]
        if not re.match(target,host):
            continue
        pattern = re.search(r'body.replace\(/(.+?)/i?, ',rule)[1]
        html = re.sub(pattern,lambda _:rule.split(chr(96))[1],html,count=1)
    return html


def build(phase, origin):
    mob = origin == origins[0]
    host = 'https://gbf.game.mbga.jp/' if mob else 'https://game.granbluefantasy.jp/'
    sheet = '<link type="text/css" rel="stylesheet" href="'+origin+'/assets/123/css/common/index.css">'
    html = '<!doctype html><html><head>'+sheet+'</head>'
    for p in choose(phase,mob,read,trial,official):
        html = inject(html,p,host)
    assert html.count('id="gbf-zh-295"')==1 and html.count('data-gbf-sheet type=')==1
    # 本机测试不加载外部脚本，只检查原汉化片段被准确保留。
    zh = next(s for s in official.splitlines() if 'id="gbf-zh-295"' in s).split(chr(96))[1]
    assert zh in html
    html = html.replace(zh,'</head>').replace(origin,peer)
    # 冻结测试数据的时间，跨过旧版的 30 分钟期限。
    stamp = '2026-12-29T03:00:00Z' if phase == 'cold' else '2026-12-29T04:30:00Z'
    clock = '<script>Date.now=()=>Date.parse("'+stamp+'")</script>'
    html = html.replace('<script>',clock+'<script>'+open_trace+'<script>',1)
    if mob:
        html = html.replace('gbf.game.mbga.jp','127.0.0.1')
    hooks=body.replace('async function test(){',read('test-trial-pool.js')+'\nasync function test(){')
    hooks=diagnose(hooks,phase,mob)
    return (html+hooks.replace('PEER',peer)).encode()


open_trace = r"""
const openStart=performance.now(),realOpen=indexedDB.open.bind(indexedDB);
let openTime='pending';
indexedDB.open=function(...args){
 const req=realOpen(...args);
 indexedDB.open=realOpen;
 const wait=location.search==='?warm'?200:0;
 Object.defineProperty(req,'onsuccess',{set(fn){
   this.addEventListener('success',event=>setTimeout(()=>{
     openTime=Math.round(performance.now()-openStart);
     fn.call(this,event);
   },wait));
 }});
 return req;
};
</script>
"""
body = r"""
<body><p id="result">START</p><img src="/hold"><script>
const phase=location.search.slice(1), base='PEER/assets/img/sp/';
async function until(fn) {
 for(let i=0;i<640;i++){if(fn())return;await new Promise(r=>setTimeout(r,40))}
 throw Error('timeout '+fn);
}
function request(r){
 return new Promise((ok,fail)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error)});
}
async function row(key) {
 const db=await request(indexedDB.open('gbf-images-beta-v2'));
 const result=await request(db.transaction('pictures').objectStore('pictures').get(base+key));
 db.close();
 return result;
}
const coldTime=Date.parse('2026-12-29T03:00:00Z'),day=86400000;
async function seedOldLibrary(){
 const db=await request(indexedDB.open('gbf-images-beta-v2'));
 const tx=db.transaction(['pictures','meta','usage'],'readwrite');
 const pictures=tx.objectStore('pictures'),meta=tx.objectStore('meta'),usage=tx.objectStore('usage');
 const sample=await request(pictures.get(base+'old.png')),size=sample.blob.size;
 if(!sample.fallback||sample.expiry!==coldTime+1800000)throw Error('original lifetime');
 function put(file,expiry,fallback=true){
   const url=base+file;
   pictures.put({...sample,expiry,fallback},url);
   meta.put({url,expiry,size,used:coldTime});
 }
 put('tile-0.png',sample.expiry-8*day);
 put('explicit.png',sample.expiry,false);
 put('beta1.png',coldTime+5000000+7*day);
 for(let i=0;i<2051;i++)put('blank-'+i+'.png?v=9',sample.expiry);
 const totals=await request(usage.get('total'));
 usage.put({...totals,count:2056,bytes:2056*size},'total');
 await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=fail});
 db.close();
}
async function checkLibrary(){
 const db=await request(indexedDB.open('gbf-images-beta-v2'));
 const tx=db.transaction(['pictures','meta','usage']);
 const [items,meta,usage]=await Promise.all(['pictures','meta','usage'].map((name,i)=>
   request(i===2?tx.objectStore(name).get('total'):tx.objectStore(name).getAll())));
 db.close();
 if(usage.count!==2090||items.length!==2090||meta.length!==2090)throw Error('library size');
 if(meta.reduce((sum,r)=>sum+r.size,0)!==usage.bytes)throw Error('wrong bytes');
 for(const [i,r] of meta.entries()){
   if(items[i].expiry!==r.expiry)throw Error('expiry index');
   if(r.url.includes('blank-')&&r.expiry!==coldTime+30*day)throw Error('versioned');
 }
 for(const name of ['old.png','tile-1.png']){
   if((await row(name)).expiry!==coldTime+7*day)throw Error('renewal '+name);
 }
 if((await row('explicit.png')).expiry!==coldTime+1800000)throw Error('explicit');
 if((await row('beta1.png')).expiry!==coldTime+5000000+7*day)throw Error('beta.1');
 if((await row('tile-0.png')).expiry!==Date.now()+7*day)throw Error('expired');
}
async function extra(){
 const holder=document.body.appendChild(document.createElement('div'));
 holder.innerHTML='<img\n loading="eager" src = "'+base+'eager.png"><img crossorigin="anonymous" src="'+base+'anon.png">';
 const range=document.createRange();
 range.selectNodeContents(holder);
 holder.appendChild(range.createContextualFragment('<img src="'+base+'fragment.png">'));
 await until(()=>holder.children.length===3&&[...holder.children].every(e=>e.naturalWidth===2));
 if([...holder.children].some(el=>!el.currentSrc.startsWith('blob:')))throw Error('new template');
 const bypass=document.createElement('div');
 bypass.innerHTML='<img loading="lazy" src="'+base+'lazy.png"><img srcset="'+base+'responsive.png" src="'+base+'fallback.png">';
 if(bypass.querySelector('[data-gbf-img-b3]')||[...bypass.children].some(e=>!e.hasAttribute('src')))throw Error('unsafe');
}
async function testMonitor(shadow,info){
 const click=label=>[...shadow.querySelectorAll('button')].find(b=>b.textContent===label).click();
 const badge=()=>shadow.querySelector('button').textContent;
 click('诊断');
 const sample=await fetch('/rest/raid/ability_result.json?private=mock');
 await sample.text();
 await until(()=>info().includes('上次 技能')&&badge().includes('ms'));
 const xhr=new XMLHttpRequest();
 xhr.open('GET','/quest/assist_list.json?private=mock');
 xhr.send();
 await until(()=>info().includes('上次 救援')&&info().includes('最近 2 次'));
 click('存储');
 click('查重');
 await until(()=>info().includes('检查中'));
 click('停止查重');
 await until(()=>info().includes('已停止'));
 click('查重');
 await until(()=>info().includes('已完成 2090/2090'));
 if(!info().includes('重复 1 组 · 多余 2089 张'))throw Error('duplicates');
 let report='';
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{report=text}}});
 click('复制全部');
 if(!report.includes('多余 2089 张')||!report.includes('上次 救援')||/private|mock|ability_result/.test(report))throw Error('report');
 if(!/解码等待 [1-9]/.test(report)||!/本地读图 [1-9]/.test(report)||!report.includes('2 GiB')||!report.includes('50000'))throw Error('beta5 metrics');
 click('诊断');
 click('开始对比');
 if(badge().includes('ms'))throw Error('reset');
 await checkLibrary();
}
async function test(){
 const step=phaseName=>document.getElementById('result').textContent=phaseName;
 step('panel');
 const roots=document.querySelectorAll('#gbf-cache-beta');
 if(roots.length!==1)throw Error('duplicate');
 const shadow=roots[0].shadowRoot;
 shadow.querySelector('button').click();
 const info=()=>shadow.querySelector('section div').textContent;
 const beta=phase==='warm'||phase==='upgrade';
 await until(()=>info().includes(beta?'1.2.0-beta.7':'1.1.0 正式')&&info().includes(' · 就绪'));
 step('picture');
 const pic=new Image();
 pic.src=base+'old.png';
 await until(()=>pic.naturalWidth===2&&pic.currentSrc.startsWith('blob:'));
 if(phase==='cold'){
   step('first write');
   await until(()=>info().includes('本页写入  1 / 0'));
   for(const i of [0,1]){
     const img=new Image();img.src=base+'tile-'+i+'.png';
     await until(()=>img.naturalWidth===2);
   }
   await until(()=>info().includes('本页写入  3 / 0'));
   await seedOldLibrary();
   return;
 }
 step('check previous');
 await until(()=>info().includes('来自旧页面  1 / 0'));
 step('css');
 if(!beta){
   await until(()=>info().includes('33 / 33 / 0 / 0'));
   await checkLibrary();
   return;
 }
 step('extra');
 await extra();
 step('autofill');
 const warm=phase==='warm';
 await until(()=>info().includes(warm?'33 / 33 / 0 / 0':'33 / 33 / 32 / 0'));
 const want=warm?'0 / 0 / 0':'31 / 1 / 32';
 if(!info().includes('CSS 未存 / 过期 / 取图  '+want))throw Error('counters');
 if(warm)await until(()=>info().includes('来自旧页面  4 / 0'));
 step('renewal');
 await until(()=>info().includes('旧图累计续期 2053 张 · 已检查'));
 await checkLibrary();
 step('dedup');
 await checkMerged(shadow,info);
 if(warm){
   await testBurst(shadow.host);
   await testMonitor(shadow,info);
   await rollbackPool(shadow,info);
 }
}
window.addEventListener('DOMContentLoaded',async()=>{
 const out=document.getElementById('result');
 try{await test();out.textContent='PASS'}
 catch(e){out.textContent='open '+openTime+' ms '+e.message+' '+document.querySelector('#gbf-cache-beta')?.shadowRoot.textContent.slice(-345)}
 finally{await fetch('/done')}
});
</script></body></html>
"""


class Local(ctx['Handler']):
    def do_GET(self):
        if respond(self):return
        if self.path=='/?cases':
            boot=next(line for line in trial.splitlines() if 'b3blob:' in line).split(chr(96))[1]
            html='<!doctype html><html>'+boot+'</head><body><p id="result">START</p><img src="/hold">'
            return self.reply('text/html; charset=utf-8',(html+'<script>'+read('test-pool-cases.js')+'</script></body></html>').encode())
        if self.path=='/hold':
            ctx['done'].wait(49)
            return self.reply('text/plain',b'ok')
        if self.path.startswith('/?'):
            return self.reply('text/html; charset=utf-8',build(self.path[2:],origin))
        if self.path.endswith('index.css'):
            css=''.join('.tile%d{background-image:url(%s/assets/img/sp/tile-%d.png)}'%(i,peer,i) for i in range(33))
            return self.reply('text/css',css.encode())
        super().do_GET()

    def send_header(self,key,value):
        if key=='Cache-Control' and ('tile-' in self.path or 'old.png' in self.path):
            return
        if key=='Content-Type':
            super().send_header('Access-Control-Allow-Origin',site)
        if key=='Content-Security-Policy':
            value += '; connect-src '+peer+" 'self'"
            value=value.replace('blob:', 'blob: '+peer).replace("style-src 'unsafe-inline'", "style-src 'unsafe-inline' "+peer)
        super().send_header(key,value)


def run_mode(mode,folder,site_port):
    ctx['done'].clear()
    url='http://127.0.0.1:'+str(site_port)+'/?'+mode
    chrome=os.environ['ProgramFiles']+r'\Google\Chrome\Application\chrome.exe'
    cmd=[chrome,'--headless','--disable-gpu','--no-first-run','--no-default-browser-check',
         '--disable-extensions','--disable-background-networking','--user-data-dir='+folder,'--dump-dom',url]
    proc=subprocess.run(cmd,capture_output=True,timeout=56,creationflags=subprocess.CREATE_NO_WINDOW)
    result=re.search(r'<p id="result">([^<]*)</p>',proc.stdout.decode('utf8','replace'))
    print(mode, result[1] if result else 'no page',flush=True)
    assert result and result[1]=='PASS'


def sequence(site_port, folder):
    for mode in modes():
        run_mode(mode,folder,site_port)
        assert counts['old.png']==1 and counts['tile-1.png']==1
        if mode!='cold':
            assert counts['tile-0.png']==2
            assert all(counts['tile-%d.png'%n]==1 for n in range(2,33))
            assert all(counts[f]==1 for f in ['anon.png','fragment.png','eager.png'])


with ThreadingHTTPServer(('127.0.0.1',0),Local) as a, ThreadingHTTPServer(('127.0.0.1',0),Local) as b:
    site='http://127.0.0.1:'+str(a.server_port)
    peer='http://127.0.0.1:'+str(b.server_port)
    for server in [a,b]:
        threading.Thread(target=server.serve_forever,daemon=True).start()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        run_mode('cases',folder,a.server_port)
    for origin in ([] if '--cases' in sys.argv else origins):
        print(origin,flush=True)
        counts.clear()
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            sequence(a.server_port,folder)
    a.shutdown()
    b.shutdown()
