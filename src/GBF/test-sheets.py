"""Two local origins, fabricated CSS and PNGs. No game access."""
import pathlib
import re
import runpy
import tempfile
import threading
from http.server import ThreadingHTTPServer

ctx = runpy.run_path('test-cache.py')
counts = ctx['counts']
def build_fixture(variant, origin):
    plugin = pathlib.Path('GBF-Cache-Measure'+variant+'.lpx').read_text('utf8')
    head = plugin.split(chr(96))[1].replace('gbf.game.mbga.jp','127.0.0.1')
    rule = next(s for s in plugin.splitlines() if 'data-gbf-sheet type=' in s and origin in s)
    pattern = rule.split('response.body.replace(/')[1].split('/, ')[0]
    tag = '<link type="text/css" rel="stylesheet" href="' + origin + '/assets/123/css/common/index.css">'
    changed = re.sub(pattern,rule.split(chr(96))[1],tag)
    assert 'crossorigin="anonymous"' in changed
    assert not re.search(pattern,tag.replace('common','other'))
    return (head + changed).replace(origin,peer)
page = r"""
</head><body><p id="result">START</p><img src="/hold"><div class="used">A</div>
<script>
const base='PEER/assets/img/sp/';
async function until(check) {
  for(let i=0;i<190;i++){if(check())return;await new Promise(r=>setTimeout(r,40))}
  throw Error('timeout '+check);
}
async function runTest(){
 const shadow=document.querySelector('#gbf-cache-beta').shadowRoot;
 shadow.querySelector('button').click();
 const info=()=>shadow.querySelector('section div').textContent;
 await until(()=>info().includes('就绪'));
 const card=document.body.appendChild(document.createElement('div'));
 const url='url('+base+'bare.png?1796936568) no-repeat 3px -5px / 46px 23px';
 card.style.background=url;
 const sprite=document.body.appendChild(document.createElement('span'));
 sprite.setAttribute('style','color:red;background:'+url);
 const box=document.body.appendChild(document.createElement('div'));
 box.innerHTML='<div style="background:'+url+'"></div>';
 const aux=document.body.appendChild(document.createElement('span'));
 aux.style.setProperty('background',url);
 for(const el of [card,sprite,box.firstElementChild,aux]){
   await until(()=>el.style.backgroundImage.includes('blob:'));
   if(el.style.backgroundSize!=='46px 23px'||el.style.backgroundPosition!=='3px -5px'||el.style.backgroundRepeat!=='no-repeat')throw Error('layout');
 }
 if(sprite.style.color!=='red') throw Error('lost style');
 card.style.background='url('+base+'cancel.png) no-repeat';
 card.style.background='none';
 const warm=location.search==='?warm';
 await until(()=>info().includes(warm?'33 / 33 / 0 / 0':'33 / 8 / 8 / 0'));
 const click=label=>[...shadow.querySelectorAll('button')].find(b=>b.textContent===label).click();
 if(!warm){
   if(performance.getEntriesByType('resource').some(r=>r.name.includes('hidden-')))throw Error('prefetched unused');
   click('补齐 CSS');
   await until(()=>info().includes('33 / 33 / 33 / 0'));
 }
 const reveal=document.body.appendChild(document.createElement('div'));
 reveal.className='hidden-8';
 await until(()=>getComputedStyle(reveal).backgroundImage.includes('blob:'));
 if(!info().includes('CSS 跳过 0'))throw Error('skip count');
 if(card.style.backgroundImage!=='none')throw Error('late change');
 if(warm){
   await until(()=>getComputedStyle(document.querySelector('.used')).backgroundImage.includes('blob:'));
   if(!info().includes('来自旧页面  4 / 0'))throw Error('cold after restart');
 }else if(!info().includes('补期限写入 19'))throw Error('missing ttl');
 return info();
}
window.addEventListener('DOMContentLoaded',async()=>{
 const result=document.querySelector('#result');
 try{ await runTest(); result.textContent='PASS' }
 catch(e){result.textContent=e.message+' '+document.querySelector('#gbf-cache-beta').shadowRoot.textContent.slice(-280)}
 finally{await fetch('/done')}
});
</script></body></html>"""

class Local(ctx['Handler']):
    def do_GET(self):
        if self.path.startswith('/?'):
            visible=''.join('<div class="shown-'+str(n)+'">x</div>' for n in range(1,8))
            html = '<!doctype html><html>'+fixture+page.replace('<body>','<body>'+visible)
            return self.reply('text/html; charset=utf-8', html.replace('PEER',peer).encode())
        if self.path.endswith('index.css'):
            css = '.used{background:url(PEER/assets/img/sp/used.png) no-repeat 0 -3px}'
            for n in range(1,33):
                key=('shown-' if n<8 else 'hidden-')+str(n)
                css += '.'+key+'{background:url(PEER/assets/img/sp/'+key+'.png) no-repeat 0 -3px}'
            return self.reply('text/css',css.replace('PEER',peer).encode())
        return super().do_GET()

    def send_header(self, key, value):
        short = re.search(r'/hidden-(\d+)[.]png',self.path)
        if key=='Cache-Control' and ('bare.png' in self.path or (short and int(short[1])>=15)):
            return
        if key=='Content-Type':
            super().send_header('Access-Control-Allow-Origin',site)
        if key=='Content-Security-Policy':
            value += '; connect-src '+peer+" 'self'"
            value=value.replace('blob:', 'blob: '+peer).replace("style-src 'unsafe-inline'", "style-src 'unsafe-inline' "+peer)
        super().send_header(key,value)

with ThreadingHTTPServer(('127.0.0.1',0),Local) as a, ThreadingHTTPServer(('127.0.0.1',0),Local) as b:
    site = 'http://127.0.0.1:'+str(a.server_port)
    peer = 'http://127.0.0.1:'+str(b.server_port)
    for server in [a,b]:
        threading.Thread(target=server.serve_forever,daemon=True).start()
    for variant, origin in [('',ctx['cdn']),('-Mobage','https://prd-game-a-gbf.akamaized.net')]:
        print('fixture',origin,flush=True)
        counts.clear()
        fixture=build_fixture(variant,origin)
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            for mode in ['cold','warm']:
                ctx['run'](mode,folder,a.server_port)
                assert all(counts['hidden-'+str(n)+'.png']==1 for n in range(8,33))
                assert counts['bare.png?1796936568']==1
    a.shutdown()
    b.shutdown()
