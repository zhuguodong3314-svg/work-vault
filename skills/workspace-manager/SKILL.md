---
name: workspace-manager
description: 管理与检索本地结构研发工作区（00-收件箱 ~ 08-学习培训与AI资料），包括项目图纸秒搜、项目画像汇总、飞书/企微只读镜像同步、自学习伴生清理与分组一键归档、操作审计反查，以及连接在线模型或本机 Ollama / LM Studio 做自动化处理。
---

# 本地资料管家（workspace-manager）操作指南

本技能依托 `work-vault` 插件内置的零依赖 Node.js MCP 服务（`work-vault-hub`），服务于两类场景：
1. **日常高频找资料与智能归档**（全盘型号秒搜、项目文件盘点、飞书/企微只读同步、自学习无用伴生格式清理与分组一次确认归档、全量操作反查与撤销）。
2. **在线优先 + 离线本地大模型可插拔切换**（支持 DeepSeek / 通义千问 / 豆包 / 智谱 / Kimi / Gemini，以及 100% 离线运行的 Ollama / LM Studio）。

## 标准工具调用流程

### 1. 查找项目、图纸、报价或评审文档
- 优先调用 `vault_search(query, domain?, ext?, status?)`：
  - 按型号查全盘：`vault_search(query="P01")`
  - 只查 STEP 或报价表：`vault_search(query="P01", ext=".stp")` / `vault_search(query="报价", domain="06-供应商")`
  - 默认自动跳过 `09-个人资料` 和 `99-待确认清理区`；仅用户明确要求找个人档案时传 `include_personal=true`。

### 2. 查看单个项目全貌
- 调用 `vault_project_overview(project="P01")`（支持项目编号、产品型号或中文简称）。
- 一次返回：Creo/SW/STEP/2D/BOM/PPT 各类文件计数、最近修改的 15 个文件、以及跨目录关联资料。

### 3. 飞书 / 企微只读同步与自学习归档
- 只读复制同步聊天文件：`vault_sync_im_downloads(days=14)`（绝不移动原聊天目录）。
- 预览与归档投放口：`vault_auto_route_files(mode="plan")` → 确认后 `mode="apply"`。
- 整理收件箱：`vault_inbox_triage(mode="plan")` → 确认后 `mode="apply"`。
- 严守工程 CAD 红线（不移动 `.prt.<N>` / `.asm.<N>` / `.drw.<N>` / `.sldprt` / `.sldasm` / `.slddrw`），所有移动/清理均写入 `vault_actions_log.csv` 并支持一键撤销。

### 4. 反查操作记录与刷新索引
- 调用 `vault_audit_logs(query="关键词")` 反查文件移动、归档、删除进回收站、项目改名与历史迁移记录。
- 新增项目或批量整理后，调用 `vault_rebuild_index()` 同步刷新 `项目总索引.csv`、`工作区索引说明.md` 与内部检索缓存。

### 5. 模型驱动配置与工程简报
- 调用 `vault_local_llm_status()` 查看在线模型与本机 Ollama (`11434`) / LM Studio (`1234`) 状态。
- 调用 `vault_local_llm_summarize(project="P01")` 或 `vault_local_llm_summarize(file_path="...")` 生成中文工程总结（内置隐私目录拦截与敏感信息外发脱敏闸门）。
