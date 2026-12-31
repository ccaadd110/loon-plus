// 构建完整的本机预览包。沿用正式文件名，单独存放，避免覆盖已验证的发布包。
import {execFileSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {buildPlus,releaseVersion as version} from './plus-build.mjs'

const dir=new URL('trial/'+version+'/',import.meta.url)
const target=new URL('GBF-SkyLeap-ZH.lpx',dir)
const base=execFileSync(process.execPath,['build-cache.mjs','--release','--test-base'],{
  cwd:new URL('.',import.meta.url),encoding:'utf8'
})
const output=buildPlus(base)
assert.ok(output.includes('#!version = '+version))
assert.ok(output.split('\n').every(line=>Buffer.byteLength(line)<=32766))
assert.ok(output.includes('常用图 ')&&output.includes('CSS 本地读取 '))
assert.ok(output.includes('自适应预热') && output.includes('gbf-plus-budget-v1:'))
assert.ok(output.includes('免前台读库') && output.includes('预热场景'))
assert.ok(output.includes('提前就绪并用到') && output.includes('wifiPrefetch'))
assert.ok(output.includes('译文内存复用') && output.includes('译文请求重叠'))
assert.ok(output.includes('慢请求提示 8 秒') && output.includes('已在内存 '))
assert.ok(output.includes('副本重绑')&&output.includes('原图恢复'))
assert.equal(output.split('response if ${enableZH} == true && ').length,4)
assert.equal(1,output.split('<link rel="preload" as="script"').length-1)
for (const label of ['显示等待估算','首屏 · 整页导航','驻留解码图前三','最慢分类','操作与切页','同源接口瀑布','汉化 XHR 交回','前台帧间隔']) assert.ok(output.includes(label))
mkdirSync(dir,{recursive:true})
if(existsSync(target)){
  assert.ok(readFileSync(target,'utf8')===output,'已有不同的同版本预览包，请递增版本')
}else{
  writeFileSync(target,output,{flag:'wx'})
}
console.log(target.pathname)
