#!/usr/bin/env node
/**
 * work-vault MCP Stdio Server (Zero-dependency, JSON-RPC 2.0 / MCP 2024-11-05)
 * Works natively with Antigravity AND any MCP-capable local model host
 * (LM Studio, Cherry Studio, Open WebUI, AnythingLLM, Cline, Continue, Orca).
 */
import fs from 'node:fs';
import readline from 'node:readline';
import {
  APP_VERSION,
  PROJECTS_CSV_PATH,
  WORKSPACE_MD_PATH,
  autoRouteFiles,
  getProjectOverview,
  listMirrorFiles,
  loadConfig,
  probeLocalLlm,
  queryAuditLogs,
  rebuildWorkspaceIndex,
  saveConfig,
  searchVault,
  summarizeWithLocalLlm,
  syncImDownloads,
  triageInbox,
} from './vault-core.mjs';

const SERVER_INFO = {
  name: 'work-vault-hub',
  version: APP_VERSION,
};

const TOOLS = [
  {
    name: 'vault_search',
    description:
      '快速检索本地工作区内的全部项目与文件（支持按型号如 PRJ-01/M100、中文关键词、一级目录、扩展名如 .stp/.xlsx/.pdf/.3mf/.creo 过滤；默认隔离 09-个人资料 并跳过 99-待确认清理区）。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索关键词或型号（空格分隔多关键词，如 "M100 报价"）' },
        domain: { type: 'string', description: '可选：限定一级目录关键词（如 "01-进行中的项目"、"06-供应商"、"00-收件箱"）' },
        ext: { type: 'string', description: '可选：限定扩展名（如 ".stp"、".xlsx"、".pdf"、".pptx"、".3mf" 或 ".creo"）' },
        status: { type: 'string', description: '可选：限定项目状态（如 "2026活跃"、"专项"、"2025归档"）' },
        include_personal: { type: 'boolean', description: '是否包含 09-个人资料（默认 false，仅在用户明确要求时设为 true）' },
        limit: { type: 'integer', description: '返回最多文件条数（默认 30，最大 200）' },
      },
    },
  },
  {
    name: 'vault_project_overview',
    description:
      '按项目编号（如 001、012）、产品型号或中文名称，汇总该项目的全部文件结构（Creo/SW/STEP/2D/BOM/评审文档统计）、最新改动文件，以及散落在报价库或收件箱中的关联资料。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目编号、型号或中文关键词' },
      },
      required: ['project'],
    },
  },
  {
    name: 'vault_inbox_triage',
    description:
      '扫描并智能归类 F:\\00-收件箱（飞书与临时文件） 中的散落文件。默认 mode="plan" 仅预览归类方案；mode="apply" 安全移动并写回滚日志（严格保护 Creo/SW 原生文件红线，绝不覆盖同名文件）。可开启 use_local_llm 调用本机 Ollama/LM Studio 辅助分类未命中规则的文件。',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['plan', 'apply'], description: 'plan=仅预览方案（默认），apply=执行安全归档并写回滚日志' },
        use_local_llm: { type: 'boolean', description: '是否调用本机 Ollama/LM Studio 对未命中规则的文件做离线智能分类（默认 false）' },
        max_items: { type: 'integer', description: '最多扫描最新文件条数（默认 50，最大 200）' },
      },
    },
  },
  {
    name: 'vault_rebuild_index',
    description:
      '重新扫描 F:\\ 工作区，刷新 F:\\项目总索引.csv、F:\\工作区索引说明.md 及内部高速检索缓存（新增项目或批量整理文件后调用）。',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'vault_local_llm_status',
    description:
      '查看当前模型驱动状态（默认在线模型优先：DeepSeek/通义千问/豆包/智谱/Kimi/Gemini；也同时检测本机 Ollama 11434 与 LM Studio 1234）。可选切换 mode="online"|"local" 或保存 provider/base_url/model（API Key 请在本地 Web 面板或 F:\\.work-vault\\config.json 中填写）。',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['online', 'local'], description: '可选：切换 online（在线模型优先）或 local（本地离线模型）' },
        provider: { type: 'string', description: '可选：在线服务商预设（deepseek/qwen/doubao/zhipu/kimi/gemini/custom）' },
        base_url: { type: 'string', description: '可选：更新 OpenAI 兼容接口地址' },
        model: { type: 'string', description: '可选：设置默认模型名称' },
      },
    },
  },
  {
    name: 'vault_local_llm_summarize',
    description:
      '调用当前已配置的模型（在线模型或本地离线模型）对指定项目画像或本地文本/文档（.md/.csv/.txt/.html/.json）生成中文工程总结（自动拦截 09-个人资料）。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '按项目编号/型号/名称总结该项目资料现状' },
        file_path: { type: 'string', description: '或指定要总结的本地文本文件路径（绝对路径或相对 F:\\ 路径）' },
        instruction: { type: 'string', description: '可选：自定义总结要求' },
      },
    },
  },
  {
    name: 'vault_sync_im_downloads',
    description:
      '只读复制同步企业微信与飞书最新下载文件到 F:\\00-收件箱（飞书与临时文件）\\01-最新收到（飞书与企微）\\（绝不移动原聊天文件，自动去重、跳过重复副本并保留原始修改时间，方便快速打开查看）。',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'integer', description: '同步最近多少天内的文件（默认 14 天）' },
        dry_run: { type: 'boolean', description: '仅预览将要复制的文件而不实际写入（默认 false）' },
      },
    },
  },
  {
    name: 'vault_auto_route_files',
    description:
      '自动分类归档保存到 F:\\00-收件箱（飞书与临时文件）\\02-保存自动分类投放口\\（或指定路径列表）的文件：命中项目型号/名称自动存入对应项目文件夹，命中报价/发票/评审/3D打印入业务域，其余自动归入 03-临时保存（按月）\\YYYY-MM\\。所有移动写入可撤销日志。',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['plan', 'apply'], description: 'plan=仅预览分类去向（默认），apply=执行归档' },
        file_paths: { type: 'array', items: { type: 'string' }, description: '可选：指定要分类的单个或多个文件绝对路径；留空则扫描 02-保存自动分类投放口' },
        fallback_to_temp: { type: 'boolean', description: '未命中具体项目时是否自动归入 03-临时保存（按月）（默认 true）' },
        use_llm: { type: 'boolean', description: '是否启用当前在线/本地大模型辅助研判未命中规则的文件（默认 false）' },
      },
    },
  },
  {
    name: 'vault_audit_logs',
    description:
      '反查所有资料操作记录（含文件移动、归档、删除进回收站、项目改名、建项、飞书企微同步、以及全盘整理历史迁移日志），支持按文件名/路径关键词和操作类型过滤。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '反查关键词（文件名、型号、旧路径或新路径）' },
        source: { type: 'string', enum: ['all', 'vault', 'migration'], description: 'all=合并全部日志（默认），vault=仅日常管家操作，migration=仅全盘整理历史日志' },
        group: { type: 'string', enum: ['all', 'move', 'delete', 'project', 'sync', 'undo'], description: '按操作类型过滤（默认 all）' },
        limit: { type: 'integer', description: '最多返回条数（默认 50，最大 500）' },
      },
    },
  },
];

const RESOURCES = [
  {
    uri: 'vault://workspace-index',
    name: '工作区总索引说明 (Markdown)',
    description: '工作区索引说明.md：目录地图、活跃项目清单与 CAD 红线规则',
    mimeType: 'text/markdown',
  },
  {
    uri: 'vault://projects-csv',
    name: '全部项目总索引表 (CSV)',
    description: '项目总索引.csv：项目的编号、型号、路径、体积与 CAD 类型映射表',
    mimeType: 'text/csv',
  },
];

function send(msg) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

async function handleToolCall(name, args = {}) {
  switch (name) {
    case 'vault_search': {
      const data = searchVault({
        query: args.query || '',
        domain: args.domain || '',
        ext: args.ext || '',
        status: args.status || '',
        includePersonal: Boolean(args.include_personal),
        limit: args.limit || 30,
      });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
    }
    case 'vault_project_overview': {
      const data = getProjectOverview(args.project || '');
      return {
        isError: Boolean(data.error),
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      };
    }
    case 'vault_inbox_triage': {
      const data = await triageInbox({
        mode: args.mode || 'plan',
        useLocalLlm: Boolean(args.use_local_llm),
        maxItems: args.max_items || 50,
      });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
    }
    case 'vault_rebuild_index': {
      const data = rebuildWorkspaceIndex();
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
    }
    case 'vault_local_llm_status': {
      if (args.mode || args.provider || args.base_url || args.model !== undefined) {
        const cur = loadConfig();
        const targetMode = args.mode || cur.llm.mode || 'online';
        const patch = { mode: targetMode };
        if (targetMode === 'online') {
          patch.online = {};
          if (args.provider) patch.online.provider = args.provider;
          if (args.base_url) patch.online.baseUrl = args.base_url;
          if (args.model !== undefined) patch.online.model = args.model;
        } else {
          patch.local = {};
          if (args.base_url) patch.local.baseUrl = args.base_url;
          if (args.model !== undefined) patch.local.model = args.model;
        }
        saveConfig({ llm: patch });
      }
      const data = await probeLocalLlm();
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
    }
    case 'vault_local_llm_summarize': {
      const data = await summarizeWithLocalLlm({
        projectQuery: args.project || '',
        targetPath: args.file_path || '',
        instruction: args.instruction || '',
      });
      return {
        isError: !data.ok,
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
      };
    }
    case 'vault_sync_im_downloads': {
      const data = syncImDownloads({
        days: args.days,
        dryRun: Boolean(args.dry_run),
      });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
    }
    case 'vault_auto_route_files': {
      const data = await autoRouteFiles({
        mode: args.mode || 'plan',
        filePaths: Array.isArray(args.file_paths) ? args.file_paths : [],
        fallbackToTemp: args.fallback_to_temp !== false,
        useLlm: Boolean(args.use_llm),
      });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
    }
    case 'vault_audit_logs': {
      const data = queryAuditLogs({
        query: args.query || '',
        source: args.source || 'all',
        actionGroup: args.group || 'all',
        limit: args.limit || 50,
      });
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

async function handleRequest(msg) {
  const { id, method, params } = msg;
  // Notifications (no id) require no response
  if (id === undefined || id === null) return;

  try {
    if (method === 'initialize') {
      loadConfig();
      sendResult(id, {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
        },
        serverInfo: SERVER_INFO,
      });
      return;
    }
    if (method === 'ping') {
      sendResult(id, {});
      return;
    }
    if (method === 'tools/list') {
      sendResult(id, { tools: TOOLS });
      return;
    }
    if (method === 'tools/call') {
      const res = await handleToolCall(params?.name, params?.arguments || {});
      sendResult(id, res);
      return;
    }
    if (method === 'resources/list') {
      sendResult(id, { resources: RESOURCES });
      return;
    }
    if (method === 'resources/read') {
      const uri = params?.uri;
      if (uri === 'vault://workspace-index') {
        const text = fs.existsSync(WORKSPACE_MD_PATH) ? fs.readFileSync(WORKSPACE_MD_PATH, 'utf8') : '未找到工作区索引说明.md';
        sendResult(id, { contents: [{ uri, mimeType: 'text/markdown', text }] });
        return;
      }
      if (uri === 'vault://projects-csv') {
        const text = fs.existsSync(PROJECTS_CSV_PATH) ? fs.readFileSync(PROJECTS_CSV_PATH, 'utf8') : '';
        sendResult(id, { contents: [{ uri, mimeType: 'text/csv', text }] });
        return;
      }
      sendError(id, -32602, `Unknown resource URI: ${uri}`);
      return;
    }
    sendError(id, -32601, `Method not found: ${method}`);
  } catch (err) {
    sendError(id, -32603, err?.message || String(err));
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const msg = JSON.parse(trimmed);
    handleRequest(msg);
  } catch (err) {
    process.stderr.write(`[work-vault-mcp] Invalid JSON line: ${err.message}\n`);
  }
});
