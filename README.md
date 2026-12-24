# 率土人事档案

《率土之滨》同盟 / 分团成员的人事档案：**上传成员截图 → 离线 OCR 自动认名字 → 校对建档**。
每个成员是一份跨赛季的**身份档案**——不同赛季叫不同名字可以关联为同一个人，每季在不在团、改名、备注，一眼看清。

纯客户端，无服务器、无账号、无联网：数据只存在你自己的浏览器 / 手机里，OCR 也完全在本地跑。

| 欢迎 | 赛季列表 | 赛季对比 |
| --- | --- | --- |
| ![欢迎](docs/screenshots/welcome.png) | ![赛季列表](docs/screenshots/seasons.png) | ![赛季对比](docs/screenshots/season-detail.png) |
| **成员名册** | **成员档案** | **切换团（自定义底部抽屉）** |
| ![成员名册](docs/screenshots/roster.png) | ![成员档案](docs/screenshots/member.png) | ![切换团](docs/screenshots/group-picker.png) |
| **检查更新（从 GitHub Releases）** | **安装完成** | |
| ![检查更新](docs/screenshots/update-available.png) | ![安装完成](docs/screenshots/update-installed.png) | |

## 为什么做这个

一个同盟打几个赛季，人还是那批人，名字三天两头换：这季「北凉丨铁骑」、下季「北凉铁骑营」；有人中途缺席两季又回来；合盟之后一下子多出好几个分团……
用 Excel 或者翻截图根本对不上人，也说不清谁什么时候来过、什么时候走的。

这个 App 的做法是：**名字不是身份，成员实体才是**。每个成员有一份档案，每个赛季只是这份档案的一个显示名；
换名可以「关联同一成员」合并；每季导一次名单截图，自动和上一季对比，谁消失、谁新出现、谁疑似改了名，一目了然。

## 功能

- **截图建档**：上传《率土之滨》同盟「分组成员 / 成员列表」截图（可多张，横屏竖屏都支持），本地 OCR 识别名字 → 候选校对 → 确认建档
- **赛季对比**：新赛季建档后自动与上一有名单的赛季对比——消失 / 本季新出现 / 疑似同一成员（名字相似度配对，一键关联）
- **关联同一成员**：A 季张三、B 季李四？合并为同一份档案；各季仍按当季名字显示，当前名取最近赛季；也可以把不在名册里的名字记为别名，以后某季出现自动归档
- **改名 / 纠错**：成员档案里「修改名字」（OCR 认错字直接改，旧错字不留曾用名）；时间线上每季可单独改该季显示名
- **备注**：成员备注（名册可见、可搜索）+ **赛季备注**（详情页与赛季卡片预览）
- **赛季轨迹**：每季「在团 / 缺席 / 无记录」，中途缺席再回归自然看得见
- **多团管理**：顶栏切换团（底部抽屉，附成员数）；开新团、修改团名、删除此团
- **删除**：删除赛季、删除本季名单、删除成员档案（均有二次确认）
- **备份**：整库 JSON 导出 / 导入（换手机、清数据前先导出）
- **应用内更新**：赛季页 / 欢迎页底部「检查更新」→ 查询 GitHub Releases 最新版本 → 有新版本时展示更新说明；Android App 内直接下载 APK（带进度条）并拉起系统安装器，安装后数据保留；网页版给出「前往下载」跳到发布页
- **适配**：手机网页与 Android App 同一套代码；Android 端支持系统返回手势、状态栏/手势条安全区、自绘启动图标与闪屏

## 下载安装（Android）

到 [Releases](../../releases) 页下载最新 APK（`stzb-hr-archive-vX.Y.Z.apk`，约 35 MB）。

- 系统要求：Android 7.0+（minSdk 24）
- 包名：`cn.lacia.app`，应用名：率土人事档案
- 安装时需允许「安装未知来源应用」
- 数据保存在 App 私有目录（WebView IndexedDB），**卸载 App 会清掉数据**——换机 / 卸载前先「备份 → 导出备份」

## 快速开始（网页版）

```bash
./start.sh            # http://127.0.0.1:8016
./start.sh 8020       # 换端口也一样
```

`start.sh` 只是用 `python3 -m http.server` 把这个仓库的 `client/www` 跑起来（没有任何后端），也可以直接部署到任意静态托管（GitHub Pages / Nginx / 对象存储）。

浏览器打开 → 填团名开团 → 添加赛季 → 点赛季卡上传成员截图 → 校对候选名字 → 确认建档。
需要支持 WASM 的现代浏览器（Chrome / Edge / Safari）；首次识别要加载约 30 MB 模型（文件就在仓库里，不需要下载），桌面约 1 秒/张，手机稍慢。也可以不用截图，「批量粘贴名单」手动建档。

## 构建 Android App

前置：Node 18+、JDK 21、Android SDK（platform 36 + build-tools 36）。

```bash
cd client
npm install
npx cap sync android          # 把 www 同步进 Android 工程（assets + capacitor 配置）
cd android
./gradlew assembleDebug       # 产物：app/build/outputs/apk/debug/app-debug.apk
```

Release 包（需要自己的签名密钥）：

```bash
cd client/android
cp keystore.properties.example keystore.properties   # 填 keystore 路径与密码（该文件不入库）
./gradlew assembleRelease     # 产物：app/build/outputs/apk/release/app-release.apk
```

## 测试

| 脚本 | 覆盖 | 最近一次 |
| --- | --- | --- |
| `node tools/selftest_store.mjs` | 版本号三处一致 + 数据层业务逻辑 + OCR 候选筛选（mock 文本块 + ML Kit 噪声场景） | 99 PASS |
| `python3 tools/e2e_ui_client.py` | 手机视口整条链路（建团 → 建档 → 对比 → 关联 → 改名 → 备注 → 备份 → 多团 → 赛季备注/删除 → 检查更新）+ 原生更新桥 mock（进度轮询/主备地址/调起安装）+ 桌面 PP-OCR 识别 | 78 PASS |
| `python3 tools/android_picker_test.py` | 模拟器：切换团 / 关联成员的自定义选择器 | 12 PASS |
| `python3 tools/android_season_test.py` | 模拟器：赛季备注、删除赛季、删除团 | 12 PASS |
| `python3 tools/android_back_test.py` | 模拟器：系统返回手势 | 6 PASS |
| `python3 tools/android_smoke.py` | 模拟器：WebView 内 PP-OCR 全流程建档（较慢） | 15 PASS |

- 网页测试依赖 Playwright（用系统 Chrome）：`pip install playwright pillow`；跑之前先 `./start.sh`
- Android 测试依赖模拟器 / 真机 + adb：脚本按 macOS 的 `~/Library/Android/sdk` 找 adb 与 APK，别的平台改 `tools/android_smoke.py` 顶部常量；`TUANBU_APK=/path/to.apk` 可指定要装的包（例如验 Release 包）
- `tools/make_mock.py` 生成测试用模拟截图（Pillow）；`tools/make_icons.py` 生成启动图标 / 闪屏 / README 的 logo 预览（Chrome + 系统宋体）
- 发版时另做一次真实更新链路实测：模拟器装同签名的旧版包（0.9.9）→ 点「检查更新」拿到真实 Release → 授权「安装未知应用」→ 下载 APK → 系统安装器 → 更新为 1.1.0（11 项检查全过）
- 发版时三处版本号要一致：`client/www/js/app.js` 的 `APP_VERSION`、`client/package.json` 的 `version`、`client/android/app/build.gradle` 的 `versionName`（`selftest_store.mjs` 会校验）；Android 还要递增 `versionCode`

## 技术要点

**纯客户端架构**

- 前端原生 JS、无构建步骤：`client/www/index.html` + `style.css` + `js/{names,store,ppocr,ocr,app}.js`
- 数据层 `store.js`：内存 DB + IndexedDB 持久化（不可用时回退 localStorage）；`localApi(path, method, body)` 的接口形状对齐 REST，换存储只改这一层
- Android 用 Capacitor 8 套壳，WebView 加载同一份 `client/www`

**离线 OCR：PP-OCRv6（onnxruntime-web / WASM）**

- 模型打包在 `client/www/models/`（det 9.9 MB + rec 21 MB + 字典 18710 类，来自 PaddleOCR PP-OCRv6），推理用 `client/www/vendor/ort/` 的 onnxruntime-web（wasm-only）；网页版和 App 共用同一套，不联网
- 流程：det 概率图（阈值 0.3，最长边 1280，水平膨胀 3）→ 连通域 → 文本框 → rec 批量识别（高 48，6 框/批）→ CTC 解码 → 名字候选筛选
- 候选筛选：只取表头行以下；过滤数值块（`总量79万`、`尚是050T`）、州名、`沦陷` 标签、UI 词、乱码、截断残行；行内拆框合并（`村头` + `罡子` → `村头罡子`）；官职前缀粘连拆分；`KFCI天下` → `KFC丨天下`
- **`丨` 字符**（率土玩家名里大量用它当分隔符，而 PP-OCR 字典里没有这个字）：
  1. 竖线形字符统一成 `丨`：`|`、`｜`、`Ⅰ` → `丨`；
  2. CTC 解码时检测「字符间异常长的空白段」（竖线细窄，常被解成一段 blank；阈值取 1.2 × 每字步数，正常字距约 0.5×）→ 在空白处补回 `丨`；叠字（白鹤鹤 / 岁岁）按「连续帧才算同字」保留，不会被合并吃掉
- **名称归一化**（`names.js`）：NFKC → 繁转简 → 形近符号（`｜ | │` → `丨`，`、 ． •` → `丶`…）→ 中文之间的 `1` / `I` 视作竖线 → **竖线类字符不参与匹配键**（不同 OCR 有的保留有的丢竖线，剔除后才能跨季对上同一个人，显示仍保留原文）
- 开发期用 4 张真实《率土之滨》成员截图（1 横屏 + 3 竖屏，共 57 个名字）做了回归：候选 57/57、0 垃圾候选（真实截图含其他玩家名字，不随仓库公开）

**移动端细节**

- 原生 `<select>` 全部替换成自定义选择器（手机底部抽屉 / 桌面居中卡片），Android WebView 里不再弹系统弹窗：切换团、关联成员、手动配对、加入赛季
- 安全区：Capacitor SystemBars 在 edge-to-edge 下注入 `--safe-area-inset-*`，CSS 用 `--safe-top / --safe-bottom` 适配状态栏与手势条
- 系统返回手势：`MainActivity` 用 `OnBackPressedDispatcher`，WebView 有历史就 `goBack()`（hash 路由），没有才交给系统退出
- 应用内更新：`UpdaterPlugin.java`（Capacitor 原生插件）——只接受本仓库 Release 的 https 地址；先走 `github.com/…/releases/download/…`，失败时自动换备用源 `api.github.com/…/releases/assets/…`（`Accept: application/octet-stream` → 302 到 release-assets CDN，适合 github.com 直连受限的网络）；跟随重定向下载 APK 到 `cacheDir/updates/`，校验 packageName 后经 FileProvider 拉起系统安装器；JS 轮询 `progress()` 更新进度条（备用源会显示「· 备用源」）；Android 8+ 自动跳转「安装未知应用」授权页；都失败时可打开发布页用浏览器下载；网页版没有该插件，按钮直接跳发布页
- 名册在 ≤640px 宽度下改为卡片列表（长名字不换行）；顶栏/侧栏在窄屏折叠

**数据模型**

- 表：`groups` / `seasons` / `members` / `member_names` / `attendances` / `snapshots`（成员 = 身份实体，`attendances.display_name` = 某季显示名，`member_names` = 名字历史）
- 每季 `在团 / 缺席 / 无记录` 由名单快照与出勤记录推出；「关联同一成员」= 合并两份档案；别名 = 预先登记的名字键
- 备份 = 整库 JSON（`TuanStore.exportJson / importJson`），导入覆盖本机数据

## 已知边界

- OCR 对艺术字 / 特殊符号名字可能偏差——校对环节点名字即可改；形近符号（`丶/、`、`丨/｜/1`）与繁简在匹配时自动归一
- 匹配键不区分竖线分隔符：`村头丨龙陵` = `村头龙陵` = `村头1龙陵`（视作同一人），这是为了跨季对上同一个人，显示仍保留各季原始名字
- 「疑似同一成员」基于名字相似度（≥0.45）；完全不相似的在对比页手动配对，或到成员档案里「关联同一成员」
- 一个成员一季只有一条在团记录（重新导入为覆盖式）；合并档案后当前名取最近赛季的名字，更早赛季仍显示当季名字
- 数据只在本机：不做云同步，跨设备用「备份 → 导出 / 导入」JSON
- APK 约 35 MB，主要是 OCR 模型（rec 21 MB + det 9.9 MB + onnxruntime wasm 14 MB）；首次识别要加载模型，桌面 ~0.6 s，模拟器 WebView 可能到 1–2 分钟，真机快很多

## 目录结构

```
client/
  www/                    纯前端（无构建）
    index.html style.css
    js/names.js store.js ppocr.js ocr.js app.js
    models/               PP-OCRv6 模型（det / rec / 字典）
    vendor/ort/           onnxruntime-web（wasm-only）
  android/                Capacitor 8 Android 工程（MainActivity.java 管返回手势，UpdaterPlugin.java 管应用内更新）
  capacitor.config.json  package.json
data/mock/                测试用模拟截图（S1–S4.png）+ OCR 文本块 fixture（blocks_*.json）
docs/screenshots/         README 截图 + logo 预览
tools/                    测试脚本与工具（见「测试」）
start.sh                  本地静态服务（默认 8016）
```

## 隐私与声明

- 所有数据（团、赛季、成员、备注、截图）只保存在本机浏览器 / 手机的 IndexedDB 里，不上传任何服务器；OCR 模型与推理文件都在本地，断网可用
- 唯一的联网行为：你主动点「检查更新」时，才会请求 GitHub API（`api.github.com` 的 Releases 接口），App 版再从 GitHub 下载新版 APK；不点就不发任何请求，也没有统计/埋点
- 本项目为个人项目，与网易 / 《率土之滨》官方无关
- 第三方组件：PaddleOCR PP-OCRv6 模型（Apache-2.0）、onnxruntime-web（MIT）、Capacitor（MIT）

## License

[MIT](LICENSE) © 2026 cqiang102
