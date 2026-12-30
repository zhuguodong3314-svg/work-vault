# Work Vault · 本地资料管家

面向结构研发工程师与硬件团队的 **零依赖、本地优先（Local-First）** 文件管理插件与 Agent 技能包，包含标准 MCP 服务、可视化 Web 管理面板、Windows 系统置顶快捷浮窗，以及自学习伴生清理与智能分组归档引擎。

## 核心能力

- **全盘秒搜与项目画像**：基于本地高速索引秒级检索数万份工程文件（Creo / SolidWorks / STEP / 2D / BOM / 评审文档），一键在资源管理器中前台置顶定位（含全屏浏览器穿透置顶）。
- **飞书 & 企业微信只读镜像同步**：只读复制最近收到的聊天文件到统一收件视图，绝不破坏原聊天目录；支持拖拽/保存至「自动分类投放口」自动归位。
- **自学习伴生清理与分组一键确认**：
  - 自动识别 CAD 日志、临时文件及重复下载副本，并**从用户的删除与归档改选行为中持续学习**（持久化至 `.work-vault/decision_memory.json`）。
  - 自动按「建议清理 / 归入项目 / 归入业务或书籍目录 / 按月临时」聚类成组，核对一次即可同时完成多组归档与清理。
- **全量操作审计与一键撤销**：所有文件移动、归档、清理（转入可恢复回收站）、项目安全改名及外发模型调用均写入 CSV 审计日志，支持按路径反查与一键还原。
- **暗夜 / 柔和白色日间双模式 + 桌面置顶浮窗**：纯黑曜石暗夜风与低反差白色日间风一键切换，Windows 桌面右侧常驻悬浮快捷栏自动同步皮肤与快捷文件夹。
- **在线优先 + 本地离线大模型可插拔**：支持 OpenAI 兼容在线模型（DeepSeek / 通义千问 / 豆包 / 智谱 / Kimi / Gemini）及 100% 离线本地模型（Ollama / LM Studio），内置每日调用额度上限、隐私目录拦截与敏感信息外发脱敏闸门。

## 目录结构

```text
work-vault/
├── plugin.json                 # Antigravity 插件清单（版本唯一真相源）
├── mcp_config.json             # MCP Stdio 挂载配置
├── rules/AGENTS.md             # 工作区协作规则与 CAD/隐私红线
├── skills/workspace-manager/   # Agent 技能说明书（SKILL.md）
├── server/
│   ├── vault-core.mjs          # 核心引擎（索引、分类、自学习记忆、审计、LLM网关）
│   ├── mcp-server.mjs          # 零依赖 MCP Stdio 服务器（9 个工具 + 2 个资源）
│   ├── web-ui.mjs              # 本地可视化管理服务（127.0.0.1:3789）
│   ├── ui.html                 # 离线单页管理面板（双主题 + 分组确认）
│   ├── launch-silent.vbs       # Windows 无黑框静默启动器
│   ├── explorer-worker.ps1     # 常驻预热前台拉起器（毫秒级弹出资源管理器）
│   └── floating-dock.ps1       # Windows 系统级置顶悬浮快捷栏（WPF）
├── scripts/self-check.mjs      # 自动化质检与脱敏扫描门禁脚本
├── docs/                       # 活文档（决定记录、改动风险地图）
└── CHANGELOG.md                # 版本更新日志
```

## 快速开始

### 1. 环境要求
- Node.js 20+（零第三方 npm 依赖，开箱即用）
- Windows 10 / 11（支持桌面浮窗与资源管理器精准定位）

### 2. 启动本地可视化面板
- **静默启动（推荐，无黑框）**：双击 `server/launch-silent.vbs`（可为其创建桌面快捷方式并指定 `assets/work-vault.ico`）。
- **命令行启动**：
  ```powershell
  $env:WORK_VAULT_ROOT = "F:\"
  node server/web-ui.mjs --open
  ```
- 浏览器访问：`http://127.0.0.1:3789`

### 3. 挂载为 Agent / MCP 技能
将 `mcp_config.json` 中的 `work-vault-hub` 配置加入 Antigravity、LM Studio、Cherry Studio、Open WebUI 或 Orca 的 MCP 配置中，按需调整 `WORK_VAULT_ROOT` 环境变量即可使用全部 9 个 MCP 工具：
`vault_search` · `vault_project_overview` · `vault_inbox_triage` · `vault_rebuild_index` · `vault_local_llm_status` · `vault_local_llm_summarize` · `vault_sync_im_downloads` · `vault_auto_route_files` · `vault_audit_logs`

## 数据存储与安全边界

- **本地存储**：所有运行配置、索引缓存、项目注册表、自学习记忆与每日模型用量仅保存在 `<WORK_VAULT_ROOT>\.work-vault\`，**不入代码仓库**。
- **CAD 工程红线**：后端双锁拦截对 Creo（`.prt.<N>` / `.asm.<N>` / `.drw.<N>`）与 SolidWorks（`.sldprt` / `.sldasm` / `.slddrw`）原生文件的自动移动。
- **隐私与外发边界**：`09-个人资料\` 默认隔离禁止外发；调用在线模型前自动执行密钥/手机号/证件号/卡号脱敏并写入审计日志（不记录正文）；所有写接口锁定 `127.0.0.1` 回环与 Origin 白名单。

## 运行自动化自检

```powershell
node scripts/self-check.mjs
```
