import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {officialPlugin} from './trial-build.mjs'

const base=execFileSync(process.execPath,['build-cache.mjs','--release','--test-base'],{
  cwd:new URL('.',import.meta.url),encoding:'utf8'
})
const lines=officialPlugin(base).split('\n')
const original=readFileSync(new URL('GBF-SkyLeap-ZH.lpx',import.meta.url),'utf8')
  .split(' then ')[1].split(/\r?\n/)[0]
const rules=lines.filter(s=>s.startsWith('response if ')&&s.includes('response.body.replace'))
const zh='$'+'{enableZH}',panel='$'+'{showPanel}'
function page(url,settings){
  const request=new URL(url)
  request.hash=''
  return rules.filter(rule=>{
    if(!settings.zh&&rule.includes(zh))return false
    if(!settings.panel&&rule.includes(panel))return false
    return new RegExp(rule.match(/~= \/(.+?)\/ then/)[1]).test(request.href)
  })
}
test('汉化默认开启且仅控制两条原始汉化规则',()=>{
  assert.equal(lines.filter(s=>s.startsWith('enableZH = switch,true,type=boolean,')).length,1)
  assert.equal(lines.filter(s=>s.startsWith('showPanel = switch,true,type=boolean,tag=显示性能监控悬浮窗,')).length,1)
  const gated=rules.filter(s=>s.includes(zh))
  assert.equal(gated.length,2)
  for(const s of gated){
    assert.ok(s.startsWith('response if '+zh+' == true && '))
    assert.ok(s.endsWith(original))
    assert.ok(!s.includes(panel))
  }
})
for(const url of ['https://gbf.game.mbga.jp/#quest/assist','https://game.granbluefantasy.jp/#mypage']){
  test('两开关的四种组合保留原缓存和头像修复 '+new URL(url).host,()=>{
    for(const enabled of [true,false]){
      for(const visible of [true,false]){
        const active=page(url,{zh:enabled,panel:visible})
        assert.equal(active.filter(s=>s.endsWith(original)).length,Number(enabled))
        assert.equal(active.filter(s=>s.includes('id="gbf-b3-display"')).length,Number(visible))
        assert.equal(active.filter(s=>s.includes('gbf-images-beta-v2')).length,1)
        assert.equal(active.filter(s=>s.includes('副本重绑')&&s.includes('b3blob:')).length,1)
        if(!enabled)assert.doesNotMatch(active.join('\n'),/blhx\.danmu9\.com|extension\.user\.js|data-gbf-zh/)
      }
    }
  })
}
test('开关不扩大到账号、支付或带登录参数的 Mobage 页面',()=>{
  for(const path of ['login','payment','?token=fixture']){
    assert.deepEqual(page('https://gbf.game.mbga.jp/'+path,{zh:true,panel:true}),[])
  }
})
