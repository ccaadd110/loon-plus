// 只对插件的专用空请求作本机回答。SSID 不离开 Loon，不输出、存储或转发配置。
(function () {
  function onWifi() {
    try {
      const raw=$config.getConfig()
      const config=typeof raw==='string'?JSON.parse(raw):raw
      if (!config || typeof config.ssid!=='string') return false
      const name=config.ssid.trim().toLowerCase()
      return !!name && !/^(?:cellular|mobile|wwan|cell|[2-6]g|lte|unknown|<unknown ssid>|none|null|undefined|no[- _]?ssid|default|未知|蜂窝.*|移动数据)$/.test(name)
    } catch {return false}
  }
  const headers={'Cache-Control':'no-store','Content-Type':'text/plain','X-GBF-Plus':'wifi-v1'}
  $done({response:{status:200,headers,body:onWifi()?'1':'0'}})
})()
