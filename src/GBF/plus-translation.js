// 只包裹已识别的汉化 onload 入口。返回 Promise 即停止计时，原游戏回调不计入。
function firstStep(fn,sampleFor,sync){
  return function(...args){
    const sample=sampleFor(args[0]);
    if(!sample)return Reflect.apply(fn,this,args);
    const start=now();
    try{return Reflect.apply(fn,this,args);}
    finally{
      const elapsed=Math.max(0,(sample.end??now())-start);
      add(sync,elapsed);
      if(typeof bridge!=='undefined')bridge.trace?.sync(elapsed,sample.end-sample.start);
    }
  };
}

// 只累计版本化译文发起到 fetch 返回响应头的可见时段。并发读取同一段时间只计一次。
function translationMeter(){
  const dict=/^https:[/][/]blhx[.]danmu9[.]com[/]blhxfy[/]data[/][a-z0-9_./-]+[.](csv|json)[?]lacia=[0-9a-f]{6,64}$/i;
  const shared=bucket(),rest=bucket(),sync=bucket(),total=bucket();
  let active=0,from=0,union=0,longest;
  const clock=t=>union+(active?t-from:0);
  function open(key){
    if(typeof key!=='string'||key.length>512||!dict.test(key))return;
    if(!active++)from=now();
    let done=false;
    return ()=>{
      if(done)return;
      done=true;
      if(!--active)union+=now()-from;
    };
  }
  function mark(){
    const start=now();
    return {start,overlap:clock(start)};
  }
  function finish(sample){
    const end=now(),wall=end-sample.start;
    sample.end=end;
    const covered=Math.max(0,Math.min(wall,clock(end)-sample.overlap));
    add(total,wall);
    if(typeof bridge!=='undefined')bridge.trace?.sync(null,wall);
    add(shared,covered);
    add(rest,wall-covered);
    if(!longest||wall>longest.wall)longest={wall,covered};
  }
  function rows(){
    const worst=longest?ms(longest.covered)+' / '+ms(longest.wall-longest.covered):'—';
    return [
      '译文请求重叠 · 均/慢 '+average(shared),
      '未重叠 · 均/慢 '+average(rest),
      '最慢交回 · 重叠 / 其余 '+worst,
      '汉化首段同步 '+sync.n+' 次 · 均/慢 '+average(sync),
      '译文计至响应头，含本地命中。重叠仅供参考',
      '首段至首次异步返回，未重叠时间也可能含等待'
    ];
  }
  return {open,mark,finish,handler:(fn,sampleFor)=>firstStep(fn,sampleFor,sync),rows,total};
}
