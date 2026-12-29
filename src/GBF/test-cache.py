"""Run the generated plugin with fake PNGs, a loopback server and a disposable Chrome profile."""
import os
import pathlib
import re
import struct
import subprocess
import tempfile
import threading
import zlib
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

root = pathlib.Path(__file__).resolve().parent
source = (root / 'GBF-Cache-Beta.lpx').read_text(encoding='utf8')
cdn = 'https://prd-game-a-granbluefantasy.akamaized.net'
head = source.split(chr(96))[1]
counts = Counter()
done = threading.Event()


def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))


def png():
    header = struct.pack('>2I5B', 2, 1, 8, 2, 0, 0, 0)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header)
            + chunk(b'IDAT', zlib.compress(b'\x00\xff\x00\x00\x00\x00\xff')) + chunk(b'IEND', b''))


PAGE = r"""
</head><body><p id="result">START</p><img src="/hold">
<script>
const base = location.origin+'/assets/img/sp/';
const load = path => new Promise((ok,fail) => {
  const el = new Image();
  el.onload = () => el.naturalWidth === 2 ? ok(el.currentSrc.startsWith('blob:')) : fail(Error('wrong dimensions'));
  el.onerror = () => fail(Error('image failed'));
  if (path.startsWith('cjs/')) el.setAttribute('src',base+path);
  else el.src = base+path;
});
const wait = () => new Promise(ok=>setTimeout(ok,30));
async function until(test) {
  for(let i=0;i<100;i++){if(test())return;await wait()}
  throw Error('timeout');
}
async function markup(warm, info) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  root.innerHTML = '<img alt="test" src="'+base+'assets/inline.png"><img data-src="none" src="'+base+'icon.jpg">';
  root.insertAdjacentHTML('beforeend', "<img src='"+location.origin+"/assets/img/sprite/banner.png?123'>");
  await until(()=>Array.from(root.children).every(e=>e.naturalWidth===2));
  if(!Array.from(root.children).every(e=>e.currentSrc.startsWith('blob:')))throw Error('template bypass');
  if(root.children[1].getAttribute('data-src')!=='none')throw Error('attribute damage');
  root.style.backgroundImage='url("'+base+'ui/menu.png")';
  const card = root.appendChild(document.createElement('span'));
  card.setAttribute('style','width:2px;background-image:url('+base+'ui/bg.png)');
  await until(()=>[root,card].every(el=>getComputedStyle(el).backgroundImage.includes('blob:')));
  await until(()=>info().includes(warm?'来自旧页面  7 / 2':'本页写入  6 / 1'));
  if(!info().includes('接管 模板 3 · 背景 2')) throw Error('incorrect source counters');
}
async function styles() {
  const box=document.body.appendChild(document.createElement('div'));
  box.innerHTML='<span style="height:8px;background-image:url('+base+'assets/inline.png);color:blue"></span>';
  const tile=box.firstChild;
  await until(()=>tile.style.backgroundImage.includes('blob:'));
  if(tile.style.height!=='8px'||tile.style.color!=='blue')throw Error('lost style');
  tile.style.setProperty('background-image','url('+base+'ui/bg.png)');
  await until(()=>tile.style.backgroundImage.includes('blob:'));
  const link=tile.style.backgroundImage;
  tile.style.backgroundImage='url('+base+'assets/item.png?v=2)';
  tile.style.backgroundImage='none';
  await new Promise(ok=>setTimeout(ok,100));
  if(tile.style.backgroundImage!=='none')throw Error('late background');
  tile.style.backgroundImage='url('+base+'assets/fail.png)';
  await until(()=>tile.style.backgroundImage.includes('fail.png'));
  return link;
}
async function testCopy(shadow, click) {
  const reports=[];
  const replace = api => Object.defineProperty(navigator, 'clipboard', {configurable:true, value:api});
  replace({writeText:async text => {reports.push(text)}});
  const copy=Array.from(shadow.querySelectorAll('button')).find(b=>b.textContent==='复制全部');
  for(const label of ['概览','存储','诊断']) {
    click(label);
    const before=reports.length;
    copy.click();
    await until(()=>copy.textContent==='已复制' && reports.length===before+1);
    const report=reports[before];
    for(const field of ['0.3.7','本页浮标恢复','【概览】','来自旧页面','【存储】','站点持久保护','【诊断】','从开始对比起','大小全零','背景简写','样式表','未匹配图片']) {
      if(!report.includes(field)) throw Error('missing '+field);
    }
    if(/https?:|token=|127[.]0[.]0[.]1|assets[/]/i.test(report)) throw Error('unexpected URL');
    if(shadow.querySelector('nav .active').textContent!==label) throw Error('view changed');
  }
  const manual=shadow.querySelector('textarea');
  for(const api of [{writeText:async()=>{throw Error('denied')}},undefined]) {
    replace(api);
    copy.click();
    await until(()=>!manual.hidden && manual.value.includes('【诊断】'));
    if(manual.selectionEnd!==manual.value.length||manual.selectionStart!==0) throw Error('selection');
    click('概览');
    if(!manual.hidden)throw Error('stale manual report');
  }
  delete navigator.clipboard;
}
async function test() {
  const shadow = document.querySelector('#gbf-cache-beta').shadowRoot;
  const click = label => Array.from(shadow.querySelectorAll('button')).find(b=>b.textContent===label).click();
  shadow.querySelector('button').click();
  const info = () => shadow.querySelector('section div').textContent;
  await until(()=>info().includes('就绪'));
  const mode=location.search;
  const isWarm=mode==='?warm';
  const image='assets/item.png?v=2', anim='cjs/a.png';
  if(!await load(image)||!await load(anim))throw Error('missing blob');
  const pattern = isWarm?'来自旧页面  1 / 1':'本页写入  1 / 1';
  await until(()=>info().includes(pattern));
  if(!await load(image)||!await load(anim))throw Error('missing second blob');
  await until(()=>info().includes(isWarm?'本页命中  2 / 2':'本页命中  1 / 1'));
  await markup(isWarm,info);
  click('存储');
  await until(()=>info().includes('文件  7 / 20000') && info().includes('1 GiB'));
  await until(()=>info().includes(isWarm?'累计复用  11 次':'累计复用  2 次'));
  click('诊断');
  if(!info().includes('其中内存 2'))throw Error('hot cache');
  click('开始对比');
  shadow.querySelector('button').click();
  if(!info().includes('从开始对比起')||!info().includes('取图 0 次'))throw Error('counter reset');
  await testCopy(shadow,click);
  click('概览');
  if(!isWarm) return;
  await exerciseControls(click,info,anim);
}
async function exerciseControls(click,info,anim) {
  click('暂停 B3');
  const box=document.createElement('div');
  box.innerHTML='<img src="'+base+'pause.png">';
  click('继续 B3');
  box.insertAdjacentHTML('beforeend','<img src="'+base+'skip.png" srcset="">');
  await until(()=>[...box.children].every(el=>el.naturalWidth===2));
  if([...box.children].some(el=>el.currentSrc.startsWith('blob:')))throw Error('bypass failed');
  await load('assets/item.png?v=3');
  await load('assets/nocache.png');
  await load('assets/nocache.png');
  if(await load('assets/icon.png?token=fake'))throw Error('query not bypassed');
  if(await load('assets/retry.png'))throw Error('fetch did not fall back');
  const link=await styles();
  const real=Date.now;
  Date.now=()=>real()+1810000;
  await load(anim);
  await until(()=>info().includes('本页写入  1 / 1'));
  Date.now=real;
  window.confirm=()=>true;
  click('存储');
  click('清空 B3');
  click('概览');
  await until(()=>info().includes('本页写入  0 / 0'));
  await load(anim);
  await until(()=>info().includes('本页写入  0 / 1'));
  const tile=document.createElement('div');
  tile.style.backgroundImage='url('+base+'ui/bg.png)';
  await until(()=>tile.style.backgroundImage.includes('blob:'));
  if(tile.style.backgroundImage===link)throw Error('stale CSS after clear');
  await until(()=>info().includes('本页写入  1 / 1'));
}
async function mobageTest() {
  const root = document.querySelector('#gbf-cache-beta').shadowRoot; root.querySelector('button').click();
  const info = () => root.querySelector('section div').textContent; await until(()=>info().includes('就绪'));
  const box=document.body.appendChild(document.createElement('div'));
  box.innerHTML='<img src="/assets/img/sp/mobile.png"><img src="assets/img/sp/tile.png?v=1">';
  await until(()=>[...box.children].every(e=>e.naturalWidth===2));
  if([...box.children].some(e=>!e.currentSrc.startsWith('blob:')))throw Error('missing B3');
  if(await load('icon.png?token=fake'))throw Error('query cached');
  await until(()=>info().includes(location.search==='?mb-warm'?'来自旧页面  2 / 0':'本页写入  2 / 0'));
  const click = label => Array.from(root.querySelectorAll('button')).find(b=>b.textContent===label).click();
  click('诊断'); await until(()=>info().includes('同站 素材 1'));
  let report='';
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{report=t}}});
  click('复制全部');
  if(!report.includes('Mobage')||/token|fake|icon[.]png|127[.]0/.test(report))throw Error('unsafe report');
}
async function eviction() {
  const shadow = document.querySelector('#gbf-cache-beta').shadowRoot;
  shadow.querySelector('button').click();
  const info = () => shadow.querySelector('section div').textContent;
  await until(()=>info().includes('就绪'));
  const first = 'assets/first.png', second = 'assets/second.png';
  await load(first);
  await until(()=>info().includes('本页写入  1 / 0'));
  await wait();
  await load(second);
  await until(()=>info().includes('本页写入  2 / 0'));
  await wait();
  await load(first);
  await wait();
  await load('assets/third.png');
  await until(()=>info().includes('本页写入  3 / 0'));
  const click = label => Array.from(shadow.querySelectorAll('button')).find(b=>b.textContent===label).click();
  click('存储');
  await until(()=>info().includes('累计淘汰  1 项'));
  const req = indexedDB.open('gbf-images-beta-v2');
  await until(()=>req.readyState==='done');
  const rows = req.result.transaction('pictures').objectStore('pictures').getAllKeys();
  await until(()=>rows.readyState==='done');
  if(rows.result.length!==2||rows.result.includes(base+second))throw Error('LRU order');
  const real=Date.now;
  Date.now=()=>real()+1810000;
  click('清过期');
  await until(()=>info().includes('累计淘汰  3 项'));
  Date.now=real;
  if(!info().includes('文件  0 /'))throw Error('cleanup');
}
window.addEventListener('DOMContentLoaded',async()=>{
  const result=document.getElementById('result');
  try {
    if(location.search.startsWith('?evict')) await eviction();
    else {
      await testPanelNavigation();
      if(location.search.startsWith('?mb-')) await mobageTest(); else await test();
    }
    result.textContent='PASS';
  }
  catch(e) {result.textContent=e.message+' '+document.querySelector('#gbf-cache-beta')?.shadowRoot?.textContent.slice(-185)}
  finally {await fetch('/done')}
});
</script></body></html>"""
PAGE = PAGE.replace('const base =', (root / 'test-panel.js').read_text(encoding='utf8') + '\nconst base =')
class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass

    def do_GET(self):
        if self.path.startswith('/?'):
            host = 'http://127.0.0.1:' + str(self.server.server_port)
            template = head.replace(cdn, host)
            if self.path.startswith('/?mb-'):
                mobile = (root / 'GBF-Cache-Measure-Mobage.lpx').read_text(encoding='utf8')
                template = mobile.split(chr(96))[1].replace('gbf.game.mbga.jp', '127.0.0.1')
            if self.path == '/?evict-count':
                template = template.replace('const maxFiles=20000;', 'const maxFiles=2;')
            if self.path == '/?evict-size':
                template = template.replace('const limit=1024 * mb;', 'const limit=2 * ' + str(len(png())) + ';')
            html = '<!doctype html><html>' + template + PAGE
            return self.reply('text/html; charset=utf-8', html.encode())
        if self.path == '/hold':
            done.wait(9)
        if self.path == '/done':
            done.set()
        if self.path.startswith(('/assets/img/sp/', '/assets/img/sprite/')):
            file = self.path.split('/')[-1]
            counts[file] += 1
            if file in ('retry.png', 'fail.png') and counts[file] == 1:
                return self.reply('text/plain', b'fallback')
            return self.reply('image/png', png())
        self.reply('text/plain', b'done')

    def reply(self, mime, body):
        self.send_response(200)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' blob:")
        cacheable = mime == 'image/png' and 'nocache' not in self.path and 'token=' not in self.path
        self.send_header('Cache-Control', 'private, max-age=1800' if cacheable else 'no-store')
        self.end_headers()
        self.wfile.write(body)
def run(mode, folder, port):
    done.clear()
    chrome = os.environ['ProgramFiles'] + r'\Google\Chrome\Application\chrome.exe'
    cmd = [chrome, '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
           '--disable-extensions', '--disable-background-networking', '--user-data-dir=' + folder,
           '--dump-dom', 'http://127.0.0.1:' + str(port) + '/?' + mode]
    proc = subprocess.run(cmd, capture_output=True, timeout=20, creationflags=subprocess.CREATE_NO_WINDOW)
    result = re.search(r'<p id="result">([^<]*)</p>', proc.stdout.decode('utf8','replace'))
    print(mode, proc.returncode, result[1] if result else 'no page', counts, flush=True)
    assert result and result[1] == 'PASS'


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        run('cold', profile, server.server_port)
        extra = {'inline.png': 1, 'icon.jpg': 1, 'banner.png?123': 1, 'menu.png': 1, 'bg.png': 1}
        assert counts == {'item.png?v=2': 1, 'a.png': 1, **extra}
        run('warm', profile, server.server_port)
        assert 1 <= counts.pop('a.png') <= 3
        assert 1 <= counts.pop('fail.png') <= 2
        assert 1 <= counts.pop('bg.png') <= 2
        extra.pop('bg.png')
        assert counts == {'item.png?v=2': 1, 'item.png?v=3': 1, **extra,
                          'nocache.png': 2, 'icon.png?token=fake': 1, 'retry.png': 2,
                          'pause.png': 1, 'skip.png': 1}
        for mode in ('evict-count', 'evict-size'):
            counts.clear()
            run(mode, os.path.join(profile, mode), server.server_port)
            assert counts == {'first.png':1, 'second.png':1, 'third.png':1}
        counts.clear()
        for mode in ['mb-cold','mb-warm']:
            run(mode, os.path.join(profile, 'mobile'), server.server_port)
        assert counts == {'mobile.png':1, 'tile.png?v=1':1, 'icon.png?token=fake':2}
        server.shutdown()
