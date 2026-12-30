# Loon Plus

三个可独立订阅的 iOS Loon 插件。用 iPhone 打开下表的「导入」并核对提示。若浏览器未唤起 Loon，长按「订阅地址」复制链接，再在 Loon 插件页按 URL 添加。每次只安装需要的插件。

| 插件 | 版本 | 安装 | 功能 |
| --- | --- | --- | --- |
| Bilibili 去广告 Plus | 0.3.2 | [导入](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2Fccaadd110%2Floon-plus%2Fmain%2FPlugins%2FBilibili-Plus.lpx) · [订阅地址](https://raw.githubusercontent.com/ccaadd110/loon-plus/main/Plugins/Bilibili-Plus.lpx) | 19 项独立开关，覆盖开屏、推荐、暂停、评论、动态、搜索、直播、会员推广、追番与影视页等 |
| 知乎去广告 Plus | 0.6.0 | [导入](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2Fccaadd110%2Floon-plus%2Fmain%2FPlugins%2FZhihu-Reader-Plus.lpx) · [订阅地址](https://raw.githubusercontent.com/ccaadd110/loon-plus/main/Plugins/Zhihu-Reader-Plus.lpx) | 6 个分组开关，覆盖开屏、推荐、关注、热榜、搜索、翻页、正文底部和评论区 |
| GBF Plus | 1.9.1 | [导入](https://www.nsloon.com/openloon/import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2Fccaadd110%2Floon-plus%2Fmain%2FPlugins%2FGBF-SkyLeap-ZH.lpx) · [订阅地址](https://raw.githubusercontent.com/ccaadd110/loon-plus/main/Plugins/GBF-SkyLeap-ZH.lpx) | SkyLeap 汉化、图片去重、场景预测、Wi-Fi 智能预取与性能监控，可选本机战绩、掉落报表和地图辅助 |

## 安装和迁移

- 请先阅读 [Loon 插件说明](https://nsloon.app/docs/Plugin/)。这三个插件都需要复写和 HTTPS 解密。确认理解解密范围并信任来源后再启用。B 站与 GBF 的 Wi-Fi 智能预取还需要开启脚本。仅使用自己设备生成并信任的证书。
- 已安装本地版时，先记下原开关，停用同一应用的本地插件和重复过滤规则，再启用远程版。B 站用户还要停用旧的独立脚本 `Bilibili Plus Video`。0.3.2 已在插件内引用 [远程脚本](Scripts/Bilibili-Plus-video.js)，无需重复添加。保留旧条目可供回退。
- 远程版按上表的固定 URL 获取更新。需要跟随更新时不要固定插件版本。实际刷新时间受 Loon 资源更新设置和网络缓存影响，也可在 Loon 内手动刷新。停用的本地条目仍可能显示 iCloud 文件缺失提示。
- [本地插件压缩包](Loon-Plus-Plugins.zip) 只含三个插件文件。B 站和 GBF 的 Wi-Fi 智能预取仍需联网获取配套脚本。[脚本规则模板](Scripts/Bilibili-Plus-video.conf) 使用插件参数，无需单独安装。

## 数据范围和使用提示

| 插件 | Loon 解密的主机 | 检查方法 |
| --- | --- | --- |
| Bilibili | `app.bilibili.com`、`grpc.biliapi.net`、`app.biliapi.net`、`app.biliapi.com`、`api.live.bilibili.com`、`api.bilibili.com`、`api.biliapi.net` | 播放普通视频，检查滚动弹幕、相关推荐和评论翻页。检查暂停、直播、追番、影视页及会员入口。规则跳过普通弹幕和播放地址接口。 |
| 知乎 | `api.zhihu.com` | 打开多回答问题，检查上滑翻页及评论框上方的广告位。 |
| GBF | `game.granbluefantasy.jp`、`gbf.game.mbga.jp`、`prd-game-a-granbluefantasy.akamaized.net` | 在 SkyLeap 完整刷新游戏首页，检查技能翻译和贴边的延迟按钮。 |

Loon 可读取上述主机的 HTTPS 内容。导入远程版意味着信任后续发布的规则和代码。请定期检查更新。上游接口变化可能导致过滤失效。

GBF 属于非官方测试插件。启用汉化时，第三方脚本可访问游戏页面，使用前请自行评估账号风险。插件在线引用 [biuuu/BLHXFY](https://github.com/biuuu/BLHXFY) 2.9.5，保留完整性校验。译文来自 [BLHXFY 翻译组](https://github.com/BLHXFY-Group/BLHXFY)，遵循 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)。仓库不打包翻译词库、汉化脚本或游戏素材。图标以外部链接引用，各应用名称和图标归各自权利人所有。本项目与相关平台无隶属关系。

### 知乎去广告 Plus 0.6.0

沿用旧版 4 个参数名，新增 2 个可选开关。仅解密 `api.zhihu.com`。从临时增量版升级后请停用临时增量，避免重复处理。

| 开关 | 初始状态 | 范围 |
| --- | --- | --- |
| 开屏、横幅与弹窗 | 开 | 过滤启动广告、首页横幅、悬浮图标和商业弹窗。 |
| 推荐、关注、热榜与搜索广告 | 开 | 过滤信息流广告、品牌推广和标有广告的普通卡片。 |
| 回答翻页广告 | 开 | 过滤翻页广告卡和列表中的广告字段。上滑异常时可单独关闭。 |
| 回答、文章底部与评论区广告 | 开 | 过滤正文下方及评论区顶部的广告，保留普通评论。 |
| 精简会员推广 | 关 | 隐藏我的页面和会员页中的营销横幅，保留会员入口和权益。 |
| 精简推荐内容 | 关 | 隐藏首页盐选推荐卡片、相关提问、搜索预设词和推荐查询。 |

为保留上滑入口，翻页结果全是广告时会保留原列表。

### Bilibili 去广告 Plus 0.3.2

19 项过滤默认开启，在插件详情中分别调整。升级后请退出旧播放页再打开。过滤「播放过程推广素材」处理视频进度中的推广，「播放页广告素材」仅处理素材接口。追番和影视各有开关，按广告标记和商业跳转过滤，保留普通卡片。关闭某一开关只停用对应过滤，主机解密范围保持不变。需要停止该插件的全部处理时，请停用插件。

### GBF Plus 1.9.1

更新订阅后，在 SkyLeap 完整刷新游戏首页。轻点屏幕边缘的延迟按钮（暂时没有样本时显示 `GBF`），打开「资源 · 战绩 · 掉落 · 地图」。设置变更需要重新加载游戏页，旧标签里的脚本会继续运行到该页面关闭或刷新。

| 功能 | 默认 | 用法 |
| --- | --- | --- |
| 启用简体中文汉化 | 开 | 沿用带完整性校验的 BLHXFY 2.9.5 |
| 显示性能监控悬浮窗 | 开 | 收起看最近 5 次有效请求的中位数和慢请求提示。拖动可换边并记住位置。轻点可查看图片数、诊断和增强面板，也可重置位置 |
| 资源缓存增强 | 开 | 按场景自动调节预热数量和容量，显示实际收益。复用符合条件的语音、音效和版本化译文 |
| Wi-Fi 智能预取 | 开 | 需同时开启资源缓存增强。按已加载的公开素材清单，单次进入场景最多 4 张、2 MiB，每页最多 6 MiB |
| 战斗与掉落统计 | **关** | 开启后显示按日、按月、按副本的战绩和稀有掉落 |
| 肉鸽地图辅助 | **关** | 实验功能。打开地图后选目标，查看已知连线上的最少步数和下一步 |

在「资源」查看主页、救援、编成和战斗的预热收益。每个场景最多记住 128 个常用图索引，初始上限为 12 张、1 MiB。每 3 轮有效样本按实际利用率和遗漏原因调整，上限在 4–48 张、0.5–3 MiB 之间。场景预热只用本机图库，联网取新图有单独的开关。完整刷新后保留索引和调整结果，重新统计本页用量。「清空 B3」会一并清除图片、索引与调整结果。

1.9.1 在主页和结算时预热已学到的救援图片，在救援、选择召唤石和编成等页面准备战斗图，在战斗中准备结算图。版本相同的译文可以合并读取。「诊断」会显示译文请求和汉化交回等待的重叠时间。大动画贴图使用独立额度，优先保留重复显示的常用小图。「资源」会显示实际使用量、提前量、暂未用到的图体大小、进入战斗至攻击按钮可见的估算耗时。

启用 Wi-Fi 智能预取后，[配套脚本](Scripts/GBF-Plus-wifi.js)通过 Loon 在设备上判断当前网络。游戏页面只收到是否允许的标记，网络名称不会写入日志或传给页面。未确认时跳过。手机热点可能被识别为 Wi-Fi，流量敏感时可关闭这项并完整刷新。

战斗和地图功能只在开启时读取对应的游戏响应。战绩保存在该游戏域名下，地图只在当前页面内存中显示。请先了解[记录范围、清理、回退和实测方法](src/GBF/README.md)。插件不代替玩家操作。

#### 性能监测

打开「显示性能监控悬浮窗」，完整刷新游戏，轻点延迟按钮进入「诊断」。点「开始对比」清零本轮统计，再点击救援、进入战斗或返回主页。整页导航和页内路由分开统计。

- 点击和切页按页面内容变化后的两帧估算，静默 160 ms 确认，最多观察 5 秒。连续点击、切后台会中断样本。纯 Canvas 动画、仅样式变化或整页跳转可能无法测到。
- 汉化统计锁定版本的同源 XHR 从载入到交还游戏回调的时间，含异步等待。浏览器支持时另列长帧中可归因的脚本时长。帧间隔仅在前台操作时采样。
- 瀑布统计最近 20 条合格同源接口的时间重叠，展示末 6 条。接口先后发生不代表相互依赖。新增诊断仅保留本页内存中的分类、时间和计数，不上传数据。

## 开发与检查

- [src](src/) 存放插件模板和 GBF 源码。GBF 的模板仅供构建，导入时请使用 [Plugins](Plugins/) 目录中的成品。
- [Scripts](Scripts/) 存放 B 站脚本源码及匹配规则，以及 GBF 的 Wi-Fi 许可脚本。构建工具把本地脚本路径改为本仓库的远程地址。维护分支或仓库名变动时请同步修改链接。
- [tests](tests/) 存放 B 站和知乎测试。GBF 模块测试与源码在同一目录。测试使用合成样本，不需要账号或设备。

构建时使用 Python 3.11 以上、Node.js 26、esbuild 0.27.7 和 jq 1.8.2。将两项工具加入 PATH，或设置 `ESBUILD_BINARY_PATH` 和 `JQ_BINARY_PATH`。在根目录运行下列命令。

```sh
python tools/build.py --check
python tools/build.py
```

第一条在临时目录重建插件、执行离线测试并比对已发布文件和压缩包。第二条在测试通过后写入成品并生成压缩包。修改 GBF 版本时同步维护 `src/GBF/build-preview.mjs`。离线测试不代替手机实测。
