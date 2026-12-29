# Workflow: 全模拟器 / 证书 / 代理排障手册（FGO）

## 1. 未检测到模拟器
1. 确认模拟器已启动并开启 **ADB 调试**。
2. 查看当前在线设备：`python capture/proxy_ctl.py devices`
3. 手动指定模拟器自带 `adb.exe` 与端口：
   - 雷电 9：`127.0.0.1:5555`
   - MuMu 12：`127.0.0.1:16384`
   - 夜神：`127.0.0.1:62001`
   - 逍遥：`127.0.0.1:21503`
   - 蓝叠 5：`127.0.0.1:5555` / `5565`
   ```bash
   python capture/run.py --adb "<你的adb.exe路径>" --serial 127.0.0.1:<端口>
   ```

## 2. 系统证书安装失败
- **未开启 Root**：在模拟器设置中开启 Root 并重启。
- **`/system` 只读**：
  - 雷电 9：设置 → 性能设置 → 磁盘共享 → `System.vmdk 可写入` → 重启。
  - MuMu 12：设置中心 → 磁盘 → 磁盘共享设为「可写入系统盘」→ 重启。
- **Android 14+ (SDK ≥ 34) Conscrypt APEX 只读**：在多开器中新建 **Android 9 / 11 / 12** 实例。

## 3. 模拟器连不上代理 / 抓不到 `toplogin`
1. Windows 防火墙放行 `mitmdump.exe` 或 TCP `8080` 端口。
2. 若开了 VPN / 代理软件导致局域网 IP 探测错误，手动指定：`python capture/run.py --host-ip <局域网IP>`。
3. 需确认是从游戏启动画面重新登录进入主界面，才能触发 `toplogin` 响应；如需排查请求路径可加 `--sniff`。

## 4. 异常退出导致模拟器断网
执行一键恢复：`python capture/proxy_ctl.py off`
