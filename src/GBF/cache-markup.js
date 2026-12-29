function hookMarkup() {
  const element = Element.prototype;
  const styleProto = CSSStyleDeclaration.prototype;
  const host = mob ? 'assets' : cdn.split('//')[1];
  const attr = 'data-gbf-img-b3';
  const cssAttr = 'data-gbf-bg-b3';
  const inner = Object.getOwnPropertyDescriptor(element, 'innerHTML');
  const insert = element.insertAdjacentHTML;
  const write = styleProto.setProperty;
  const get = styleProto.getPropertyValue;
  const setAttr = element.setAttribute;
  const pool = new Map();
  const waiting = new Map();
  let retained = 0;
  let serial = 0;
  function eligible(value) {
    return active() && typeof value === 'string' && value.includes(host);
  }
  function rewriteTag(tag) {
    if (!tag.includes(host) || / (?:srcset|loading|crossorigin|usemap|ismap|onerror|referrerpolicy)(?:[ =>])/i.test(tag)) return tag;
    const image = /^<img /i.test(tag);
    const quoted = /"[^"]*"|'[^']*'| +(src|style) *= *("[^"]*"|'[^']*')/gi;
    return tag.replace(quoted, (part, field, raw) => {
      if (!field) return part;
      const value = raw.slice(1,-1);
      if (image && field.toLowerCase() === 'src' && target(value)) return ' ' + attr + '=' + raw;
      if (field.toLowerCase() === 'style' && background(value)) return ' ' + cssAttr + '=' + raw;
      return part;
    });
  }
  function prepare(el, value) {
    if (!eligible(value) || value.length > 1500000) return value;
    if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' || el.ownerDocument !== document) return value;
    if (/^(?:SCRIPT|STYLE|TEXTAREA|TEMPLATE|TITLE|NOSCRIPT|PICTURE)$/.test(el.tagName)) return value;
    if (/data-gbf-|<(?:script|style|textarea|template|picture|noscript|svg|iframe|math)(?: |>)/i.test(value)) return value;
    return value.replace(/<(?:img|div|span|li|a|p|i) (?:[^<>"']|"[^"]*"|'[^']*')*>/gi, rewriteTag);
  }
  function populate(root) {
    if (!root) return;
    const elements = root.querySelectorAll('img[' + attr + '],[' + cssAttr + ']');
    for (const el of elements) {
      if (el.hasAttribute(attr)) restore(el);
      if (!el.hasAttribute(cssAttr)) continue;
      const value = el.getAttribute(cssAttr);
      el.removeAttribute(cssAttr);
      el.setAttribute('style', value);
    }
  }
  function restore(el) {
    const url = el.getAttribute(attr);
    el.removeAttribute(attr);
    if (el.hasAttribute('src')) return;
    try {
      if (!el.closest('picture') && assign(el, url)) { routed[0]++; return; }
    } catch { faults++; }
    setAttr.call(el, 'src', url);
  }
  function adjust(el, value, apply) {
    const output = prepare(el, value);
    apply(output);
    if (value !== output) populate(el);
  }
  if (inner?.configurable && inner.set) Object.defineProperty(element, 'innerHTML', {
    ...inner, set(v) {
      if (!eligible(v)) return inner.set.call(this,v);
      adjust(this, v, out => inner.set.call(this, out));
    }
  });
  element.insertAdjacentHTML = function(where, v) {
    const outer = /^(?:beforebegin|afterend)$/i.test(where);
    const root = outer ? this.parentElement : this;
    if (!root || root.nodeType !== 1 || !eligible(v)) return insert.call(this, where, v);
    adjust(root, v, out => insert.call(this, where, out));
  };
  function cssUrl(v) {
    if (!eligible(v)) return null;
    const match = /^ *url[(] *["']?([^"'() ]+)["']? *[)] *$/i.exec(v);
    return match && target(match[1]);
  }
  const probe = document.createElement('div').style;
  function shorthand(value) {
    if (!eligible(value) || /[,;!]|var[(]|gradient[(]/i.test(value)) return null;
    write.call(probe,'background','none');
    write.call(probe,'background',value);
    const image = get.call(probe,'background-image');
    if (!cssUrl(image)) return null;
    const blank = value.replace(/url[(][^()]+[)]/i,'none');
    return {image, blank};
  }
  function background(text) {
    if (!eligible(text) || text.length > 2048) return null;
    const fields = text.split(';').filter(s => /^ *background(?:-image)? *:/i.test(s));
    if (fields.length !== 1) return null;
    const name = fields[0].split(':')[0].trim().toLowerCase();
    const value = fields[0].slice(fields[0].indexOf(':')+1).trim();
    if (name === 'background') return shorthand(value);
    return cssUrl(value) && {image:value,blank:'none'};
  }
  function picture(result) {
    const link = URL.createObjectURL(result.blob);
    return new Promise((resolve,reject) => {
      const check = new Image();
      check.onload = () => resolve(link);
      check.onerror = () => { URL.revokeObjectURL(link); reject(Error()); };
      native.set.call(check, link);
    });
  }
  async function makeLink(item) {
    const id = generation;
    const result = await shared(item.key, item.kind);
    if (!result || id !== generation || retained + result.blob.size > 16 * mb) return null;
    const link = await picture(result);
    if (retained + result.blob.size > 16 * mb) { URL.revokeObjectURL(link); return null; }
    retained += result.blob.size;
    if (result.expiry > Date.now()) pool.set(item.key, { link, expiry: result.expiry, id });
    return { link, hit: !result.fresh, old: result.previous, source:result };
  }
  function applyBackground(style, item, fallback) {
    const cached = pool.get(item.key);
    if (cached && cached.id === generation && cached.expiry > Date.now()) {
      write.call(style,'background-image','url("' + cached.link + '")');
      return;
    }
    const token = 'var(--gbf-loading-' + (++serial) + ')';
    write.call(style,'background-image',token);
    if (!waiting.has(item.key)) waiting.set(item.key, makeLink(item).finally(() => waiting.delete(item.key)));
    const id = generation;
    waiting.get(item.key).then(result => {
      if (get.call(style,'background-image') !== token) return;
      if (!result || id !== generation) { write.call(style,'background-image',fallback); return; }
      write.call(style,'background-image','url("' + result.link + '")');
      recordReuse(result.source, item.key);
      if (result.hit) hits[item.kind]++;
      if (result.old) old[item.kind]++;
      update();
    }).catch(() => {
      if (get.call(style,'background-image') === token) write.call(style,'background-image',fallback);
      faults++; update();
    });
  }
  function route(style, value) {
    const item = cssUrl(value);
    if (!item || retained >= 16 * mb) return false;
    routed[1]++;
    applyBackground(style, item, value);
    return true;
  }
  function routeShort(style,value) {
    const bg = shorthand(value);
    if (!bg || retained >= 16 * mb) return false;
    write.call(style,'background',bg.blank);
    cssStats.short++;
    return route(style,bg.image);
  }
  element.setAttribute = function(k, v) {
    const bg = k === 'style' && this.style && background(v);
    if (!bg) return setAttr.call(this, k, v);
    const safe = v.replace(/(^|;) *(background(?:-image)?) *: *([^;]+)/i, (_, sep, field) => sep + field + ':' + bg.blank);
    setAttr.call(this, k, safe);
    if (!route(this.style, bg.image)) setAttr.call(this, k, v);
    else if (bg.blank !== 'none') cssStats.short++;
  };
  styleProto.setProperty = function(k, v, priority) {
    if (k === 'background' && !priority && routeShort(this, v)) return;
    if (k === 'background-image' && !priority && route(this, v)) return;
    return write.call(this, k, v, priority);
  };
  function property(field, key, handler) {
    const desc = Object.getOwnPropertyDescriptor(styleProto, field);
    if (desc && !desc.configurable) return;
    Object.defineProperty(styleProto, field, {
      configurable:true, enumerable:true,
      get:desc?.get || function() {return get.call(this, key);},
      set(v) {
        if (handler(this, v)) return;
        if (desc?.set) desc.set.call(this,v);
        else write.call(this,key,v);
      }
    });
  }
  property('backgroundImage','background-image',route);
  property('background','background',routeShort);
  hookStyleSheets({cssUrl, write, get, picture});
}
