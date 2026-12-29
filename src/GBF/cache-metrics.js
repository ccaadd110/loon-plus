const delivery = [0, 0, 0];
const skipped = {blocked:0, missing:0, expired:0, size:0};
let visibleTiming = 0, missingTransfer = 0, zeroSize = 0;
function classify(entry) {
  if (entry.transferSize > 0) return 1;
  if (entry.responseStatus >= 400) return 2;
  if (entry.deliveryType === 'cache') return 0;
  if (entry.responseStart > 0 && entry.transferSize === 0 && entry.decodedBodySize > 0) return 0;
  return 2;
}
function observeImage(entry) {
  delivery[classify(entry)]++;
  if (entry.responseStart > 0) visibleTiming++;
  if (typeof entry.transferSize !== 'number') missingTransfer++;
  if (entry.transferSize === 0 && entry.decodedBodySize === 0 && entry.encodedBodySize === 0) zeroSize++;
}
function diagnostic() {
  return [
    '计时可见 ' + visibleTiming + ' · 缺传输字段 ' + missingTransfer,
    '大小全零 ' + zeroSize,
    '禁存或重验 ' + skipped.blocked + ' · 无期限 ' + skipped.missing,
    '已过期 ' + skipped.expired + ' · 大小不符 ' + skipped.size
  ].join(String.fromCharCode(10));
}
function freshness(headers, cc, now) {
  const directives = cc.split(',').map(s => s.trim()).filter(s => /^max-age(?:[^a-z0-9_-]|$)/i.test(s));
  if (!directives.length) {
    const end = headers.get('Expires') || '';
    if (!/GMT$/i.test(end)) return NaN;
    return Date.parse(end) - now;
  }
  if (directives.length !== 1) return NaN;
  const match = /^max-age *= *(?:"([0-9]+)"|([0-9]+))$/i.exec(directives[0]);
  if (!match) return NaN;
  const age = headers.get('Age') || '0';
  if (!/^[0-9]+$/.test(age)) return NaN;
  return (Number(match[1] || match[2]) - Number(age)) * 1000;
}
function defaultImageLifetime(headers, key) {
  if (!key.startsWith(cdn + '/assets/') && !key.startsWith(cdn + '/assets_en/')) return 0;
  const cc = headers.get('Cache-Control');
  if (cc !== null && !/^public$/i.test(cc.trim())) return 0;
  const exclude = ['Expires','Pragma','Content-Range','Set-Cookie','Vary'];
  if (exclude.some(k => headers.has(k))) return 0;
  return 1800000;
}
function policy(headers, now, key = '') {
  const cc = headers.get('Cache-Control') || '';
  const pragma = headers.get('Pragma') || '';
  if (/no-cache|no-store|must-revalidate/i.test(cc) || /no-cache/i.test(pragma)) {
    return {expiry:0, reason:'blocked'};
  }
  const ms = freshness(headers, cc, now);
  if (!Number.isFinite(ms)) {
    const ttl = defaultImageLifetime(headers, key);
    return ttl ? {expiry:now+ttl, fallback:true} : {expiry:0, reason:'missing'};
  }
  if (ms <= 0) return {expiry:0, reason:'expired'};
  const versioned = /[/]assets(?:_en)?[/][0-9]+[/]img[/]|[?](?:v|ver|version)=[a-f0-9.-]+$/i.test(key);
  const numbered = /[?][0-9]{9,13}$|[-]s[a-f0-9]{10}[.](?:png|jpg|webp)$/i.test(key);
  return {expiry:now + Math.min(ms, (versioned || numbered ? 30 : 7) * 86400000)};
}
function skipReason(result, now) {
  if (result.reason) return result.reason;
  if (!result.blob.size || result.blob.size > 3 * mb) return 'size';
  return result.expiry <= now ? 'expired' : '';
}
