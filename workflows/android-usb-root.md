# Workflow: 已 Root 安卓真机 USB 反向代理抓包指南

> **安全边界声明**
> - 本指南**仅适用于已经具备 Root 权限（Magisk / KernelSU / APatch）**的安卓真机。
> - 本项目严格只读、不修改游戏安装包，**不提供**主力机 Bootloader 解锁、刷机或 APK 重打包（LSPatch / apk-mitm）教程。
> - 若你的手机尚未 Root，请勿为了抓包解锁主力机，推荐改用 [免电脑虚拟机 / 模拟器方案](./android-no-pc-vm.md)。

---

## 为什么推荐 USB 反向代理（`adb reverse`）？

相比传统的局域网 Wi-Fi 代理，`adb reverse tcp:8080 tcp:8080` 直接通过 USB 数据线将手机本地的 `127.0.0.1:8080` 映射回电脑的 `mitmproxy`：
- **不依赖同一 Wi-Fi**（手机甚至可以走移动数据）；
- **彻底绕开 Windows 防火墙与路由器 AP 隔离**；
- **退出自动还原**：停止捕获或关闭程序时，自动移除 `adb reverse` 并恢复手机原有代理设置，避免断网。

---

## 操作步骤

### 1. 连接 USB 调试并授权 Shell Root
1. 在手机「开发者选项」中开启 **USB 调试**，用数据线连接电脑并在弹窗中点击「允许 USB 调试」。
2. 打开手机上的 Root 管理器（**Magisk** / **KernelSU** / **APatch**），确认已授予 **Shell（ADB）** 超级用户权限。
3. 验证设备已在线：
   ```bash
   python capture/doctor.py
   ```
   正常会显示 `[OK] 检测到已 Root 的安卓真机 (...) | Root: Magisk/KernelSU/APatch | 支持 USB adb reverse 反向代理`。

### 2. 安装系统级 CA 证书
- **方式 A（推荐，免重启热注入）**：
  在 GUI 中切换到 **「安卓 USB 真机」** 模式后点击 **「② 安装系统证书」**，或命令行运行：
  ```bash
  python capture/setup_cert.py --serial <你的设备序列号>
  ```
  程序会优先使用 `tmpfs + nsenter` 免重启热注入系统与 Conscrypt APEX 证书库，不改写 `/system` 分区，重启手机后自动复原。

- **方式 B（Android 14+ 只读分区 / Systemless 模块方案）**：
  若手机为 Android 14/15 且热注入未生效，建议使用无系统修改（systemless）的证书信任模块：
  1. 在 Magisk / KernelSU / APatch 中安装社区常用的系统证书信任模块（如 **AlwaysTrustUserCerts** / **Move Certificates**）并重启；
  2. 将电脑上生成的 `~/.mitmproxy/mitmproxy-ca-cert.cer` 复制到手机；
  3. 在手机「设置 → 安全 → 加密与凭据 → 安装证书 → CA 证书」中选择该文件安装为用户证书；
  4. 重启手机，模块会自动将其同步至系统与 `/apex/com.android.conscrypt/cacerts` 信任库。

### 3. 启动 USB 反向代理抓包
- **GUI 模式**：在 `CHALDEAS` 桌面助手顶部切换至 **「安卓 USB 真机」**，确认勾选 **「自动 adb reverse」**，点击 **「▶ 开始捕获 FGO 灵基数据」**。
- **命令行模式**：
  ```bash
  python capture/run.py --serial <你的设备序列号>
  ```
  程序会自动识别物理 USB 序列号，执行 `adb reverse tcp:8080 tcp:8080` 并将手机代理设为 `127.0.0.1:8080`。
- 打开 FGO 并登录至迦勒底主界面，约 3～5 秒即可捕获完整 `toplogin` JSON 并自动同步至离线终端。

### 4. 停止与网络恢复
- 点击 GUI 的 **「⏹ 停止捕获」** 或在命令行按 `Ctrl+C`，程序会自动清除手机代理并移除 `adb reverse`。
- 若中途拔线导致手机残留代理，重新插线执行一键恢复即可：
  ```bash
  python capture/proxy_ctl.py off --serial <你的设备序列号>
  ```
  或在手机 Wi-Fi / 代理设置中关闭代理。

---

## 渠道服排查（`--sniff` 模式）
若使用华为 / 小米 / OPPO / vivo / 应用宝等渠道服未能命中 `toplogin`，可在 GUI 勾选 **「渠道服域名探测 (--sniff)」** 或命令行追加 `--sniff`：
```bash
python capture/run.py --serial <你的设备序列号> --sniff
```
程序会在 `capture/output/fgo/sniff_endpoints.log` 中记录经过的登录域名与 `_key=` 路径，并**自动脱敏** `authKey`、`secretKey`、`sign`、`userId` 等敏感字段，便于安全反馈。
