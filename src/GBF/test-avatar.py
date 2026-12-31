"""模拟战斗排名重绘。仅在本机临时 Chrome 资料目录和合成图片上运行。"""
import json
import os
import re
import runpy
import subprocess
import sys
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer
from pathlib import Path

ctx = runpy.run_path('test-cache.py')
path = Path(sys.argv[1]) if len(sys.argv)>1 else Path('release/GBF-SkyLeap-ZH.lpx')
def header():
    page = '<head>'
    for line in path.read_text('utf8').splitlines():
        if not line.startswith('response if ') or 'body.replace(/<head' not in line:
            continue
        if '<link rel="preload"' in line:
            continue
        pattern = re.search(r'body.replace\(/(.+?)/i?, ',line)[1]
        page = re.sub(pattern,lambda _:line.split(chr(96))[1],page,count=1)
    page += '<meta id="gbf-b3-display" name="gbf-panel" content="on">'
    return page.replace('gbf.game.mbga.jp','127.0.0.1')

body = r"""</head><body><p id="result">START</p><div id="wrap"></div><img src="/hold"><script>
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn) {
 for(let i=0;i<120;i++){if(fn())return;await wait(10)}
 throw Error('timeout')
}
const base=location.origin+'/assets/img/sp/';
const key=base+'rank.png';
const wrap=document.getElementById('wrap');
function add(el){wrap.appendChild(el);return el}
function image(src){
 const el=add(new Image());el.src=src;return el
}
function html(markup) {
 const box=add(document.createElement('div'));box.innerHTML=markup;return box.firstChild
}
async function evict(){
 for(let j=0;j<112;j+=8){
   const list=Array.from({length:8},(_,i)=>image(base+'fill'+(i+j)+'.png'));
   await until(()=>list.every(e=>e.naturalWidth===2));
   list.forEach(e=>e.remove());
 }
}
async function copied(){
 const img=image(key);
 await until(()=>img.naturalWidth===2);
 const attr=img.getAttribute('src'),markup=img.outerHTML,raw=img.currentSrc;
 const report={stable:attr===key};
 if(!raw.startsWith('blob:'))throw Error('B3 not active');
 await evict();
 const attrCopy=image(attr),htmlCopy=html(markup),rawCopy=image(raw);
 const clone=add(img.cloneNode());
 const plain=html('<img src="'+raw+'">');
 const fresh=image(key);
 await wait(250);
 for(const [k,v] of Object.entries({attrCopy,htmlCopy,rawCopy,clone,plain,fresh}))report[k]=v.naturalWidth;
 return report
}
async function pending(){
 const row=add(document.createElement('div'));
 const img=row.appendChild(new Image());img.src=base+'delayed.png';
 const single=add(img.cloneNode()),deep=add(row.cloneNode(true)).firstChild;
 const serialized=html(row.innerHTML);
 const replaced=add(img.cloneNode());replaced.src=key;
 const cleared=add(img.cloneNode());cleared.removeAttribute('src');
 await wait(550);
 const widths=[img,single,deep,serialized].map(e=>e.naturalWidth);
 const stuck=[img,single,deep,serialized].some(e=>e.hasAttribute('data-b3-pending'));
 return {widths,stuck,replaced:replaced.src===key&&replaced.naturalWidth===2,
   cleared:!cleared.hasAttribute('src')&&!cleared.hasAttribute('data-b3-pending')}
}
async function errors(){
 const recover=image(base+'retry.png');
 const broken=image(base+'always-broken.png');
 const ext=image('blob:'+location.origin+'/foreign');
 let seen=0;broken.addEventListener('error',()=>seen++);
 await wait(550);
 const shadow=document.getElementById('gbf-cache-beta').shadowRoot;
 shadow.querySelector('button').click();
 const click=name=>[...shadow.querySelectorAll('button')].find(b=>b.textContent===name).click();
 click('诊断');
 const text=shadow.querySelector('section div').textContent;
 return {recovered:recover.naturalWidth,seen,foreign:ext.src.endsWith('/foreign'),
   diagnostic:/原图恢复 [1-9]/.test(text)&&/回退失败 [1-9]/.test(text)&&/重绑成功 [1-9]/.test(text),
   safe:!text.includes('rank.png')&&!text.includes('blob:')};
}
addEventListener('DOMContentLoaded',async()=>{
 const out=document.getElementById('result');
 try{out.textContent=JSON.stringify({...await copied(),...await pending(),...await errors()})}
 catch(e){out.textContent=e.message}
 finally{await fetch('/done')}
})
</script></body></html>"""

class Local(ctx['Handler']):
    def do_GET(self):
        if self.path=='/avatars':
            return self.reply('text/html; charset=utf-8',('<!doctype html><html>'+header()+body).encode())
        if '/delayed.png' in self.path:
            time.sleep(.25)
        if '/always-broken.png' in self.path:
            ctx['counts']['always-broken.png']+=1
            return self.reply('text/plain',b'bad')
        super().do_GET()

def run(server):
    chrome=os.environ['ProgramFiles']+r'\Google\Chrome\Application\chrome.exe'
    url='http://127.0.0.1:'+str(server.server_port)+'/avatars'
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        cmd=[chrome,'--headless','--disable-gpu','--no-first-run','--no-default-browser-check',
             '--disable-extensions','--disable-background-networking','--user-data-dir='+folder,'--dump-dom',url]
        proc=subprocess.run(cmd,capture_output=True,timeout=22,creationflags=subprocess.CREATE_NO_WINDOW)
        result=re.search(r'<p id="result">([^<]*)</p>',proc.stdout.decode('utf8','replace'))
        assert result, 'no page'
        print(result[1],flush=True)
        return json.loads(result[1])

def verify(data):
    for key in ['attrCopy','htmlCopy','rawCopy','clone','plain','fresh','recovered']:
        assert data[key]==2,key
    assert data['widths']==[2,2,2,2] and not data['stuck']
    for key in ['stable','replaced','cleared','foreign','diagnostic','safe']:
        assert data[key],key
    assert data['seen']==1
    assert ctx['counts']['always-broken.png']==2
    assert ctx['counts']['delayed.png']==1
    assert ctx['counts']['rank.png']==1

with ThreadingHTTPServer(('127.0.0.1',0),Local) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    metrics=run(server)
    server.shutdown()
verify(metrics)
print('avatar PASS')
