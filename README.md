# Loon Plus

从这里下载 Bilibili 去广告 Plus、知乎去广告 Plus 和 GBF Plus 的本地插件。适用于 iPhone 上已安装插件，提示找不到 iCloud 源文件的情况。

**[下载三个插件的压缩包](Loon-Plus-Plugins.zip)** · [查看单个插件](Plugins/) · [B 站配套脚本和规则](Scripts/)

## 补齐 iCloud 源文件

1. 在 iPhone 上用有权限的账号登录 GitHub，点开上面的压缩包，再点下载原始文件的按钮。
2. 在「文件」App 中轻点压缩包解压。选中里面的三个 `.lpx` 文件，放到「iCloud 云盘 → Loon → Plugins」目录下。文件应直接位于 Plugins 里，不要多套一层目录。若已有同名文件，先核对版本并保留较新的副本。
3. 等待 iCloud 完成同步，重新进入 Loon 查看。无需删除已安装的插件。若提示仍在，检查文件是否能在这台 iPhone 上打开，以及文件名是否多了编号、空格或 `.txt` 后缀。

## 版本和源文件

| 插件 | 版本 | iCloud 文件名 | 说明 |
| --- | --- | --- | --- |
| Bilibili 去广告 Plus | 0.2.0 | [Bilibili-Plus.lpx](Plugins/Bilibili-Plus.lpx) | 开屏、首页和竖屏广告过滤 |
| 知乎去广告 Plus | 0.5.0 | [Zhihu-Reader-Plus.lpx](Plugins/Zhihu-Reader-Plus.lpx) | 过滤推荐流与回答底部广告，保留连续翻页 |
| GBF Plus | 1.2.1-beta.5 | [GBF-SkyLeap-ZH.lpx](Plugins/GBF-SkyLeap-ZH.lpx) | 测试版，可分别切换简体中文和「图 · 动」浮标 |

GBF 选用双开关测试版。原仓库的 [1.2.0 正式版](https://github.com/ccaadd110/gbf-skyleap-loon/blob/e66bd7826159cac433ff8dab3874b0a392994c72/release/GBF-SkyLeap-ZH.lpx) 与它同名，回退前请确认版本。

## B 站配套文件

视频下方相关推荐和评论区过滤依赖独立的本地脚本。已安装该脚本时，补齐三个插件源文件即可。

新设备安装时，下载 [Bilibili-Plus-video.js](Scripts/Bilibili-Plus-video.js) 并在 Loon 里添加同名本地脚本。将 [Bilibili-Plus-video.conf](Scripts/Bilibili-Plus-video.conf) 中的规则加入当前配置的 `[Script]` 段，已有同一规则时跳过。请勿用这条规则覆盖整个配置。停用时一并关闭插件和 Bilibili Plus Video 脚本。

## 更新方式

这是私有文件合集。GitHub 更新后需要手动替换 iCloud 中的对应文件，再在 Loon 更新本地插件。请勿把访问令牌写入订阅地址。原项目保留各自的开发记录和测试，合集独立维护。

- [Bilibili 去广告 Plus](https://github.com/ccaadd110/bilibili-plus-loon)
- [知乎去广告 Plus](https://github.com/ccaadd110/zhihu-plus-loon)
- [GBF Plus](https://github.com/ccaadd110/gbf-skyleap-loon)

维护时修改对应文件，在仓库根目录执行 `python bundle.py` 重新生成压缩包。执行 `python bundle.py --check` 可核对压缩包、插件和配套脚本是否一致。
