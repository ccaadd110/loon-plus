// 仅供已授权的 Loon MCP 单次执行。只返回性能数值，不输出原始时间、合并标记或修订号。
{
  const now=Date.now()
  const labels=['total','apiCount','apiCoverage','apiLongest','apiFirstByte','apiBody',
    'localCount','localCoverage','fetchCount','fetchCoverage','fetchLongest','fetchHeaders','fetchBody',
    'decodeCount','decodeCoverage','overlap','unobserved','tail','prepared','used','omitted','truncated']
  const fields=[...labels,null,null,null,
    'origin','ready','routeAt','probeAt','firstCall','resourceAt',
    'sentAt','firstByteAt','firstEndAt','openCalls','jsCount','jsCoverage',
    'jsMax','animCount','animCoverage','animMax','preJs','preAnim',
    'preUnion','preOther','preFrameGap','preLongTask','stageAt','canvasAt',
    'responseToButton','lost','warmMs','laterPrepared','laterUsed','laterOmitted',
    'attackCount','attackMean','attackMax','skillCount','skillMean','skillMax',
    'resultCount','resultMean','resultMax','rescueCount','rescueMean','rescueMax',
    'resultAfterRoute','rescueAfterRoute','firstKind','startCallAt','startEndAt','beforeSend',
    'firstOpenAt','docHead','docEnd','installed','afterDocument',
    'zhResourceEnd','zhLoad','zhWindow','zhAttributed','zhCalls','zhSyncMax','zhWallMax',
    'interactive','domReady','loopMax','loopSlow','loopFrom','loopTo','deferred','warmSlices','linked',
    'parseMs','deferMs','dispatchMs','requireMs','configMs','mainMs','gameCssMs','translationMs',
    'gameScriptMs','outsideScriptMs','outsideCssMs','priority','imageHolds','scriptHints',
    'jsLocal','jsTransfer','jsUnknown','jsRepeat','cssLocal','cssTransfer','cssUnknown','cssRepeat']
  const direct=['format','duration','ttfb','receive','resultReady','call','status','prepare','source','earlyMs']
  function valid(item,size) {
    if (!Array.isArray(item) || !Number.isInteger(item[0])) return false
    if (now<item[0] || now-item[0]>=86400000) return false
    const row=item[1]
    return Array.isArray(row) && (row.length===size||size===fields.length&&[78,94,108,9,10].includes(row.length)) &&
      row.every(n=>Number.isInteger(n)&&n>=0&&n<=30000)
  }
  function read(key,size,count) {
    const raw=$persistentStore.read(key)
    if (!raw) return []
    const parsed=JSON.parse(raw)
    if(!Array.isArray(parsed))throw Error()
    const rows=parsed.slice(-count).filter(item=>valid(item,size)).map(([t,v])=>[t,v])
    if(!rows.length)$persistentStore.remove(key)
    else if(rows.length!==parsed.length)$persistentStore.write(JSON.stringify(rows),key)
    return rows
  }
  function unpack([t,row]) {
    const data={minutesAgo:Math.floor((now-t)/60000)}
    row.forEach((v,i)=>{
      if(fields[i])data[fields[i]]=i>=25&&v===30000?null:v
    })
    data.version=({116:'1.9.6',108:'1.9.5',94:'1.9.4',78:'1.9.3',22:'1.9.2'})[row.length]
    return data
  }
  function unpackDirect([t,row]) {
    const data={minutesAgo:Math.floor((now-t)/60000)}
    row.forEach((v,i)=>{data[direct[i]]=v===30000?null:v})
    return data
  }
  function metrics(rows,key) {
    const values=rows.map(row=>row[key]).filter(Number.isFinite).sort((a,b)=>a-b)
    const n=values.length
    if(!n)return {n}
    const median=(values[(n-1)>>1]+values[n>>1])/2
    return {n,median,p95:values[Math.ceil(n*0.95)-1]}
  }
  function spread(rows,key) {
    const stats=metrics(rows,key)
    if(!stats.n)return stats
    const values=rows.map(r=>r[key]).filter(Number.isFinite)
    const deviations=values.map(v=>({delta:Math.abs(v-stats.median)}))
    return {...stats,mad:metrics(deviations,'delta').median,max:Math.max(...values),
      slow1500:values.filter(v=>v>=1500).length}
  }
  function compare(rows,quick) {
    const groups={}
    function add(key,data,fields) {
      const out=groups[key]={}
      for(const name of fields)out[name]=spread(data,name)
    }
    const label=r=>r.version+'/'+(r.origin||0)
    for(const key of new Set(rows.map(label)))add(key,rows.filter(r=>label(r)===key),
      ['ready','firstCall','afterDocument','apiLongest'])
    for(const format of [1,2]){
      const list=quick.filter(r=>r.format===format)
      if(list.length)add(format===1?'1.9.5/quick':'1.9.6/quick',list,['duration','resultReady'])
    }
    return groups
  }
  function cacheStats() {
    const stats={js:[0,0,0],css:[0,0,0]}
    for(const cdn of ['gbf','granbluefantasy'])for(let i=0;i<4;i++){
      const name='GBFPlusBoot196.'+cdn+'.'+i+'.index'
      try{add(stats[i===3?'css':'js'],JSON.parse($persistentStore.read(name)))}catch{}
    }
    return stats
  }
  function add(data,v) {
    if(!v||!Number.isSafeInteger(v.until)||v.until<=now)return
    if(![v.hits,v.writes].every(n=>Number.isInteger(n)&&n>=0&&n<=1000000))return
    data[0]++
    data[1]+=v.hits
    data[2]+=v.writes
  }
  function report() {
    const old=read('GBFPlusEntry192',labels.length,5)
    const fresh=read('GBFPlusEntry193',fields.length,20)
    const recent=old.concat(fresh).sort((a,b)=>a[0]-b[0]).slice(-20)
    const rows=recent.filter(item=>item[1].length>10).map(unpack)
    const quick=recent.filter(item=>item[1].length<=10).map(unpackDirect)
    const summary={}
    for(const key of ['parseMs','deferMs','dispatchMs','ready','docEnd','afterDocument','firstCall','preOther','beforeSend','startCallAt','responseToButton',
      'attackMean','loopMax','zhWindow','zhSyncMax','skillMean','resultMean','rescueMean','resultAfterRoute','rescueAfterRoute']){
      summary[key]=metrics(rows,key)
    }
    const priorities={}
    for(const {priority} of rows)if(priority)priorities[priority]=(priorities[priority]||0)+1
    return {summary,rows,priorities,quick,byVersion:compare(rows,quick),bootCache:cacheStats(),quickSummary:metrics(quick,'duration')}
  }
  try {console.log('GBF196 '+JSON.stringify(report()))}
  catch {console.log('GBF196 unavailable')}
  $done({})
}
