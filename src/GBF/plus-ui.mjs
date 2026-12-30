export function el(tag,text,cls) {
  const node=document.createElement(tag)
  if (text!=null) node.textContent=text
  if (cls) node.className=cls
  return node
}
export function btn(text,act,cls) {
  const node=el('button',text,cls)
  node.type='button'
  node.onclick=act
  return node
}
export function note(text) {return el('p',text,'memo')}
export function line(name,value) {
  const div=el('div',null,'pair')
  div.append(el('span',name),el('strong',value))
  return div
}
export function picker(title,items,onPick) {
  const select=el('select')
  select.setAttribute('aria-label',title)
  for (const {value,text,selected} of items) {
    const option=el('option',text)
    option.value=value
    option.selected=!!selected
    select.append(option)
  }
  select.onchange=()=>onPick(select.value)
  return select
}
export function confirmClear(text,remove,refresh) {
  const button=btn(text,async()=>{
    if (!window.confirm('确定'+text+'？此操作只影响当前游戏域名，无法撤销。')) return
    button.disabled=true
    try {await remove(); refresh()} catch {button.textContent='清除失败，请重试'}
    finally {button.disabled=false}
  },'remove')
  return button
}

export function skin() {
  return el('style',[
    'section button.plus-entry{background:#164865;color:#8ef1de;padding:7px 9px;margin:5px 0;width:100%;text-align:left}',
    'section.plus{width:min(304px,85vw);max-height:min(64vh,570px);overflow:auto;box-sizing:border-box;padding:0 12px 12px;border:1px solid #47708b;box-shadow:0 6px 24px #07172860;background:#102b42f8;border-radius:14px;color:#f5fbff;white-space:normal}',
    '.plus *{box-sizing:border-box}.plus [hidden]{display:none}.plus header{position:sticky;top:0;background:#102b42;z-index:1;padding:9px 0 6px;border-bottom:1px solid #38576c}',
    '.plus button{font-weight:600;padding:5px 9px;margin:0;min-height:33px;color:#ecf7ff;background:#254b67;border-radius:8px}',
    '.plus .row{display:flex;gap:4px;align-items:center;justify-content:space-between}.plus .tabs{display:flex;gap:4px;margin-top:7px}.plus .tabs button{flex:1;padding:5px 3px}',
    '.plus .active{color:#072d36;background:#77e8d1}.plus button:disabled{opacity:.45}.plus .remove{color:#ffc9bb;border:1px solid #905a52;background:transparent;margin-top:8px}',
    '.plus .body{padding:10px 0 0;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.plus h3{font:600 14px/1.5 system-ui;color:#95e7dd;margin:10px 0 5px}',
    '.plus .pair{display:flex;justify-content:space-between;padding:6px 0;gap:8px;border-bottom:1px solid #ffffff18;align-items:baseline}',
    '.plus strong{flex-shrink:0;max-width:65%;color:#a9f1dd;text-align:right}.plus .memo{font:12px/1.55 system-ui;color:#c4d7e3;margin:7px 0}',
    '.plus select{display:block;font:16px/1.4 system-ui;color:#e9f5ff;width:100%;min-height:35px;border-radius:8px;background:#20425c;padding:6px;border:1px solid #466882;margin:8px 0}',
    '.plus details{margin:8px 0}.plus summary{cursor:pointer;color:#b0f2ed;padding:5px 0}.plus svg{width:100%;background:#0b2234;border-radius:10px;display:block;margin-top:8px}',
    '.plus .hero{background:#164660;padding:8px 10px;border-radius:10px;margin:8px 0;line-height:1.7}.plus .hero b{color:#8befd6;font-size:17px}',
    '.plus textarea{font:16px/1.35 system-ui;width:100%;height:76px;user-select:text;-webkit-user-select:text}'
  ].join(''))
}
