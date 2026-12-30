"""测试同一浏览器资料目录从 1.1、临时版升级到正式版，关闭页面后直接重开。"""
import subprocess
import sys
from pathlib import Path
import time
plus='--plus' in sys.argv
stable=plus or '--stable' in sys.argv
root=Path(__file__).resolve().parent

def fixtures():
    # 仅在内存中生成测试输入，不依赖本机保留的历史安装包。
    args=['node','build-cache.mjs','--release','--test-base']
    base=subprocess.check_output(args,cwd=root,encoding='utf8')
    source="import {trialPlugin} from './trial-build.mjs';import fs from 'node:fs';process.stdout.write(trialPlugin(fs.readFileSync(0,'utf8')))"
    trial=subprocess.check_output(['node','--input-type=module','-e',source],input=base,cwd=root,encoding='utf8')
    return base,trial

older='trial/GBF-B3-Trial-1.2.0-beta.4.lpx'
has_legacy=(root/older).is_file()

def choose(phase,mob,read,trial,old):
    if phase in ('cold','rollback'):
        return [old]
    if phase=='upgrade':
        if not stable and not mob and has_legacy:
            trial=read(older)
        return [trial,old]
    if not stable:
        return [old,trial]
    full=read('../../Plugins/GBF-SkyLeap-ZH.lpx' if plus else 'release/GBF-SkyLeap-ZH.lpx')
    if phase=='hidden':
        full='\n'.join(s for s in full.splitlines() if 'showPanel}' not in s)
    return [full]

def respond(handler):
    if not handler.path.startswith('/rest/fixture/'):
        return False
    if 'slow' in handler.path:
        time.sleep(.3)
    handler.send_response(503 if '503' in handler.path else 429)
    handler.send_header('Cache-Control','no-store')
    handler.end_headers()
    return True

network=r"""
async function errors(shadow,info){
 const click=s=>[...shadow.querySelectorAll('button')].find(b=>b.textContent===s).click();
 click('诊断');
 const r=await fetch('/rest/fixture/503?token=private-fixture');
 if(r.status!==503)throw Error('fetch changed');
 const xhr=new XMLHttpRequest();
 async function request(path,timeout=0){
   xhr.open('GET','/rest/fixture/'+path);
   xhr.timeout=timeout;
   return new Promise(ok=>{xhr.onloadend=()=>ok(xhr.status);xhr.send()});
 }
 if(await request('429')!==429)throw Error('xhr changed');
 await request('slow',40);
 const ac=new AbortController();
 ac.abort();
 try{await fetch('/rest/fixture/abort',{signal:ac.signal});throw Error('resolved');}
 catch(e){if(e.name!=='AbortError')throw e}
 await until(()=>info().includes('HTTP 4xx 1 · 5xx 1')&&info().includes('网络失败 0 · 超时 1 · 取消 1'));
 if(/private-fixture|fixture|token=/.test(info()))throw Error('sensitive data');
 click('概览');
}
"""
hidden=r"""
 if(document.getElementById('gbf-cache-beta'))throw Error('switch off');
 const img=new Image();
 img.src=base+'old.png';
 await until(()=>img.naturalWidth===2&&img.currentSrc.startsWith('blob:'));
 const result=await inspectPool();
 if(result.refs!==2090||result.pools!==1)throw Error('shared images lost');
 return;
"""
def diagnose(hooks,phase,mob):
    if not stable:
        return hooks.replace('1.2.0-beta.7','1.2.0-beta.4') if not mob and phase=='upgrade' and has_legacy else hooks
    if phase=='hidden':
        return hooks.replace('async function test(){','async function test(){'+hidden)
    if phase not in ('warm','reopen'):return hooks
    version='1.9.4 正式' if plus else '1.2.0 正式'
    hooks=hooks.replace('1.2.0-beta.7',version).replace("phase==='warm'","true")
    hooks=hooks.replace('async function test(){',network+'async function test(){')
    hooks=hooks.replace('await testMonitor(shadow,info);','await errors(shadow,info);await testMonitor(shadow,info);')
    if phase=='warm':hooks=hooks.replace('await rollbackPool(shadow,info);','')
    return hooks

def modes():
    return ['cold','upgrade','warm']+(['hidden','reopen'] if stable else [])+['rollback']
helpers=choose,diagnose,respond,modes,fixtures
