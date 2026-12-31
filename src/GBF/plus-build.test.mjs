import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {execFileSync} from 'node:child_process'
import {Script} from 'node:vm'
import {buildPlus} from './plus-build.mjs'
import {officialPlugin} from './trial-build.mjs'

const base=execFileSync(process.execPath,['build-cache.mjs','--release','--test-base'],{
  cwd:new URL('.',import.meta.url), encoding:'utf8'
})
const old=officialPlugin(base)
const output=buildPlus(base)
const switches=['enableZH','showPanel','assetsPlus','trackRuns','mapGuide','wifiPrefetch','localReport']
function rules(plugin) {
  return plugin.split('\n').filter(row=>row.startsWith('response if ') && row.includes('body.replace('))
}

function select(url,opts) {
  return rules(output).filter(row=>{
    const enabled=switches.every((name,i)=>!row.includes('$'+'{'+name+'}')||opts[i])
    return enabled && new RegExp(row.match(/~= \/(.+?)\/ then/)[1]).test(url)
  }).join('\n')
}

test('1.3 至 1.9 分阶段构建且规则可解析',()=>{
  for(const k of [3,4,5,6,7,8,9]) {
    const p=k===9?output:buildPlus(base,k)
    assert.ok(p.includes('#!version = '+(k===9?'1.9.6':k===6?'1.6.1':'1.'+k+'.0')))
    assert.equal(k>=6,p.includes('gbf-plus-dock-v1'))
    assert.equal(k>=7,p.includes('免前台读库'))
    assert.equal(k>=8,p.includes('gbf-plus-budget-v1:'))
    assert.equal(k>=9,p.includes('wifiPrefetch = switch,true,'))
    assert.equal(k>=9,p.includes('GBF-Plus-wifi.js?v=1.9.6'))
    assert.ok(p.includes('assetsPlus = switch,true,'))
    assert.equal(k>=4,p.includes('trackRuns = switch,false,'))
    assert.equal(k>=5,p.includes('刻之流砂'))
    assert.equal(k>=6,p.includes('mapGuide = switch,false,'))
    for(const row of rules(p)) {
      assert.ok(Buffer.byteLength(row)<=32766)
      for(const match of row.matchAll(/<script>(.+?)<\/script>/g)) new Script(match[1])
    }
  }
})

test('保留所有解密域名、汉化、图标、样式及缓存响应头',()=>{
  const common=body=>body.split('\n').filter(line=>/^(hostname|#!icon) = |gbf-zh-295" src|data-gbf-sheet type=|response.header.set/.test(line))
  const expected=common(old).map(v=>v.startsWith('hostname = ')?v+', prd-game-a-gbf.akamaized.net':v)
  assert.deepEqual(expected,common(output))
  assert.equal(2,output.split('GBF-Plus-static.js?v=1.9.6').length-1)
  assert.ok(output.includes('localReport = switch,false,') && output.includes('GBF-Plus-entry.js?v=1.9.6'))
  assert.equal(7,output.split('\n').filter(line=>line.includes(' = switch,')).length)
  assert.equal(1,output.split('\n').filter(line=>line.includes('gbf-plus-battles-v1')).length)
})

test('双入口各 128 种开关组合，关闭战绩和地图后不注入相应观察器',()=>{
  for(const host of ['https://gbf.game.mbga.jp/','https://game.granbluefantasy.jp/']) {
    for(let mask=0;mask<128;mask++) {
      const opts=switches.map((_,i)=>!!(mask&(1<<i)))
      const p=select(host,opts)
      assert.ok(p.includes('gbf-images-beta-v2') && p.includes('副本重绑') && p.includes('还原独立图片'))
      assert.equal(opts[0],p.includes('extension.user.js'))
      assert.equal(Number(opts[0]),p.split('<link rel="preload" as="script"').length-1)
      if(opts[0]) {
        const attr=p.match(/<script defer id="gbf-zh-295" src="([^"]+)" (integrity="[^"]+" crossorigin="anonymous" referrerpolicy="no-referrer")/)
        assert.ok(p.includes('href="'+attr[1]+'" '+attr[2]))
      }
      assert.equal(opts[2],p.includes('require-config.js'))
      assert.equal(opts[1],p.includes('plus-entry'))
      assert.equal(opts[1],p.includes('gbf-plus-dock-v1'))
      assert.equal(opts[1],p.includes('译文请求重叠'))
      assert.equal(opts[2],p.includes('译文内存复用'))
      assert.equal(opts[2],p.includes('gbf-plus-resources-v1'))
      assert.equal(opts[2],p.includes('免前台读库'))
      assert.equal(opts[2],p.includes('gbf-plus-scene-v1:'))
      assert.equal(opts[2],p.includes('gbf-plus-budget-v1:'))
      assert.equal(opts[2],p.includes('遗漏常用图'))
      assert.equal(opts[3],p.includes('gbf-plus-battles-v1'))
      assert.equal(opts[3],p.includes('result_data'))
      assert.equal(opts[2],p.includes('预取已读'))
      assert.equal(opts[2]&&opts[5],p.includes('.wifi=!0'))
      assert.equal(opts[2]&&opts[6],p.includes('X-GBF-Metrics'))
      assert.equal(opts[4],p.includes('current_node_id'))
      assert.equal(opts[4],p.includes('move_node'))
    }
  }
})

test('不扩大到登录、支付、API JSON 或带敏感参数的请求',()=>{
  for(const tail of ['login','payment','?token=dummy','result/content/index/123','arcarum3/dungeon/content/index/0']){
    assert.equal('',select('https://gbf.game.mbga.jp/'+tail,switches))
  }
})
