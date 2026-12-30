#!/usr/bin/env node
/**
 * Work Vault Automated Self-Check & Privacy Gate (L1-C-004 #7, L2-C-002)
 * Verifies:
 *  1. Syntax of all JS, HTML <script>, JSON, and PowerShell files
 *  2. Zero inline onclick attributes in ui.html
 *  3. Single version truth (plugin.json == APP_VERSION)
 *  4. Zero personal/company secrets or hardcoded user paths in tracked files
 *  5. MCP server tools/list & resources/list schema validity (real JSON-RPC probe)
 *  6. Security guards: path boundary, privacy red-line, CAD red-line, PII redaction
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;

function pass(msg) { console.log('[PASS]', msg); }
function fail(msg) { console.error('[FAIL]', msg); failures++; }

// 1. JS & JSON syntax
for (const rel of ['plugin.json', 'mcp_config.json']) {
  try {
    JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
    pass(`JSON valid: ${rel}`);
  } catch (e) {
    fail(`JSON invalid (${rel}): ${e.message}`);
  }
}
for (const rel of ['server/vault-core.mjs', 'server/web-ui.mjs', 'server/mcp-server.mjs']) {
  try {
    execFileSync(process.execPath, ['--check', path.join(ROOT, rel)], { stdio: 'pipe' });
    pass(`JS syntax valid: ${rel}`);
  } catch (e) {
    fail(`JS syntax error (${rel}): ${e.message}`);
  }
}

// 2. ui.html inline-onclick & script check
const uiHtml = fs.readFileSync(path.join(ROOT, 'server', 'ui.html'), 'utf8');
if (/\sonclick\s*=/i.test(uiHtml)) fail('Found inline onclick= in server/ui.html');
else pass('Zero inline onclick in server/ui.html');
try {
  new Function(uiHtml.match(/<script>([\s\S]*?)<\/script>/)[1]);
  pass('ui.html <script> syntax valid');
} catch (e) {
  fail('ui.html <script> syntax error: ' + e.message);
}

// 3. PowerShell AST validation (Windows only)
if (process.platform === 'win32') {
  for (const rel of ['server/explorer-worker.ps1', 'server/floating-dock.ps1']) {
    const full = path.join(ROOT, rel);
    try {
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', `$e=$null;[System.Management.Automation.Language.Parser]::ParseFile('${full}',[ref]$null,[ref]$e)|Out-Null;if($e.Count -gt 0){exit 1}`],
        { stdio: 'pipe' }
      );
      pass(`PowerShell AST valid: ${rel}`);
    } catch {
      fail(`PowerShell AST error: ${rel}`);
    }
  }
}

// 4. Privacy & secret leak scan across all repo source files
const FORBIDDEN_PATTERNS = [
  { name: 'Hardcoded Windows username path', re: /C:\\Users\\33140/i },
  { name: 'Hardcoded WeCom corp/user ID', re: /1688855947432835/ },
  { name: 'Company internal domain', re: /vijimlabs\.com/i },
  { name: 'Company legal name', re: /唯迹科技股份有限公司/ },
  { name: 'Customer/product code leak (JOBY/MA80/MT85S)', re: /\b(JOBY|MA80|MT85S|GripTight)\b/ },
  { name: 'Live API key/token', re: /\b(sk-[A-Za-z0-9_-]{20,}|gho_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9_]{20,})\b/ },
];

const scanFiles = [];
function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full);
    else if (/\.(mjs|js|json|html|md|ps1|vbs|svg|txt)$/i.test(ent.name)) scanFiles.push(full);
  }
}
walk(ROOT);

let leakHits = 0;
for (const file of scanFiles) {
  if (path.basename(file) === 'self-check.mjs') continue;
  const txt = fs.readFileSync(file, 'utf8');
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.re.test(txt)) {
      fail(`Privacy/Secret scan hit [${rule.name}] in ${path.relative(ROOT, file)}`);
      leakHits++;
    }
  }
}
if (leakHits === 0) pass(`Privacy & secret scan clean (${scanFiles.length} files scanned)`);

// 5. Security unit checks on vault-core.mjs
const core = await import(new URL('../server/vault-core.mjs', import.meta.url));
const pj = JSON.parse(fs.readFileSync(path.join(ROOT, 'plugin.json'), 'utf8'));
if (core.APP_VERSION === pj.version) pass(`Single version truth: v${core.APP_VERSION}`);
else fail(`Version mismatch: plugin.json=${pj.version}, vault-core=${core.APP_VERSION}`);

if (core.isPathInsideRoot('F:\\01-Projects\\a.stp', 'F:\\') && !core.isPathInsideRoot('C:\\Windows\\System32\\cmd.exe', 'F:\\')) {
  pass('Path boundary guard working');
} else {
  fail('Path boundary guard failed');
}

if (core.isPrivacyPath('F:\\09-个人资料\\test.txt', { privacyDomains: ['09-个人资料'] }) && !core.isPrivacyPath('F:\\01-项目\\a.txt', { privacyDomains: ['09-个人资料'] })) {
  pass('Privacy red-line guard working');
} else {
  fail('Privacy red-line guard failed');
}

if (core.isCadNativeFile('bracket.prt.12') && core.isCadNativeFile('asm.sldasm') && !core.isCadNativeFile('bracket.stp')) {
  pass('CAD native red-line guard working');
} else {
  fail('CAD native red-line guard failed');
}

const red = core.redactSensitiveText('key sk-1234567890abcdef12345678 phone 13812345678');
if (red.redactedCount >= 2 && !red.text.includes('sk-1234567890') && !red.text.includes('13812345678')) {
  pass(`PII & secret redaction gate working (${red.redactedCount} items masked)`);
} else {
  fail('PII & secret redaction gate failed: ' + red.text);
}

// 6. Live MCP stdio JSON-RPC probe (tools/list + resources/list)
await new Promise((resolve) => {
  const mcp = spawn(process.execPath, [path.join(ROOT, 'server', 'mcp-server.mjs')], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let out = '';
  const timer = setTimeout(() => { mcp.kill(); fail('MCP probe timeout'); resolve(); }, 5000);
  mcp.stdout.on('data', (d) => {
    out += String(d);
    const lines = out.split(/\r?\n/).filter(Boolean);
    if (lines.length >= 2) {
      clearTimeout(timer);
      mcp.kill();
      try {
        const rTools = JSON.parse(lines[0]).result;
        const rRes = JSON.parse(lines[1]).result;
        const badRes = (rRes.resources || []).filter((x) => !x.uri || !x.mimeType);
        if ((rTools.tools || []).length >= 9 && badRes.length === 0) {
          pass(`MCP stdio probe valid: ${rTools.tools.length} tools, ${rRes.resources.length} clean resources`);
        } else {
          fail(`MCP schema issue: tools=${rTools.tools?.length}, malformedResources=${badRes.length}`);
        }
      } catch (e) {
        fail('MCP JSON parse error: ' + e.message);
      }
      resolve();
    }
  });
  mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n');
  mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'resources/list' }) + '\n');
});

if (failures > 0) {
  console.error(`\nSELF-CHECK FAILED (${failures} issue(s))`);
  process.exit(1);
}
console.log('\nALL SELF-CHECKS PASSED');
