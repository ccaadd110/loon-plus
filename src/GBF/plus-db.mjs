// 扩展的资源库与个人统计库分离。只在使用相应功能时打开，不升级旧图片库。
export function database(name, setup) {
  let current
  function connect() {
    return new Promise((resolve, reject) => {
      const q = indexedDB.open(name, 1)
      q.onupgradeneeded = () => setup(q.result)
      q.onerror = () => reject(q.error)
      q.onblocked = () => reject(Error('blocked'))
      q.onsuccess = () => {
        const db = q.result
        db.onversionchange = () => { db.close(); current = null }
        db.onclose = () => { current = null }
        resolve(db)
      }
    })
  }
  return () => {
    if (!current) current = connect().catch(error => { current = null; throw error })
    return current
  }
}

export function result(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// WebKit 上所有后续写入均在 IDB 事件内派发，避免等待时事务提前关闭。
export function write(db, names, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite')
    const box = {store: key => tx.objectStore(key), value: null}
    tx.oncomplete = () => resolve(box.value)
    tx.onabort = () => reject(tx.error || Error('abort'))
    try { action(box) } catch (error) { tx.abort(); reject(error) }
  })
}

export function within(job, ms) {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), ms)
    function finish(value) { clearTimeout(timer); resolve(value) }
    job.then(finish, () => finish(null))
  })
}
