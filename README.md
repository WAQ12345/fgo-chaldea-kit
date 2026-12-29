<p align="center">
  <img src="./assets/logo.svg" alt="fgo-chaldea-kit logo" width="128" height="128" />
</p>

<h1 align="center">fgo-chaldea-kit</h1>

<p align="center">
  <strong>纯本地、零部署、支持手机 PWA 的 FGO 国服迦勒底离线灵基分析与战术规划终端</strong>
</p>

---

导入个人 `toplogin_*.json`（或抓包工具导出的 `.har` / 文本）即可在本地离线浏览器中完成智能诊断、从者灵基库极速检索、九大职阶/冠位星图漏点 SVG 精确定位、全量满破礼装、柱子战各柱统计、历史快照成长 Diff、高清图文御主名片 PNG 导出与 Lv.120 / 330 保底抽卡规划。

> **免责、版权与合规声明**
> 1. **纯本地只读 & 落盘脱敏**：配套本地数据助手仅只读监听 FGO 客户端正常接收的登录响应，**落盘前自动仅保留养成/星图/柱子战/助战等规划表并剥离全部敏感鉴权字段**（`authKey` / `secretKey` / `userId` / `sign` / `token` / `cookie` 等），**不修改游戏内存、不篡改或重放网络包、不绕过客户端校验、不上传任何账号数据到第三方服务器**。
> 2. **版权归属**：所有 FGO 从者名称、图标、道具及游戏相关知识产权均归 TYPE-MOON / FGO PROJECT / Aniplex / Bilibili 等原官方所有。**本仓库不存储、不分发任何官方美术或音视频资源文件**，前端仅通过公开 Atlas Academy API 外链展示；如版权方认为存在不妥，请联系我们，将在第一时间配合移除。
> 3. **隐私提醒**：尽管 v1.3.0 起落盘文件已做字段脱敏，仍建议仅在本地查看或使用内置「脱敏 JSON / 图文御主名片」分享，切勿将原始抓包文件发给陌生人或上传到公开仓库。

---

## 获取与使用方式

### 1. 下载 Win64 免安装桌面助手（推荐，免装 Python）
- 前往右侧 **[Releases](https://github.com/WAQ12345/fgo-chaldea-kit/releases)** 下载最新 **`fgo-chaldea-kit-v1.3.0-win64-portable.zip`**。
- 解压至不含特殊符号的目录（如 `D:\FGO迦勒底数据助手`），**无需安装 Python**，直接双击 **`FGO迦勒底数据助手.exe`** 启动全中文三模式图形界面：
  - **PC 模拟器模式（主力推荐）**：自动识别雷电 9 / MuMu 12 / 蓝叠 / 夜神 / 逍遥模拟器。
    - 雷电模拟器设置：右侧「设置」→「其他」开启 **ROOT 权限** + **ADB 调试（开启本地连接）**；「磁盘」中系统盘选择 **可写入（System.vmdk）**。
  - **安卓 USB 真机（已 Root 进阶模式）**：支持 Magisk / KernelSU / APatch 已 Root 设备，自动通过 `adb reverse` 反向代理采集（详见 [`workflows/android-usb-root.md`](./workflows/android-usb-root.md)）。
  - **iOS / 局域网模式（社区验证）**：手机连同一 Wi-Fi，按界面 4 步 `mitm.it` 引导配置代理（详见界面指引）。
- 捕获成功后浏览器自动打开本地离线终端并实时载入数据；点击 **「停止捕获并自动恢复网络」** 即可自动清理代理。

### 2. 已有 `toplogin_*.json` / `.har` 或手机端 PWA 使用
- 直接下载本仓库 [`terminal/index.html`](./terminal/index.html) 双击打开（默认展示 `Demo Master` 演示账号），支持：
  - **单/多文件拖入或选择**（支持 `.json` 与抓包工具导出的 `.har` 混合导入，同时导入 2 份自动进入成长对比 Diff）；
  - **直接粘贴 JSON / Base64 文本**；
  - **IndexedDB 本地历史持久化** 与 **4 套主题皮肤切换**（白纸阿瓦隆 / 暖白礼装 / 示巴夜空 / 令咒绯红）；
  - **手机端 PWA 安装**（附带 `terminal/manifest.json` + `terminal/sw.js`，部署到静态页或 GitHub Pages 后可直接「添加到主屏幕」）。
- **安卓零权限离线查看器 APK（可选，Releases 附带 `chaldea-terminal-v1.3.0.apk`）**：
  - 零联网、零 VPN、零存储权限的纯离线 WebView 查看器，**不包含手机抓包功能**（离线不加载外部头像），适合配合外部抓包工具把 `.har` / `.json` 直接「分享到迦勒底终端」查看。详见 [`workflows/android-no-pc-vm.md`](./workflows/android-no-pc-vm.md)。

---

## v1.3.0 核心功能一览

- **4 套主题皮肤 & 手机竖屏响应式**：白纸阿瓦隆 / 暖白礼装 / 示巴夜空 / 令咒绯红 + 360px 手机端底部导航。
- **高清图文御主名片 PNG 导出**：纯前端 Canvas 2D 绘制（支持 4 主题、好友码开关、ACE 王牌圆章、9 冠位立绘卡、9 职阶星图进度环、常规助战「从者+礼装」双图叠层卡）。
- **柱子战（Raid）各柱刷取统计**：自动识别正式中文活动名与活动结束状态，按柱子展示真实中文名与个人刷取次数、占比进度条，支持切换历史柱子战。
- **职阶星图 SVG 漏点精确定位**：交互式星盘高亮已点亮与未点亮暗格，点击查看精确星光之砂/火炬消耗。
- **从者灵基库性能优化**：Tab 懒渲染 + 首批 24 卡 `IntersectionObserver` 分批加载 + 180ms 搜索防抖 + 骨架屏兜底。
- **多快照历史成长 Diff**：对比任意两份快照的圣晶石、呼符、QP、圣杯、结晶、新增从者、宝具提升、星图与素材变化。
- **深度挖掘与战术规划**：全量满破概念礼装筛选、指令纹章去向反查、礼物箱临期提醒、挖矿雷达、魔术礼装等级、轻量化未来视（3–5 名目标从者素材缺口）与 330 保底抽卡期望。
- **安全导出**：一键导出脱敏 JSON 与 Chaldea 兼容格式。

---

## 更新从者/活动图鉴元数据并重新编译（Node.js 18+）

```bash
# 重新拉取 Atlas Academy CN 最新从者/道具/礼装/纹章/星图/活动数据并编译单文件 terminal/index.html
node terminal/scripts/build.mjs --sync
```

---

## 开源协议

前端离线终端与元数据构建脚本采用 [MIT License](./LICENSE) 开源。
