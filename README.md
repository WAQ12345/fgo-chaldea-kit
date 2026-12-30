<p align="center">
  <img src="./assets/logo.svg" alt="fgo-chaldea-kit logo" width="128" height="128" />
</p>

<h1 align="center">fgo-chaldea-kit</h1>

<p align="center">
  <strong>纯本地、零部署、支持手机 APK / PWA 的 FGO 国服迦勒底离线灵基分析与战术规划终端</strong>
</p>

---

导入个人 `toplogin_*.json`（或抓包工具导出的 `.har` / 文本），或在已 Root 安卓环境使用配套 APK 单机一键捕获，即可在本地离线完成智能诊断、从者灵基库极速检索、九大职阶/冠位星图漏点 SVG 精确定位、全量满破礼装、柱子战各柱统计、历史快照成长 Diff、高清图文御主名片 PNG 导出与 Lv.120 / 330 保底抽卡规划。

> **免责、版权与合规声明**
> 1. **纯本地只读 & 落盘脱敏**：PC 桌面助手与安卓内置抓包引擎均仅只读监听 FGO 客户端正常接收的登录响应，**落盘前自动仅保留养成/星图/柱子战/助战等规划表并剥离全部敏感鉴权字段**（`authKey` / `secretKey` / `userId` / `sign` / `token` / `cookie` 等），**不修改游戏内存、不篡改或重放网络包、不绕过客户端校验、不上传任何账号数据到第三方服务器**。
> 2. **代理安全承诺**：抓包退出或异常中断时，仅还原本次会话改动的系统代理并回读核验；外部应用或用户改动不会被强行覆盖。
> 3. **版权归属**：所有 FGO 从者名称、图标、道具及游戏相关知识产权均归 TYPE-MOON / FGO PROJECT / Aniplex / Bilibili 等原官方所有。**本仓库不存储、不分发任何官方美术或音视频资源文件**，前端仅通过公开 Atlas Academy API 外链展示；如版权方认为存在不妥，请联系我们，将在第一时间配合移除。
> 4. **安全边界**：本项目**不提供主力机解锁 Bootloader / 刷机 Root 教程**，也不修改游戏 APK。未 Root 手机玩家请使用电脑免费模拟器导出 JSON 后发至手机查看。

---

## 获取与使用方式（按设备选最省心的一条）

### 1. 有 Windows 电脑（推荐，零门槛、免装 Python）
- 前往右侧 **[Releases](https://github.com/WAQ12345/fgo-chaldea-kit/releases)** 下载最新 **`fgo-chaldea-kit-v1.4.1-win64-portable.zip`**。
- 解压至不含特殊符号的目录（如 `D:\FGO迦勒底数据助手`），**无需安装 Python**，直接双击 **`FGO迦勒底数据助手.exe`** 启动全中文三模式图形界面：
  - **PC 模拟器模式（主力推荐）**：自动识别雷电 9 / MuMu 12 / 蓝叠 / 夜神 / 逍遥模拟器。
    - 雷电模拟器设置：右侧「设置」→「其他」开启 **ROOT 权限** + **ADB 调试（开启本地连接）**；「磁盘」中系统盘选择 **可写入（System.vmdk）**。
  - **安卓 USB 真机（已 Root 进阶模式）**：支持 Magisk / KernelSU / APatch 已 Root 设备，自动通过 `adb reverse` 反向代理采集（详见 [`workflows/android-usb-root.md`](./workflows/android-usb-root.md)）。
  - **iOS / 局域网模式（社区验证）**：手机连同一 Wi-Fi，按界面 4 步 `mitm.it` 引导配置代理。
- 捕获成功后自动同步到离线终端；点击 **「停止捕获并恢复原代理」** 即可自动核对还原。

### 2. 安卓手机一体化 APK（Releases 附带 `chaldea-capture-v1.4.1.apk`）
> Android 8.0+（API 26+）可用。v1.4.1 起启用固定正式发布签名（SHA-256: `933d3f7cd69c36d561221816e73e4b5ef974eb0939f0e951a552d96e2808d165`），后续版本支持无痛覆盖升级、保留历史快照；若此前装过 v1.3/v1.4 测试签名版，请先卸载旧版再安装。

- **未 Root 安卓主力机（离线终端，无需 Root）**：
  - 打开即用，支持从文件管理器/微信/QQ 等「系统分享」`.json`/`.har` 给「迦勒底终端」（每次分享弹出确认框防误覆盖），也支持选文件、粘贴文本及「没有档案？手动试算抽数」。
- **已 Root 安卓手机 / Root 模拟器（单机一键抓包）**：
  - 在 Root 管理器（Magisk / KernelSU / APatch / 模拟器超级用户）中授予「迦勒底终端」Root 权限，点顶部 **「一键抓包」**：
    - 自动 `tmpfs` 热注入系统 CA 证书（免重启、不改 `/system`）；
    - 自动开启 `127.0.0.1` 只读代理并冷重启 FGO 国服，静态补丁 CDN 与非 FGO 域名直通不干扰；
    - 捕获 `toplogin` 后自动脱敏导入终端，立即还原系统五键代理并保留 8 秒纯直通缓冲，避免打断游戏加载与资源下载。详见 [`workflows/android-no-pc-vm.md`](./workflows/android-no-pc-vm.md)。

### 3. 直接使用单页 HTML / 手机 PWA
- 直接下载本仓库 [`terminal/index.html`](./terminal/index.html) 双击打开（默认展示 `Demo Master` 演示账号），支持多文件对比 Diff、粘贴 JSON/Base64、4 套主题皮肤、IndexedDB 离线持久化及手机 PWA「添加到主屏幕」。

---

## v1.4.1 核心能力一览

- **安卓内置 Root 只读一键抓包引擎**：支持国服官服及主流渠道服识别、`tmpfs + nsenter` 证书热注入、补丁 CDN 直通、捕获后先还系统代理 + 8 秒纯直通排空（实测雷电 9 真登 FGO 捕获且无断连进入主界面）、冲突保护与崩溃重启自动恢复（`recoverIfIdle`）。
- **真机系统分享安全确认**：前台/后台接收外部 `.json`/`.har` 分享时均弹确认弹窗，取消保留原档案，支持荣耀 MagicOS 等厂商文件管理器授权 URI 直接导入。
- **4 套主题皮肤 & 手机竖屏响应式**：白纸阿瓦隆 / 暖白礼装 / 示巴夜空 / 令咒绯红 + 360px 手机端底部导航。
- **高清图文御主名片 PNG 导出**：纯前端 Canvas 2D 绘制（4 主题、好友码开关、ACE 王牌圆章、9 冠位立绘卡、9 职阶星图进度环、助战双图叠层卡）。
- **柱子战（Raid）各柱刷取统计 & 职阶星图 SVG 漏点精确定位**：正式中文活动名与各柱占比、交互式星盘点击查看精确星光之砂/火炬消耗。
- **多快照成长 Diff、深度挖掘与战术规划**：圣晶石/从者/宝具/绊/素材净增减对比、全量满破礼装、指令纹章反查、礼物箱临期预警、挖矿雷达、轻量化未来视与 330 保底抽卡期望。

---

## 从源码自行编译（可选）

### 更新从者/活动图鉴元数据并重新编译前端（Node.js 18+）

```bash
# 重新拉取 Atlas Academy CN 最新从者/道具/礼装/纹章/星图/活动数据并编译单文件 terminal/index.html
node terminal/scripts/build.mjs --sync
```

### 自行编译安卓一体化 APK（JDK 11+ & Android SDK，零第三方依赖）

移动端 `android/` 全部 Java 源码、单测与构建脚本均已开源，可直接审计并自行编译打包：

```bash
# macOS / Linux
ANDROID_HOME=/path/to/Android/sdk sh android/build.sh

# Windows PowerShell
powershell -ExecutionPolicy Bypass -File android/build.ps1
```

---

## 开源协议

前端离线终端（`terminal/`）、安卓移动端 APK 源码（`android/`）与元数据构建脚本均采用 [MIT License](./LICENSE) 开源。
