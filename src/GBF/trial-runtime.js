// 内联背景有独立的链接寿命。替换或超额时按最久未用回收，给刚写入样式的图留出绘制时间。
window.__gbfRuntime7 = function(begin=performance.now()) {
  const budget=16*1024*1024,capacity=256;
  const links=new Map();
  const reads=new Map();
  let size=0,retired=0,joined=0,expiring;
  function release(url) {
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function remove(key) {
    const old=links.get(key);
    if(!old)return;
    size-=old.size;
    links.delete(key);
    retired++;
    release(old.link);
  }
  function expire() {
    clearTimeout(expiring);
    const now=Date.now();
    let next=Infinity;
    for(const [key,row] of links) {
      if(row.expiry<=now)remove(key);
      else next=Math.min(next,row.expiry);
    }
    if(Number.isFinite(next))expiring=setTimeout(expire,Math.min(next-now,2147483647));
  }
  function get(key) {
    const row=links.get(key);
    if(!row)return;
    if(row.expiry<=Date.now()){remove(key);return;}
    links.delete(key);
    links.set(key,row);
    return row;
  }
  function accept(key,row) {
    if(!(row.expiry>Date.now()) || row.size>budget) {release(row.link);return;}
    remove(key);
    while(size+row.size>budget||links.size>=capacity)remove(links.keys().next().value);
    size+=row.size;
    links.set(key,row);
    expire();
  }
  function clear() {
    for(const task of waiting.splice(0))task.resolve(null);
    clearTimeout(expiring);
    for(const key of links.keys())remove(key);
    reads.clear();
  }
  function local(key,read) {
    if(reads.has(key)){joined++;return reads.get(key);}
    const job=read(key).finally(()=>{if(reads.get(key)===job)reads.delete(key);});
    reads.set(key,job);
    return job;
  }
  function panel(render) {
    const interval=250;
    let last=-Infinity,timer;
    function paint() {
      clearTimeout(timer);
      timer=null;
      last=performance.now();
      render();
    }
    return force=>{
      if(force===true)return paint();
      if(document.hidden || timer!=null)return;
      const wait=last+interval-performance.now();
      if(wait<=0)paint();
      else timer=setTimeout(paint,wait);
    };
  }
  const waiting=[];
  let running=0,traffic=freshTraffic();
  function freshTraffic(){
    return {peak:0,queued:0,overflow:0,slow:null,errors:0,timeout:0,
      steps:Array.from({length:3},()=>({n:0,sum:0,max:0})),groups:[0,0,0]};
  }
  function resetTransfers(){traffic=freshTraffic();}
  function addStep(step,ms) {
    step.n++;
    step.sum+=ms;
    step.max=Math.max(step.max,ms);
  }
  function phases(task) {
    const now=performance.now(),meter=traffic;
    const wait=now-task.start;
    addStep(meter.steps[0],wait);
    let head;
    return {
      headers(){head=performance.now();},
      body(size){
        const end=performance.now();
        if(head==null)return;
        const first=head-now,body=end-head,total=end-task.start;
        addStep(meter.steps[1],first);
        addStep(meter.steps[2],body);
        meter.groups[task.rank]++;
        if(!meter.slow||total>meter.slow.total){
          meter.slow={rank:task.rank,total,first,body,wait,size};
        }
      }
    };
  }
  function transfer(key,{rank,valid},run) {
    if(waiting.length>=48){traffic.overflow++;return Promise.resolve(null);}
    return new Promise((resolve,reject)=>{
      waiting.push({key,rank,valid,run,resolve,reject,start:performance.now()});
      pump();
      traffic.queued=Math.max(traffic.queued,waiting.length);
    });
  }
  function join(key,priority) {
    joined++;
    const task=waiting.find(row=>row.key===key);
    if(task)task.rank=Math.max(priority,task.rank);
  }
  function pick() {
    let index=0;
    if(performance.now()-waiting[0].start<1000){
      for(let i=1;i<waiting.length;i++){
        if(waiting[i].rank>waiting[index].rank)index=i;
      }
    }
    return waiting.splice(index,1)[0];
  }
  async function launch(task) {
    const meter=traffic;
    running++;
    meter.peak=Math.max(meter.peak,running);
    try {
      const response=await task.run(phases(task));
      if(!response)meter.errors++;
      task.resolve(response);
    } catch(error) {
      if(error?.name==='AbortError')meter.timeout++;
      else meter.errors++;
      task.reject(error);
    } finally {
      running--;
      pump();
    }
  }
  function pump() {
    const limit=document.hidden?2:document.readyState==='loading'?4:6;
    while(waiting.length && running<limit) {
      const task=pick();
      if(!task.valid()){task.resolve(null);continue;}
      launch(task);
    }
  }
  document.addEventListener?.('visibilitychange',pump);
  document.addEventListener?.('DOMContentLoaded',pump,{once:true});
  function slowRows(s) {
    if(!s)return [];
    return ['最慢新图 '+['背景','普通','动画'][s.rank]+' '+ms(s.total)+' · '+Math.round(s.size/1024)+' KiB',
      '插件排队 '+ms(s.wait)+' · 响应头 '+ms(s.first)+' · 读图体 '+ms(s.body)];
  }
  function transferRows(){
    const t=traffic;
    const names=['插件排队','发送至响应头','响应头至读完'];
    return ['新图并发峰值 '+t.peak+' · 排队峰值 '+t.queued,
      '成功 背景/普通/动画 '+t.groups.join(' / '),
      '超时 '+t.timeout+' · 失败 '+t.errors+' · 队满回退 '+t.overflow,
      ...t.steps.map((step,i)=>names[i]+' 均/最慢 '+(step.n?ms(step.sum/step.n)+' / '+ms(step.max):'—')),
      ...slowRows(t.slow),'响应头等待含浏览器排队和缓存'];
  }
  function ms(n){return Number.isFinite(n)?Math.round(n)+' ms':'—';}
  const entries=[];
  let initTime,dbTime,firstPaint,full=false;
  function markInit(){initTime=performance.now()-begin;}
  function markDb(){dbTime=performance.now()-begin;}
  function paintTime(){
    if(!firstPaint)firstPaint=performance.getEntriesByName?.('first-contentful-paint','paint')?.[0]?.startTime;
    return firstPaint;
  }
  // 只保留类别、开始时间和耗时，避免把链接或参数带入报告。
  function asset(e){
    if(!Number.isFinite(e.duration)||e.duration<0)return;
    const type=e.initiatorType;
    if(type!=='script' && type!=='link' && type!=='css')return;
    if(firstPaint && e.startTime>firstPaint)return;
    const name=e.name.split('?')[0];
    const lang=type==='script' && name===document.getElementById?.('gbf-zh-295')?.src;
    const css=name.endsWith('.css');
    if(!lang&&!css&&type!=='script')return;
    if(entries.length>=160){full=true;return;}
    entries.push({group:lang?2:css?1:0,start:e.startTime,time:e.duration});
  }
  function startupRows() {
    const fcp=paintTime(),groups=[[],[],[]];
    for(const row of entries){
      if(row.start<=(fcp||2000))groups[row.group].push(row.time);
    }
    const longest=i=>groups[i].length?ms(Math.max(...groups[i])):'—';
    return [fcp?'首绘前发起的资源':'前 2 秒发起的资源（无首绘时间）',
      'JS '+groups[0].length+' · 最慢 '+longest(0),
      'CSS '+groups[1].length+' · 最慢 '+longest(1),
      '汉化脚本 '+(document.getElementById?.('gbf-zh-295')?'已注入':'未注入'),
      '汉化脚本资源 '+longest(2)+' · B3 同步初始化 '+ms(initTime),
      'B3 启动至图库就绪 '+ms(dbTime),
      (full?'仅前 160 条 · ':'')+'资源耗时可重叠，不含脚本执行归因'];
  }
  // 首绘前让批量背景解码给页面绘制让路。两路消费者共享同一轮等待。
  let sheetFrame,frameYields=0;
  function yieldSheet(){
    if(sheetFrame)return sheetFrame;
    if(frameYields>=3 || document.hidden || !window.requestAnimationFrame || paintTime())return;
    frameYields++;
    let id,timer;
    sheetFrame=new Promise(resolve=>{
      id=window.requestAnimationFrame(resolve);
      timer=setTimeout(resolve,50);
    }).then(()=>{
      clearTimeout(timer);
      window.cancelAnimationFrame?.(id);
      sheetFrame=null;
    });
    return sheetFrame;
  }
  function afterLoad(fn) {
    let timer;
    function finish(){
      clearTimeout(timer);
      window.removeEventListener('load',finish);
      if(window.requestIdleCallback)window.requestIdleCallback(fn,{timeout:700});
      else setTimeout(fn,0);
    }
    if(document.readyState==='complete')return finish();
    timer=setTimeout(finish,6000);
    window.addEventListener('load',finish,{once:true});
  }
  function rows(){
    return ['动态背景 '+links.size+' 张 · '+(size/1048576).toFixed(2)+' / 16 MiB · 回收 '+retired,
      '首绘前背景让帧 '+frameYields+' 次',
      '合并读取和取图 '+joined+' 次',...transferRows(),...startupRows()];
  }
  return {accept,get,local,clear,rows,panel,join,release,transfer,resetTransfers,asset,markInit,markDb,afterLoad,yieldSheet};
};
