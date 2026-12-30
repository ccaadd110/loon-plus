function category(input,trace) {
  try {
    let source;
    if (typeof input === 'string' || input instanceof URL) source=input;
    else if (typeof Request !== 'undefined' && input instanceof Request) source=input.url;
    else return;
    const url=new URL(source,document.baseURI);
    if (url.origin!==location.origin) return;
    const path=apiPath({initiatorType:'fetch',name:url.origin+url.pathname});
    if (path) return {name:gameType(path),kind:trace?.phase(path)};
  } catch {}
}
function outcome(code,name) {
  if (name==='AbortError'||name==='abort') return 'cancel';
  if (name==='TimeoutError'||name==='timeout') return 'timeout';
  if (name==='error'||!code) return 'network';
  if (code>=500) return 'server';
  if (code>=400) return 'client';
  return '';
}

function observeFetch(hooks){
  const {getPanel,enabled,recorder}=hooks;
  function nonGame(send,args) {
    const end=getPanel()?.translation?.(args[0]);
    if(!end)return send();
    try {
      const pending=send();
      pending.then(end,end);
      return pending;
    } catch(error){end();throw error;}
  }
  function fetchHook() {
    const original=window.fetch;
    if(typeof original!=='function')return;
    window.fetch=function(...args) {
      const kind=category(args[0],hooks.trace);
      if(!kind)return nonGame(()=>Reflect.apply(original,this,args),args);
      const record=recorder(kind);
      let pending;
      try { pending=Reflect.apply(original,this,args); }
      catch(err){record(0,'error');throw err;}
      pending.then(r=>{if(r.type!=='opaque'&&r.type!=='opaqueredirect')record(r.status);},
        e=>record(0,e?.name)).catch(()=>{});
      return pending;
    };
    enabled.push('Fetch');
  }
  fetchHook();
}
function observeXHR(hooks){
  const {getPanel,enabled,recorder,kinds}=hooks;
  function listen(xhr,record) {
    const events=['load','error','abort','timeout','loadend'];
    function clear(){
      for(const type of events)xhr.removeEventListener(type,done,true);
    }
    function done(e){
      clear();
      try { record(xhr.status,e.type); getPanel()?.received(e); } catch {}
    }
    for(const type of events)xhr.addEventListener(type,done,true);
    return clear;
  }
  function xhrHook() {
    const proto=window.XMLHttpRequest?.prototype;
    if(!proto)return;
    const {open,send}=proto;
    proto.open=function(...args) {
      const result=Reflect.apply(open,this,args);
      const meta=category(args[1],hooks.trace);
      if(meta) meta.open=performance.now();
      kinds.set(this,meta);
      return result;
    };
    proto.send=function(...args) {
      const kind=kinds.get(this);
      if(!kind)return Reflect.apply(send,this,args);
      const record=recorder(kind);
      const clear=listen(this,record);
      try { return Reflect.apply(send,this,args); }
      catch(err){clear();record(0,'error');throw err;}
    };
    enabled.push('XHR');
  }
  xhrHook();
}

// 仅保留同源游戏接口的分类和数字。请求和响应体都由原调用方处理。
function watchErrors(getPanel=()=>null,trace) {
  const kinds = new WeakMap();
  let stats = empty();
  const enabled = [];
  function empty() {
    return {total:0,client:0,server:0,network:0,timeout:0,cancel:0,last:''};
  }
  function recorder(meta) {
    const current=stats,start=performance.now(),kind=meta.name;
    let call;
    try {call=trace?.sent(meta,start);} catch {}
    const end=getPanel()?.begin();
    return (code,name)=>{
      if(call)call.finished=true;
      end?.();
      if(current!==stats)return;
      const key=outcome(code,name);
      current.total++;
      if(key) current[key]++;
      if(key && key!=='cancel'){
        const text=key==='timeout'?'超时':key==='network'?'网络失败':'HTTP '+code;
        current.last=kind+' · '+text+' · '+Math.round(performance.now()-start)+' ms';
      }
      try { update(); } catch {}
    };
  }
  function rows(){
    const s=stats;
    return [
      '接口诊断 '+(enabled.join(' / ')||'不可用')+' · 完成 '+s.total,
      'HTTP 4xx '+s.client+' · 5xx '+s.server,
      '网络失败 '+s.network+' · 超时 '+s.timeout+' · 取消 '+s.cancel,
      '上次失败 '+(s.last||'无'),
      '仅统计同源接口，不检查响应正文'
    ];
  }
  const hooks={getPanel,enabled,recorder,kinds,trace};
  try {observeFetch(hooks);} catch {}
  try {observeXHR(hooks);} catch {}
  return {rows,kindOf:x=>kinds.get(x)?.name,reset(){stats=empty();}};
}
