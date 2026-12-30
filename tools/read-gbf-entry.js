// 仅供已授权的 Loon MCP 单次执行。不要作为复写脚本安装。
// 只读取 GBFPlusEntry192，按写入次序返回最多五场，不输出原始存储或绝对时间。
(function () {
  const key='GBFPlusEntry192',now=Date.now()
  const labels=['total','apiCount','apiCoverage','apiLongest','apiFirstByte','apiBody',
    'localCount','localCoverage','fetchCount','fetchCoverage','fetchLongest','fetchHeaders','fetchBody',
    'decodeCount','decodeCoverage','overlap','unobserved','tail','prepared','used','omitted','truncated']
  function valid(item) {
    if (!Array.isArray(item) || !Number.isInteger(item[0])) return false
    if (now<item[0] || now-item[0]>=86400000) return false
    const row=item[1]
    return Array.isArray(row) && row.length===labels.length &&
      row.every(n=>Number.isInteger(n)&&n>=0&&n<=30000)
  }
  function read() {
    const raw=$persistentStore.read(key)
    if (!raw) return []
    const parsed=JSON.parse(raw)
    if (!Array.isArray(parsed)) throw Error()
    const entries=parsed.slice(-5).filter(valid).map(item=>[item[0],item[1]])
    if (!entries.length) $persistentStore.remove(key)
    else if (entries.length!==parsed.length) $persistentStore.write(JSON.stringify(entries),key)
    return entries.map(([t,row])=>{
      const fields={minutesAgo:Math.floor((now-t)/60000)}
      labels.forEach((name,i)=>{fields[name]=row[i]})
      return fields
    })
  }
  try {console.log('GBF192 '+JSON.stringify(read()))}
  catch {console.log('GBF192 unavailable')}
  $done({})
})()
