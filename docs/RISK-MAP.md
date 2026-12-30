# 改动风险地图（Work Vault）

> 对照 `L1-C-007` 维护：改动下列核心文件时，务必检查对应共用依赖并运行 `node scripts/self-check.mjs`。

| 改动文件 | 关联共用组件 / 风险点 | 改完必查项 |
| :--- | :--- | :--- |
| `plugin.json` | `APP_VERSION` 唯一真相源（`vault-core.mjs` / `mcp-server.mjs` / `web-ui.mjs` / 页面顶栏均读取此处） | 重启后台服务，确认页面顶栏版本号与 `/api/v1/health` 一致 |
| `server/vault-core.mjs` | 被 `web-ui.mjs` 与 `mcp-server.mjs` 共同导入；含 CAD 红线、隐私拦截、原子持久化、自学习记忆与外发脱敏闸门 | 运行 `node scripts/self-check.mjs`；验证单删/批删后索引同步更新 |
| `server/web-ui.mjs` | 承担 HTTP 写接口鉴权（回环 + Origin 白名单）、常驻 `explorer-worker.ps1` 管道管理与静默后台监听 | 重启后实测 `/api/v1/health`、`POST /api/open` 及跨源拒绝 403 |
| `server/mcp-server.mjs` | 供 Antigravity / LM Studio / Cherry Studio 通过 Stdio 调用 | 运行 `self-check.mjs` 验证 `tools/list` 与 `resources/list` 协议字段完整 |
| `server/ui.html` | 严禁出现内联 `onclick=`；所有写操作需走 `withLock` 防连点 | `self-check.mjs` 语法检查 + 暗夜/日间双主题实机页面验收 |
| `server/launch-silent.vbs` | Windows 无黑框启动入口；依赖 `SetProxy 1` 绕过本地代理与嵌套 `If` 防 VBScript 非短路坑 | 服务关闭状态下双击验证能静默拉起 `127.0.0.1:3789` |
| `server/explorer-worker.ps1` | 常驻预热前台拉起器；接收 Base64 UTF-8 路径，防全屏浏览器遮挡资源管理器 | 实测带中文/全角括号路径与全屏态弹出 |
