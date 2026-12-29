# FGO 迦勒底灵基解析与战术规划终端

纯本地、零部署的 FGO 国服 `toplogin_*.json` 解析与养成规划单页工具。

## 使用方式

1. 直接用浏览器双击打开 [`index.html`](./index.html)（默认展示示例演示数据）。
2. 将抓包生成的 `toplogin_*.json` 拖入页面（或点击**「导入档案」**），即可实时刷新查看你的完整 Box、职阶星图、素材库存与抽卡规划。

## 重新编译与更新图鉴

```bash
# 重新编译开源演示版 index.html（优先读取缓存，传 --sync 刷新公开数据）
node terminal/scripts/build.mjs

# 可选：将自己的 toplogin JSON 预编译进 dist/private/index.html
node terminal/scripts/build.mjs --input capture/output/fgo/toplogin_xxx.json
```
