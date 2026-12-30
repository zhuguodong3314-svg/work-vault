#!/usr/bin/env node
/**
 * work-vault Local Visual Manager (Zero-dependency localhost web dashboard)
 * Includes:
 * - Instant search across F:\ with verbatim Windows explorer.exe /select,"path"
 * - Copy-only Feishu & WeCom mirror sync -> 01-最新收到（飞书与企微）
 * - Auto-routing dropbox watcher -> matching Project / Business Domain / Monthly Temp Folder
 * - Online-first + Local LLM dual driver
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  APP_VERSION,
  DOMAIN_META,
  STARTED_AT,
  aiReclassifyMirrorFiles,
  autoRouteFiles,
  batchDeleteMirrorCopies,
  buildFileIndex,
  createStandardProject,
  deleteMirrorCopy,
  ensureIntakeDirs,
  executeTriagePlan,
  getDecisionMemorySummary,
  getProjectOverview,
  isPathInsideRoot,
  listMirrorFiles,
  listProjectsWithRegistry,
  listRecentActions,
  loadConfig,
  loadProjects,
  probeLocalLlm,
  queryAuditLogs,
  rebuildWorkspaceIndex,
  recordRecentShortcut,
  saveConfig,
  searchVault,
  summarizeWithLocalLlm,
  syncImDownloads,
  syncOfficialProjects,
  testLlmConnection,
  triageInbox,
  undoAction,
  updateDecisionMemoryRule,
  updateProjectMetaAndRename,
} from './vault-core.mjs';

const PORT = Number(process.env.WORK_VAULT_PORT || 3789);
const HOST = '127.0.0.1';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MCP_SERVER_PATH = path.join(__dirname, 'mcp-server.mjs');
const UI_HTML_PATH = path.join(__dirname, 'ui.html');
const NODE_EXE_PATH = process.execPath;

const watcherStatus = {
  lastTickAt: null,
  lastSyncedCount: 0,
  lastRoutedCount: 0,
  busy: false,
};

async function runAutoWatchTick() {
  if (watcherStatus.busy) return;
  const cfg = loadConfig();
  if (!cfg.intake?.autoWatchEnabled) return;
  watcherStatus.busy = true;
  try {
    const s = syncImDownloads({ dryRun: false });
    const r = await autoRouteFiles({ mode: 'apply', fallbackToTemp: true, useLlm: false });
    watcherStatus.lastTickAt = new Date().toISOString();
    watcherStatus.lastSyncedCount = s.copiedCount;
    watcherStatus.lastRoutedCount = r.applied.length;
    if (s.copiedCount > 0 || r.applied.length > 0) {
      console.log(`[work-vault auto-watch] copied=${s.copiedCount}, autoRouted=${r.applied.length}`);
    }
  } catch (err) {
    console.error('[work-vault auto-watch] error:', err.message);
  } finally {
    watcherStatus.busy = false;
  }
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 2 * 1024 * 1024) req.destroy();
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function isLoopbackRemote(req) {
  const addr = String(req.socket?.remoteAddress || '');
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function isOriginAllowed(origin, cfg) {
  if (!origin) return true;
  const allowed = cfg.integration?.allowedOrigins || ['http://localhost', 'http://127.0.0.1'];
  return allowed.some((prefix) => origin === prefix || origin.startsWith(`${prefix}:`) || origin.startsWith(`${prefix}/`));
}

function getCorsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  const cfg = loadConfig();
  if (!isOriginAllowed(origin, cfg)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

function sendJson(res, status, obj, corsHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...corsHeaders,
  });
  res.end(body);
}

let explorerWorker = null;
let explorerWorkerReady = false;

function ensureExplorerWorker() {
  if (explorerWorker && !explorerWorker.killed && explorerWorker.exitCode === null) {
    return explorerWorker;
  }
  const workerPs1 = path.join(__dirname, 'explorer-worker.ps1');
  if (!fs.existsSync(workerPs1)) return null;
  explorerWorkerReady = false;
  const child = spawn(
    'powershell.exe',
    ['-STA', '-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', workerPs1],
    { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
  );
  child.stdout.on('data', (buf) => {
    const txt = String(buf || '');
    if (txt.includes('READY')) explorerWorkerReady = true;
  });
  child.on('exit', () => {
    if (explorerWorker === child) {
      explorerWorker = null;
      explorerWorkerReady = false;
    }
  });
  explorerWorker = child;
  return child;
}

export function openInExplorer(targetPath) {
  if (!targetPath) return { ok: false, error: '路径为空' };
  const resolved = path.resolve(String(targetPath));
  const cfg = loadConfig();
  // L2-P-017 / L2-P-024: restrict local disk opening to workspace root, registered shortcuts, or IM source dirs
  const allowedRoots = [
    cfg.workspaceRoot,
    ...(cfg.shortcuts || []).map((s) => s.path),
    ...(cfg.intake?.sources || []).map((s) => s.path),
  ].filter(Boolean);
  if (!allowedRoots.some((r) => isPathInsideRoot(resolved, r))) {
    return { ok: false, error: `安全拦截：仅允许打开工作区或已注册快捷目录内的路径：${resolved}` };
  }
  if (!fs.existsSync(resolved)) return { ok: false, error: `路径不存在：${resolved}` };
  const st = fs.statSync(resolved);
  const w = ensureExplorerWorker();
  if (w && w.stdin && !w.stdin.destroyed) {
    const b64 = Buffer.from(resolved, 'utf8').toString('base64');
    w.stdin.write(b64 + '\n');
  } else {
    const arg = st.isDirectory() ? `"${resolved}"` : `/select,"${resolved}"`;
    spawn('explorer.exe', [arg], {
      windowsVerbatimArguments: true,
      detached: true,
      stdio: 'ignore',
    }).unref();
  }
  return { ok: true, opened: resolved, isDirectory: st.isDirectory(), warmWorker: explorerWorkerReady };
}

function getLocalClientMcpSnippet() {
  return JSON.stringify(
    {
      mcpServers: {
        'work-vault-hub': {
          command: NODE_EXE_PATH,
          args: [MCP_SERVER_PATH],
          env: { WORK_VAULT_ROOT: 'F:\\' },
        },
      },
    },
    null,
    2
  );
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${HOST}:${PORT}`);
  const cors = getCorsHeaders(req);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    res.end();
    return;
  }
  const reply = (status, obj) => sendJson(res, status, obj, cors);
  // L2-P-017: lock all state-changing & local-disk POST operations to loopback + whitelisted Origin
  if (req.method === 'POST') {
    const cfgGuard = loadConfig();
    if (!isLoopbackRemote(req) || !isOriginAllowed(req.headers.origin, cfgGuard)) {
      reply(403, { ok: false, error: '安全拦截：仅允许本机回环及白名单来源发起写操作。' });
      return;
    }
  }
  try {
    if (req.method === 'GET' && u.pathname === '/') {
      const html = fs.readFileSync(UI_HTML_PATH, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }
    if (req.method === 'GET' && u.pathname === '/api/bootstrap') {
      ensureIntakeDirs();
      const cfg = loadConfig();
      reply(200, {
        version: APP_VERSION,
        startedAt: STARTED_AT,
        domains: DOMAIN_META,
        projects: listProjectsWithRegistry(),
        shortcuts: (cfg.shortcuts || []).slice(0, 8),
        uiTheme: cfg.uiTheme === 'light' ? 'light' : 'dark',
        settings: {
          autoWatchEnabled: Boolean(cfg.intake?.autoWatchEnabled),
          syncRecentDays: Number(cfg.intake?.syncRecentDays || 14),
          dailyOnlineLimit: Number(cfg.llm?.dailyOnlineLimit ?? 100),
          workspaceRoot: cfg.workspaceRoot,
        },
        mcpSnippet: getLocalClientMcpSnippet(),
      });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/settings/general') {
      const body = await readJsonBody(req);
      const patch = {};
      if (body.autoWatchEnabled !== undefined || body.syncRecentDays !== undefined) {
        patch.intake = {};
        if (body.autoWatchEnabled !== undefined) patch.intake.autoWatchEnabled = Boolean(body.autoWatchEnabled);
        if (body.syncRecentDays !== undefined) patch.intake.syncRecentDays = Math.max(1, Math.min(365, Number(body.syncRecentDays) || 14));
      }
      if (body.dailyOnlineLimit !== undefined) {
        patch.llm = { dailyOnlineLimit: Math.max(0, Math.min(5000, Number(body.dailyOnlineLimit) || 100)) };
      }
      const saved = saveConfig(patch);
      reply(200, {
        ok: true,
        settings: {
          autoWatchEnabled: Boolean(saved.intake?.autoWatchEnabled),
          syncRecentDays: Number(saved.intake?.syncRecentDays || 14),
          dailyOnlineLimit: Number(saved.llm?.dailyOnlineLimit ?? 100),
        },
      });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/ui-theme') {
      const body = await readJsonBody(req);
      const nextTheme = body.theme === 'light' ? 'light' : 'dark';
      saveConfig({ uiTheme: nextTheme });
      reply(200, { ok: true, uiTheme: nextTheme });
      return;
    }
    if (req.method === 'GET' && u.pathname === '/api/shortcuts') {
      reply(200, { ok: true, shortcuts: loadConfig().shortcuts || [] });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/shortcuts') {
      const body = await readJsonBody(req);
      const cur = loadConfig().shortcuts || [];
      let nextList = [...cur];
      if (body.action === 'add') {
        const p = String(body.path || '').trim();
        const label = String(body.label || '').trim() || path.basename(p);
        if (!p) { reply(200, { ok: false, error: '路径不能为空' }); return; }
        const shortcuts = recordRecentShortcut(p, { label, kind: body.kind || '', maxItems: 8 });
        reply(200, { ok: true, shortcuts });
        return;
      } else if (body.action === 'remove') {
        nextList = nextList.filter((s) => s.id !== body.id && s.path.toLowerCase() !== String(body.path || '').toLowerCase());
      } else if (Array.isArray(body.shortcuts)) {
        nextList = body.shortcuts.slice(0, 8);
      }
      const saved = saveConfig({ shortcuts: nextList.slice(0, 8) });
      reply(200, { ok: true, shortcuts: (saved.shortcuts || []).slice(0, 8) });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/shortcuts/launch-desktop-dock') {
      const dockPs1 = path.join(__dirname, 'floating-dock.ps1');
      spawn(
        'powershell.exe',
        ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', dockPs1],
        { detached: true, stdio: 'ignore' }
      ).unref();
      reply(200, { ok: true, launched: dockPs1 });
      return;
    }
    // ==========================================================
    // Standard Department System Integration APIs (/api/v1/*)
    // ==========================================================
    if (req.method === 'GET' && u.pathname === '/api/v1/health') {
      const cfg = loadConfig();
      const idx = buildFileIndex(false);
      reply(200, {
        ok: true,
        service: 'work-vault',
        version: APP_VERSION,
        startedAt: STARTED_AT,
        workspaceRoot: cfg.workspaceRoot,
        indexedFiles: idx.count,
        projectCount: loadProjects().length,
        llmMode: cfg.llm.mode,
        autoWatchEnabled: Boolean(cfg.intake.autoWatchEnabled),
        watcher: watcherStatus,
      });
      return;
    }
    if (req.method === 'GET' && u.pathname === '/api/v1/projects') {
      reply(200, { ok: true, projects: listProjectsWithRegistry() });
      return;
    }
    if (req.method === 'POST' && (u.pathname === '/api/v1/projects/update-meta' || u.pathname === '/api/projects/update-meta')) {
      const body = await readJsonBody(req);
      reply(200, updateProjectMetaAndRename(body));
      return;
    }
    if (req.method === 'POST' && (u.pathname === '/api/v1/projects/create' || u.pathname === '/api/projects/create')) {
      const body = await readJsonBody(req);
      reply(200, createStandardProject(body));
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/v1/projects/sync-official') {
      const body = await readJsonBody(req);
      reply(200, syncOfficialProjects(body));
      return;
    }
    if (req.method === 'GET' && u.pathname === '/api/v1/search') {
      reply(
        200,
        searchVault({
          query: u.searchParams.get('q') || '',
          domain: u.searchParams.get('domain') || '',
          ext: u.searchParams.get('ext') || '',
          limit: Number(u.searchParams.get('limit') || 60),
        })
      );
      return;
    }
    if (req.method === 'GET' && u.pathname === '/api/v1/project-files') {
      reply(200, getProjectOverview(u.searchParams.get('project') || u.searchParams.get('q') || ''));
      return;
    }
    if (req.method === 'GET' && (u.pathname === '/api/v1/audit-logs' || u.pathname === '/api/audit-logs')) {
      reply(
        200,
        queryAuditLogs({
          query: u.searchParams.get('q') || '',
          source: u.searchParams.get('source') || 'all',
          actionGroup: u.searchParams.get('group') || 'all',
          limit: Number(u.searchParams.get('limit') || 150),
        })
      );
      return;
    }
    if (req.method === 'GET' && u.pathname === '/api/search') {
      sendJson(
        res,
        200,
        searchVault({
          query: u.searchParams.get('q') || '',
          domain: u.searchParams.get('domain') || '',
          ext: u.searchParams.get('ext') || '',
          limit: Number(u.searchParams.get('limit') || 80),
        })
      );
      return;
    }
    if (req.method === 'GET' && u.pathname === '/api/project') {
      sendJson(res, 200, getProjectOverview(u.searchParams.get('q') || ''));
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/open') {
      const body = await readJsonBody(req);
      const r = openInExplorer(body.path);
      if (r.ok && body.trackRecent !== false) {
        r.shortcuts = recordRecentShortcut(r.opened, { label: body.label || '', kind: body.kind || '', maxItems: 8 });
      }
      sendJson(res, 200, r);
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/rebuild') {
      sendJson(res, 200, rebuildWorkspaceIndex());
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/triage') {
      const body = await readJsonBody(req);
      sendJson(res, 200, await triageInbox(body));
      return;
    }
    // Intake: Feishu/WeCom sync + Auto-route + Undo
    if (req.method === 'GET' && u.pathname === '/api/intake/status') {
      const mirror = listMirrorFiles(100);
      sendJson(res, 200, {
        ...mirror,
        watcher: watcherStatus,
        recentActions: listRecentActions(25),
      });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/intake/sync') {
      const body = await readJsonBody(req);
      sendJson(res, 200, syncImDownloads({ days: body.days, dryRun: Boolean(body.dryRun) }));
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/intake/route') {
      const body = await readJsonBody(req);
      sendJson(
        res,
        200,
        await autoRouteFiles({
          sourceDir: body.sourceDir || '',
          filePaths: Array.isArray(body.filePaths) ? body.filePaths : [],
          customPlans: Array.isArray(body.customPlans) ? body.customPlans : [],
          mode: body.mode || 'apply',
          fallbackToTemp: body.fallbackToTemp !== false,
          useLlm: Boolean(body.useLlm),
          overrideTargetDir: body.overrideTargetDir || '',
        })
      );
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/intake/delete-mirror') {
      const body = await readJsonBody(req);
      if (Array.isArray(body.paths)) {
        sendJson(res, 200, batchDeleteMirrorCopies(body.paths));
      } else {
        sendJson(res, 200, deleteMirrorCopy(body.path));
      }
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/intake/ai-classify') {
      const body = await readJsonBody(req);
      sendJson(res, 200, await aiReclassifyMirrorFiles(Array.isArray(body.paths) ? body.paths : []));
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/intake/config') {
      const body = await readJsonBody(req);
      const next = saveConfig({ intake: body });
      sendJson(res, 200, { ok: true, intake: next.intake });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/intake/undo') {
      const body = await readJsonBody(req);
      sendJson(res, 200, undoAction(body.id));
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/intake/execute-plan') {
      const body = await readJsonBody(req);
      sendJson(
        res,
        200,
        await executeTriagePlan({
          archivePlans: Array.isArray(body.archivePlans) ? body.archivePlans : [],
          deletePaths: Array.isArray(body.deletePaths) ? body.deletePaths : [],
        })
      );
      return;
    }
    if (req.method === 'GET' && u.pathname === '/api/intake/memory') {
      sendJson(res, 200, { ok: true, summary: getDecisionMemorySummary() });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/intake/memory') {
      const body = await readJsonBody(req);
      sendJson(res, 200, updateDecisionMemoryRule(body));
      return;
    }
    // LLM endpoints
    if (req.method === 'GET' && u.pathname === '/api/llm/status') {
      sendJson(res, 200, await probeLocalLlm());
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/llm/config') {
      const body = await readJsonBody(req);
      const next = saveConfig({ llm: body });
      sendJson(res, 200, { ok: true, mode: next.llm.mode });
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/llm/test') {
      sendJson(res, 200, await testLlmConnection());
      return;
    }
    if (req.method === 'POST' && u.pathname === '/api/llm/summarize') {
      const body = await readJsonBody(req);
      sendJson(res, 200, await summarizeWithLocalLlm(body));
      return;
    }
    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    sendJson(res, 500, { error: err?.message || String(err) });
  }
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.log(`[work-vault] 端口 ${PORT} 已在后台运行，无需重复启动。`);
    process.exit(0);
  }
  console.error('[work-vault] server error:', err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  ensureIntakeDirs();
  ensureExplorerWorker();
  console.log(`[work-vault] 本地资料管家面板已启动：http://${HOST}:${PORT}`);
  // Skip auto-watch interval when running ephemeral test instances (WORK_VAULT_NO_WATCH=1)
  if (process.env.WORK_VAULT_NO_WATCH !== '1') {
    setTimeout(runAutoWatchTick, 1500);
    setInterval(runAutoWatchTick, 10000);
  }
  if (process.argv.includes('--open')) {
    // L2-P-010 #27: avoid cmd.exe /c shell concatenation; pass URL directly to explorer.exe arg array
    spawn('explorer.exe', [`http://${HOST}:${PORT}`], { detached: true, stdio: 'ignore' }).unref();
  }
});
