// CSS 单独计数。先核对旧图续期资格，仍过期的图片在取图成功后再覆盖。
function classifySheet(entry) {
  if (usable(entry)) return;
  if (entry && entry.expiry <= Date.now()) cssStats.expired++;
  else cssStats.absent++;
}
const tried = new Set();
// 只在同一轮同步发起四次读取，不让事务跨越 await。解码仍由两个消费者处理。
function* sheetReads(id) {
  const keys = [...groups.keys()].sort((a,b)=>Number(observed.has(b))-Number(observed.has(a))).values();
  while (id === epoch && !bypass && used < 8 * mb) {
    const batch = {}, items = [];
    for (let i = 0; i < 4; i++) {
      const next = keys.next();
      if (next.done) break;
      const key = next.value;
      const reading = pictureAt(key,true,batch).catch(() => { failed(); return false; });
      items.push({key,reading});
    }
    if (!items.length) return;
    yield* items;
  }
}
async function loadSheets() {
  const id = epoch;
  if (!db) await ready;
  if (!db || id !== epoch || bypass) return;
  const images = sheetReads(id);
  await Promise.all([prepare(images),prepare(images)]);
}
async function fromLocal({key,reading},id) {
  const value = await reading;
  if (value === false || id !== epoch || bypass) return;
  if (value && !observed.has(key)) await runtime?.yieldSheet();
  if (id !== epoch || bypass) return;
  const entry = renewForUse(key,value);
  classifySheet(entry);
  if (usable(entry)) await bindImage(key,entry,id);
}
function planSheetFill() {
  const id = epoch;
  loading.then(() => {
    if (id !== epoch || bypass || !db || navigator.connection?.saveData) return;
    // 首屏先取正在用的图，其余的排到队尾。
    const fill = () => {
      if (id !== epoch || bypass || full || writeBlocked) return;
      for (const key of groups.keys()) {
        if (!tried.has(key)) schedule(key);
      }
      update();
    };
    setTimeout(()=>runtime?runtime.afterLoad(fill):fill(),1800);
  });
}
