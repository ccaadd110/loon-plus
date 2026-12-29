import runpy,pathlib,re,threading,tempfile,os,subprocess,time
from http.server import ThreadingHTTPServer
ctx=runpy.run_path('test-cache.py')
legacy='trial/GBF-B3-Trial-1.2.0-beta.5.1.lpx'
phases={'b51':legacy} if pathlib.Path(legacy).is_file() else {}
phases['stable']='release/GBF-SkyLeap-ZH.lpx'
def header(path):
 page='<head>'
 if not path:return page
 for line in pathlib.Path(path).read_text('utf8').splitlines():
  if not line.startswith('response if ') or 'body.replace(/<head' not in line:continue
  pattern=re.search(r'body.replace\(/(.+?)/i?, ',line)[1]
  page=re.sub(pattern,lambda _:line.split(chr(96))[1],page,count=1)
 if path==phases['stable']:page+='<meta id="gbf-b3-display" name="gbf-panel" content="on">'
 return page.replace('gbf.game.mbga.jp','127.0.0.1')
body=r"""</head><body><p id="result">START</p><div id="wrap" style="font:16px monospace"></div><img src="/hold">
<script>
const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
const originalDecode=Image.prototype.decode;
let calls=0;
Image.prototype.decode=function(){calls++;return originalDecode.call(this)};
async function repeat(w,key,box){
 const prior=calls;
 w.innerHTML=('<img src="'+key+'">').repeat(100);
 for(let i=0;i<130&&[...w.children].some(im=>!im.naturalWidth||im.hasAttribute('data-b3-pending'));i++)await wait(10);
 if([...w.children].some(im=>im.naturalWidth!==2||!im.currentSrc.startsWith('blob:')))throw Error('warm failed');
 const links=new Set([...w.children].map(im=>im.currentSrc)).size;
 const badge=box.shadowRoot.querySelector('button').textContent;
 const extra=calls-prior;
 w.innerHTML='<img src="'+key.replace('/pic.png','/cjs/pic.png')+'">';
 for(let i=0;i<160&&(!w.firstChild.naturalWidth||w.firstChild.hasAttribute('data-b3-pending'));i++)await wait(10);
 await wait(300);
 return {links,badge,extra,animated:box.shadowRoot.querySelector('button').textContent};
}
async function go(){
 const w=document.getElementById('wrap');
 const key=location.origin+'/assets/img/sp/pic.png';
 const start=performance.now();
 w.innerHTML='<img alt="1234567890" src="'+key+'"><img alt="" src="'+key+'">';
 const a=w.firstChild,b=w.lastChild;
 function sample(){
   return [Math.round(performance.now()-start),a.hasAttribute('src'),a.naturalWidth,a.offsetWidth,b.offsetWidth,a.alt,getComputedStyle(a).opacity];
 }
 const snapshots=[sample()];
 await wait(100);
 snapshots.push(sample());
 for(let n=0;n<250&&!a.naturalWidth;n++)await wait(10);
 snapshots.push(sample());
 await wait(550);
 const prior=a.currentSrc;
 a.src=key+'?v=2';
 await wait(120);
 const kept=a.naturalWidth===2&&a.currentSrc===prior&&getComputedStyle(a).opacity==='1';
 await wait(500);
 const changed=a.currentSrc!==prior&&a.naturalWidth===2;
 w.innerHTML='';
 const start2=performance.now();
 w.innerHTML='<img alt="1234567890" src="'+key+'">';
 const c=w.firstChild;
 for(let n=0;n<120&&!c.naturalWidth;n++)await wait(2);
 const ms2=Math.round(performance.now()-start2);
 const box=document.getElementById('gbf-cache-beta');
 const initial=calls,repeatResult=await repeat(w,key,box);
 window.dispatchEvent(new Event('pageshow'));
 for(let i=0;i<5;i++){box.remove();await wait(12)}
 await wait(1350);
 const restored=box.isConnected&&box.getBoundingClientRect().width>0;
 const burst=window.testBurst?await burstImages(w,key,box):null;
 return {snapshots,kept,changed,second:ms2,src:c.currentSrc.slice(0,5),restored,initial,burst,...repeatResult};
}
async function burstImages(w,key,box){
 const links=Array.from({length:17},(_,i)=>key.replace('pic.png','burst'+i+'.png'));
 const markup=links.map(url=>'<img src="'+url+'">').join('');
 const shadow=box.shadowRoot;
 shadow.querySelector('button').click();
 const click=name=>[...shadow.querySelectorAll('button')].find(b=>b.textContent===name).click();
 click('诊断');
 click('开始对比');
 async function round(){
   const begin=performance.now();
   w.innerHTML=markup;
   for(let n=0;n<300&&[...w.children].some(im=>!im.naturalWidth);n++)await wait(15);
   if([...w.children].some(im=>im.naturalWidth!==2||!im.currentSrc.startsWith('blob:')))throw Error('burst missing');
   return Math.round(performance.now()-begin);
 }
 const cold=await round(),warm=await round();
 shadow.querySelector('button').click();
 await wait(350);
 const report=shadow.querySelector('section div').textContent;
 for(const label of ['新图并发峰值 6','最慢新图 普通','响应头至读完','成功 背景/普通/动画 0 / 17 / 0']){
   if(!report.includes(label))throw Error('burst '+label+' '+report.slice(report.indexOf('新图并发'),report.indexOf('新图并发')+110));
 }
 return {cold,warm};
}
addEventListener('DOMContentLoaded',async()=>{
 const out=document.getElementById('result');
 try{out.textContent=JSON.stringify(await go())}catch(e){out.textContent=e.message}
 finally{await fetch('/done')}
});
</script></body></html>"""
class Local(ctx['Handler']):
 def do_GET(self):
  if self.path.startswith('/?'):
   head=header(phases[self.path[2:]])
   flag='<script>window.testBurst=true</script>' if '新图并发峰值' in head else ''
   return self.reply('text/html; charset=utf-8',('<!doctype html><html>'+head+flag+body).encode())
  if '/burst' in self.path:time.sleep(0.20)
  if '/pic.png' in self.path:time.sleep(0.4)
  super().do_GET()
with ThreadingHTTPServer(('127.0.0.1',0),Local) as server:
 threading.Thread(target=server.serve_forever,daemon=True).start()
 for phase in phases:
  with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
   ctx['done'].clear();ctx['counts'].clear()
   cmd=[os.environ['ProgramFiles']+r'\Google\Chrome\Application\chrome.exe','--headless','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-extensions','--disable-background-networking','--user-data-dir='+folder,'--dump-dom','http://127.0.0.1:'+str(server.server_port)+'/?'+phase]
   p=subprocess.run(cmd,capture_output=True,timeout=18,creationflags=subprocess.CREATE_NO_WINDOW)
   result=re.search(r'<p id="result">([^<]*)</p>',p.stdout.decode('utf8','replace'))
   print(phase,result[1] if result else 'no page',ctx['counts'],flush=True)
   if phase in ('b51','stable'):
    import json
    v=json.loads(result[1])
    assert v['restored']
    if phase=='stable':
     if v['burst']:
      assert all(ctx['counts']['burst%d.png'%i]==1 for i in range(17))
     assert v['initial']==2 and v['links']==1 and v['extra']==0
     assert v['badge'].startswith('图 2 · 动 0') and v['animated'].startswith('图 2 · 动 1')
    else:
     assert v['initial']==4 and v['extra']==100
    assert v['kept'] and v['changed'] and v['snapshots'][1][-1]=='0'
    assert v['snapshots'][-1][-1]=='1' and v['snapshots'][-1][2]==2
    assert v['snapshots'][1][-2]=='1234567890' and v['src']=='blob:'
 server.shutdown()
