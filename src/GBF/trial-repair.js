// 仅记录本页 B3 已接管的公开图片。映射不持有 Blob，也不落盘。
window.__gbfRepair4 = function({current,assign,target,native,update}) {
  const marker='data-b3-src', maxLinks=1024;
  const links=new Map(),fallbacks=new WeakMap();
  const get=Element.prototype.getAttribute,remove=Element.prototype.removeAttribute;
  const proto=HTMLImageElement.prototype;
  let stats=empty();

  function empty(){
    return {copies:0,old:0,restored:0,failures:0,recovered:0,broken:0};
  }
  function record(url,key) {
    if(!url.startsWith('blob:'))return;
    links.delete(url);
    links.set(url,key);
    if(links.size>maxLinks)links.delete(links.keys().next().value);
  }
  function resolve(value) {
    const key=links.get(value);
    if(key)stats.old++;
    return key;
  }
  function forget(el) {
    fallbacks.get(el)?.();
    if(el.hasAttribute(marker))remove.call(el,marker);
  }
  function stamp(el,job) {
    el.setAttribute(marker,job.key);
  }
  function loaded(job) {
    if(job.repair)stats.restored++;
  }
  // 失败只交还浏览器一次，切换排名或移除 src 时取消旧监听。
  function fallback(el,key) {
    forget(el);
    stats.failures++;
    const snapshot=stats;
    function finish() {
      el.removeEventListener('load',success);
      el.removeEventListener('error',failure,true);
      fallbacks.delete(el);
    }
    function success(){
      finish();
      snapshot.recovered++;
      update();
    }
    function failure(){
      finish();
      snapshot.broken++;
      update();
    }
    fallbacks.set(el,finish);
    el.addEventListener('load',success);
    el.addEventListener('error',failure,true);
    native.set.call(el,key);
  }
  function eligible(el) {
    return el.ownerDocument===document && !el.srcset &&
      el.crossOrigin!=='use-credentials' && !el.closest('picture');
  }
  function restore(el) {
    if(current.has(el)||!eligible(el))return;
    const raw=get.call(el,'src');
    const key=get.call(el,marker);
    if(!key||!target(key))return;
    if(raw&&!raw.startsWith('blob:')&&!el.hasAttribute('data-b3-pending'))return;
    stats.copies++;
    remove.call(el,'data-b3-pending');
    if(raw)remove.call(el,'src');
    if(!assign(el,key,true))native.set.call(el,key);
  }
  function hydrate(root) {
    if(root instanceof HTMLImageElement)return restore(root);
    for(const el of root.querySelectorAll('img[data-b3-src]'))restore(el);
  }
  function wrapClone(owner) {
    const clone=owner.cloneNode;
    owner.cloneNode=function(deep){
      const copy=clone.apply(this,arguments);
      if(copy.ownerDocument===document && (deep||copy instanceof HTMLImageElement))hydrate(copy);
      return copy;
    };
  }
  // 不接管普通网址、第三方 Blob 或正在由 show 处理的失败。
  function expired(event) {
    const el=event.target;
    if(!(el instanceof HTMLImageElement)||!eligible(el)||fallbacks.has(el))return;
    const raw=get.call(el,'src');
    if(!raw?.startsWith('blob:'))return;
    const job=current.get(el);
    if(job?.dispose)return;
    const key=job?.key||links.get(raw);
    if(!key)return;
    event.stopImmediatePropagation();
    if(job&&!job.ready)return;
    stats.old++;
    if(job){
      current.delete(el);
      fallback(el,key);
    } else if(!assign(el,key,true))fallback(el,key);
  }
  function install() {
    // 读取 src 属性时也提供原图地址，让模板复制与 .src 行为保持一致。
    proto.getAttribute=function(name){
      if(typeof name==='string' && name.toLowerCase()==='src'){
        const job=current.get(this);
        if(job)return job.value;
      }
      return get.call(this,name);
    };
    wrapClone(Element.prototype);
    wrapClone(DocumentFragment.prototype);
    document.addEventListener('error',expired,true);
  }
  function rows(){
    return [
      '副本重绑 '+stats.copies+' · 旧链接重绑 '+stats.old,
      '重绑成功 '+stats.restored+' · 图片加载失败 '+stats.failures,
      '原图恢复 '+stats.recovered+' · 回退失败 '+stats.broken
    ];
  }
  return {install,stamp,forget,loaded,resolve,record,hydrate,fallback,rows,reset(){stats=empty();}};
};
