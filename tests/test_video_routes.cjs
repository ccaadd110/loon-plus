const vm = require('node:vm')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const zlib = require('node:zlib')
const read = name => fs.readFileSync(require('node:path').join(__dirname,'..',name),'utf8')
const plugin = read('Plugins/Bilibili-Plus.lpx')
const script = new vm.Script(read('Scripts/Bilibili-Plus-video.js'))
const lines = plugin.split('[Script]\n')[1].split('\n[MITM]')[0].trim().split('\n')
const rules = lines.map(line => new RegExp(line.split(' ~= /')[1].split('/ then ')[0]))
const group = /tag="Bilibili-Plus-(\w+)"/
assert.equal(new Set(lines.map(l=>l.match(group)[1])).size,5)
const base = 'https://grpc.biliapi.net/bilibili.'
const view = 'app.viewunite.v1.View/', old='app.view.v1.View/'
const reply='main.community.reply.v1.Reply/MainList'
const dyn='app.dynamic.v2.Dynamic/'
const search='polymer.app.search.v1.Search/SearchAll'
const bytes = (...data)=>Buffer.from(data)
const join = (...data)=>Buffer.concat(data)
const vi = i=> i<128?bytes(i):join(bytes((i&127)|128),vi(i>>>7))
const field = (id,data)=>join(vi(id*8+2),vi(data.length),data)
const num = (id,i)=>join(vi(id*8),vi(i))
const nest = (ids,b)=>ids.reduceRight((acc,id)=>field(id,acc),b)
const pad=join(num(91,9),field(83,Buffer.alloc(128,3)),bytes(8),Buffer.alloc(9,255),bytes(1))
function frame(b,c) {
  const data=c?zlib.gzipSync(b):b
  const h=Buffer.alloc(5)
  h[0]=c;h.writeUInt32BE(data.length,1)
  return join(h,data)
}
let calls=0
function run(url,body,opts={}) {
  let count=0,result
  script.runInNewContext({Uint8Array,DataView,
    $request:{url,method:opts.method||'POST'},$response:{status:opts.status||200,body},
    $utils:{gzip:zlib.gzipSync,ungzip:zlib.gunzipSync},$done(r){result=r.body;count++}})
  assert.equal(count,1)
  calls++
  return result
}
function check(path,src,dest) {
  const url=base+path+'?v=2'
  assert.equal(rules.filter(rx=>rx.test(url)).length,1,path)
  for(const c of [0,1]){
    const out=run(url,frame(src,c))
    assert.ok(out,path)
    assert.deepEqual(Buffer.from(out),frame(dest,c),path)
    assert.equal(run(url,out),undefined)
    assert.equal(run(url,frame(src,c),{status:500}),undefined)
    assert.equal(run(url,frame(src,c),{method:'GET'}),undefined)
  }
}
const normal=field(1,join(num(1,1),field(2,pad)))
const promoted=field(1,join(num(1,5),field(6,pad)))
const stock=field(1,field(11,pad))
const game=field(1,join(num(1,4),field(5,pad)))
const mixed=join(game,promoted,normal,stock),good=join(game,normal)
check(view+'View',join(field(7,pad),nest([5,1,2,2,22],mixed),pad),join(nest([5,1,2,2,22],good),pad))
check(view+'AIRelateAsync',join(field(1,pad),nest([2,1,22],mixed),pad),join(nest([2,1,22],good),pad))
check(view+'RelatesFeed',mixed,good)
const dm=join(field(2,pad),field(3,pad),field(4,pad))
const guide=join(field(2,pad),field(3,pad))
check(view+'ViewProgress',join(field(1,join(field(1,pad),guide)),dm),join(field(1,guide),dm))
const legacy=field(28,pad)
for(const path of ['PlayerRelates','RelatesFeed'])check(old+path,join(normal,field(1,legacy)),normal)
check(old+'View',join(field(10,legacy),field(30,pad),field(31,pad),field(41,pad),field(48,pad),pad),pad)
const pin=nest([12,5,2,10],num(1,333))
const pinlink=nest([12,5,1],Buffer.from('https://b23.tv/cm/123'))
const text=nest([12,1],Buffer.from('https://b23.tv/normal'))
const ordinary=join(field(2,pin),field(2,text),field(14,text),field(4,text),field(5,pad),field(6,pad),field(28,num(1,2)),pad)
check(reply,join(ordinary,field(14,pin),field(14,pinlink),field(11,pad),field(28,num(1,3))),ordinary)
check(reply,join(field(4,pin),field(14,text)),field(14,text))
const feed=join(field(1,num(1,15)),normal,field(4,pad))
const clean=join(normal,field(4,pad))
for(const path of ['DynAll','DynVideo']){
  check(dyn+path,field(1,feed),field(1,clean))
  check(dyn+path+'Personal',feed,clean)
}
const result=join(field(4,field(11,pad)),field(4,field(23,pad)),field(11,pad))
check(search,join(field(4,field(25,pad)),result),result)
for(const x of ['community.service.dm.v1.DM/DmView','community.service.dm.v1.DM/DmSegMobile',
  'app.playerunite.v1.Player/PlayViewUnite','app.playurl.v1.PlayURL/PlayView',view+'ViewExtra',
  view+'PlayPause',reply+'More','main.community.reply.v1.Reply/AddReply','main.community.reply.v1.Reply/DetailList']){
  assert.equal(rules.some(rx=>rx.test(base+x)),false)
  assert.equal(run(base+x,frame(mixed,0)),undefined)
}
for(const data of [bytes(1),frame(bytes(0),0),frame(bytes(10,55),0),Buffer.alloc(5242881),join(frame(mixed,0),frame(mixed,0))])
  assert.equal(run(base+view+'RelatesFeed',data),undefined)
for(const l of lines){
  const key=l.match(group)[1]
  assert.ok(l.includes('binary_body_mode=true') && l.includes('requires_body=true') && l.includes('enable='+'$'+'{'+key+'}'))
}
console.log('PASS',calls,'binary checks,',rules.length,'script switches')
