// 在动态片段解析前接管简单图片，避免在浏览器已请求后再抓一份。
function interceptFragments() {
  const make = Range.prototype.createContextualFragment;
  if (!make) return;
  Range.prototype.createContextualFragment = function(value) {
    const node = this.startContainer;
    const root = node.nodeType === 1 ? node : node.parentElement;
    if (!root || root.closest('picture,template,svg,math')) return make.call(this,value);
    const html = prepare(root,value);
    const fragment = make.call(this,html);
    if (html !== value) populate(fragment);
    return fragment;
  };
}
interceptFragments();
