'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync, spawn } = require('child_process');

const WORKSPACE_DIR = __dirname;
const DEMO_PATH = path.join(WORKSPACE_DIR, 'demo.spl');
const SPP_EXE = path.join(WORKSPACE_DIR, 'spp.exe');

// Parse Graphviz DOT output produced by interp.cpp (toDot) into an AST object.
function parseDotToAst(dotStr) {
  const nodes = new Map();
  const nodeRe = /^\s*(n\d+)\s+\[label="((?:\\.|[^"\\])*)"\];\s*$/;
  const edgeRe = /^\s*(n\d+)\s*->\s*(n\d+);\s*$/;

  for (const rawLine of dotStr.split(/\r?\n/)) {
    const nm = rawLine.match(nodeRe);
    if (nm) {
      const id = nm[1];
      const label = nm[2].replace(/\\(["\\])/g, '$1');
      const sp = label.indexOf(' ');
      const kind = sp === -1 ? label : label.slice(0, sp);
      const text = sp === -1 ? '' : label.slice(sp + 1);
      nodes.set(id, { kind, text, kids: [] });
      continue;
    }
    const em = rawLine.match(edgeRe);
    if (em) {
      const parent = nodes.get(em[1]);
      const child = nodes.get(em[2]);
      if (parent && child) parent.kids.push(child);
    }
  }
  return nodes.get('n0') || null;
}

function runCppProcess(args) {
  try {
    const stdout = execFileSync(SPP_EXE, args, {
      encoding: 'utf8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'pipe']
    }).replace(/\r\n/g, '\n');
    return { spawned: true, ok: true, stdout, stderr: '' };
  } catch (err) {
    if (err.code === 'ETIMEDOUT') {
      return {
        spawned: true,
        ok: false,
        stdout: '',
        stderr: 'Execution timed out after 5s (possible infinite loop)'
      };
    }
    if (typeof err.status === 'number') {
      return {
        spawned: true,
        ok: false,
        stdout: err.stdout ? String(err.stdout) : '',
        stderr: err.stderr ? String(err.stderr).trim() : `spp.exe exited with code ${err.status}`
      };
    }
    return { spawned: false, ok: false, stdout: '', stderr: err.message };
  }
}

function evaluateCode(code) {
  if (!fs.existsSync(SPP_EXE)) {
    return {
      ok: false,
      stage: 'engine',
      error: 'spp.exe not found. Build it with: g++ -std=c++17 lexer.cpp interp.cpp main.cpp -o spp.exe',
      ast: null,
      output: '',
      engine: 'C++ spp.exe (missing)'
    };
  }

  const tmpFile = path.join(os.tmpdir(), `spp_run_${process.pid}_${Date.now()}.spl`);
  fs.writeFileSync(tmpFile, code, 'utf8');

  try {
    // 1. Parse & generate AST via C++ (tokenize + parse + toDot)
    const dotRes = runCppProcess([tmpFile, '--dot']);
    if (!dotRes.spawned) {
      return {
        ok: false,
        stage: 'engine',
        error: `Failed to run spp.exe: ${dotRes.stderr}`,
        ast: null,
        output: '',
        engine: 'C++ spp.exe (blocked)'
      };
    }
    if (!dotRes.ok) {
      return {
        ok: false,
        stage: 'syntax',
        error: dotRes.stderr,
        ast: null,
        output: '',
        engine: 'C++ spp.exe'
      };
    }

    const ast = parseDotToAst(dotRes.stdout);

    // 2. Execute program via C++ interpreter (run)
    const execRes = runCppProcess([tmpFile]);
    if (!execRes.spawned) {
      return {
        ok: false,
        stage: 'engine',
        error: `Failed to run spp.exe: ${execRes.stderr}`,
        ast,
        output: '',
        engine: 'C++ spp.exe (blocked)'
      };
    }
    if (!execRes.ok) {
      return {
        ok: false,
        stage: 'runtime',
        error: execRes.stderr,
        ast,
        output: '',
        engine: 'C++ spp.exe'
      };
    }

    return {
      ok: true,
      stage: 'done',
      output: execRes.stdout,
      error: '',
      ast,
      engine: 'C++ spp.exe'
    };
  } finally {
    try { fs.unlinkSync(tmpFile); } catch (_) {}
  }
}

function loadDemo() {
  if (fs.existsSync(DEMO_PATH)) return fs.readFileSync(DEMO_PATH, 'utf8');
  return 'inscribe x = 5;\nproclaim x;\n';
}

// ---------- Self-Test CLI mode ----------
if (process.argv.includes('--check')) {
  const assert = require('assert');
  const r1 = evaluateCode('proclaim 2 + 3 * 4;');
  assert.strictEqual(r1.engine, 'C++ spp.exe');
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.output, '14\n');
  assert.strictEqual(r1.ast.kind, 'program');
  assert.strictEqual(evaluateCode('proclaim (2 + 3) * 4;').output, '20\n');
  assert.strictEqual(evaluateCode('proclaim 10 - 3 - 2; proclaim -5 + 1;').output, '5\n-4\n');
  assert.strictEqual(evaluateCode('inscribe x=5; inscribe s=0; perpetuate (x>0) { s=s+x; x=x-1; } proclaim s;').output, '15\n');
  assert.strictEqual(evaluateCode('perchance (1 == 2) { proclaim "a"; } otherwise { proclaim "b"; }').output, 'b\n');

  const synErr = evaluateCode('proclaim 1');
  assert.strictEqual(synErr.ok, false);
  assert.strictEqual(synErr.stage, 'syntax');
  assert.strictEqual(synErr.ast, null);

  const runErr = evaluateCode('proclaim 1 / 0;');
  assert.strictEqual(runErr.ok, false);
  assert.strictEqual(runErr.stage, 'runtime');
  assert.ok(runErr.ast && runErr.ast.kind === 'program');

  const demoRes = evaluateCode(loadDemo());
  assert.strictEqual(demoRes.ok, true);
  assert.strictEqual(demoRes.engine, 'C++ spp.exe');
  assert.strictEqual(demoRes.output, 'bada hai\n15\n');
  console.log('SELF_CHECK_OK');
  process.exit(0);
}

// ---------- Desktop WebUI HTML ----------
const HTML_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>S++ Lite Desktop App</title>
<style>
  :root {
    --bg: #11161f;
    --panel: #18202c;
    --panel-alt: #131923;
    --border: #2a3547;
    --text: #e6edf5;
    --muted: #8ea0b8;
    --accent: #3b82f6;
    --accent-hover: #2563eb;
    --ok: #22c55e;
    --err: #ef4444;
    --node-kind: #60a5fa;
    --node-text: #fbbf24;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; height: 100%; width: 100%;
    background: var(--bg); color: var(--text);
    font-family: "Segoe UI", system-ui, sans-serif;
    overflow: hidden;
  }
  .app {
    display: flex; flex-direction: column; height: 100vh; padding: 10px; gap: 10px;
  }
  .toolbar {
    display: flex; align-items: center; gap: 8px;
    background: var(--panel); border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px;
  }
  button {
    background: #232e40; color: var(--text); border: 1px solid var(--border);
    border-radius: 6px; padding: 6px 14px; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  button:hover { background: #2d3b52; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  button.primary:hover { background: var(--accent-hover); }
  .spacer { flex: 1; }
  .badge {
    font-size: 12px; padding: 4px 10px; border-radius: 999px;
    background: #1e293b; border: 1px solid var(--border); color: var(--muted);
  }
  .badge.ok { color: var(--ok); border-color: rgba(34,197,94,0.4); }
  .badge.err { color: var(--err); border-color: rgba(239,68,68,0.4); }
  .main {
    flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 10px;
  }
  .right {
    display: grid; grid-template-rows: 42% 1fr; gap: 10px; min-height: 0;
  }
  .pane {
    display: flex; flex-direction: column; min-height: 0;
    background: var(--panel); border: 1px solid var(--border); border-radius: 8px; overflow: hidden;
  }
  .pane-head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 7px 12px; background: var(--panel-alt); border-bottom: 1px solid var(--border);
    font-size: 12px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em;
  }
  .pane-actions { display: flex; gap: 6px; }
  .pane-actions button { padding: 2px 8px; font-size: 11px; text-transform: none; }
  textarea, pre.output {
    flex: 1; width: 100%; margin: 0; padding: 12px; border: none; outline: none; resize: none;
    background: transparent; color: var(--text);
    font-family: Consolas, "Cascadia Mono", monospace; font-size: 14px; line-height: 1.5;
    overflow: auto;
  }
  pre.output.err { color: #fca5a5; }
  .tree-wrap {
    flex: 1; overflow: auto; padding: 10px 12px;
    font-family: Consolas, "Cascadia Mono", monospace; font-size: 13px; line-height: 1.45;
  }
  details { margin-left: 14px; }
  .tree-wrap > details { margin-left: 0; }
  summary {
    cursor: pointer; list-style: none; padding: 2px 4px; border-radius: 4px;
    display: flex; align-items: center; gap: 6px;
  }
  summary::-webkit-details-marker { display: none; }
  summary:hover { background: rgba(255,255,255,0.05); }
  .leaf { padding: 2px 4px 2px 20px; display: flex; align-items: center; gap: 6px; }
  .twisty { display: inline-block; width: 12px; color: var(--muted); font-size: 11px; }
  details[open] > summary .twisty { transform: rotate(90deg); }
  .kind { color: var(--node-kind); font-weight: 600; }
  .ntext { color: var(--node-text); }
</style>
</head>
<body>
<div class="app">
  <div class="toolbar">
    <button class="primary" id="btnRun">Run (F5 / Ctrl+Enter)</button>
    <button id="btnLoad">Load demo.spl</button>
    <button id="btnClear">Clear</button>
    <div class="spacer"></div>
    <span class="badge" id="engineBadge">Engine: C++ spp.exe</span>
    <span class="badge" id="statusBadge">Status: Ready</span>
  </div>

  <div class="main">
    <div class="pane">
      <div class="pane-head">
        <span>S++ Lite Code</span>
        <span style="font-weight:400;text-transform:none;">Tab inserts 4 spaces</span>
      </div>
      <textarea id="codeEditor" spellcheck="false"></textarea>
    </div>

    <div class="right">
      <div class="pane">
        <div class="pane-head"><span>Output</span></div>
        <pre class="output" id="outputBox"></pre>
      </div>
      <div class="pane">
        <div class="pane-head">
          <span>AST Tree View</span>
          <div class="pane-actions">
            <button id="btnExpand">Expand All</button>
            <button id="btnCollapse">Collapse All</button>
          </div>
        </div>
        <div class="tree-wrap" id="astTree"></div>
      </div>
    </div>
  </div>
</div>

<script>
const codeEditor = document.getElementById('codeEditor');
const outputBox = document.getElementById('outputBox');
const astTree = document.getElementById('astTree');
const statusBadge = document.getElementById('statusBadge');
const engineBadge = document.getElementById('engineBadge');

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function makeNodeEl(node) {
  const hasKids = node.kids && node.kids.length > 0;
  const labelHtml =
    '<span class="kind">' + esc(node.kind) + '</span>' +
    (node.text ? '<span class="ntext">: ' + esc(node.text) + '</span>' : '');

  if (!hasKids) {
    const div = document.createElement('div');
    div.className = 'leaf';
    div.innerHTML = labelHtml;
    return div;
  }
  const details = document.createElement('details');
  details.open = true;
  const summary = document.createElement('summary');
  summary.innerHTML = '<span class="twisty">&#9654;</span>' + labelHtml;
  details.appendChild(summary);
  for (const child of node.kids) {
    details.appendChild(makeNodeEl(child));
  }
  return details;
}

function renderAst(ast) {
  astTree.innerHTML = '';
  if (!ast) {
    astTree.innerHTML = '<div style="color:#64748b;">(No AST available)</div>';
    return;
  }
  astTree.appendChild(makeNodeEl(ast));
}

let isRunning = false;
let runCount = 0;

async function runCode() {
  if (isRunning) return;
  isRunning = true;
  const btnRun = document.getElementById('btnRun');
  btnRun.disabled = true;
  statusBadge.textContent = 'Status: Running...';
  statusBadge.className = 'badge';

  try {
    const res = await fetch('/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: codeEditor.value })
    });
    if (!res.ok) {
      throw new Error('Server returned HTTP ' + res.status);
    }
    const data = await res.json();
    runCount += 1;
    engineBadge.textContent = 'Engine: ' + (data.engine || 'C++ spp.exe');
    renderAst(data.ast);

    if (data.ok) {
      outputBox.classList.remove('err');
      outputBox.textContent = data.output || '(no output)';
      statusBadge.textContent = 'Status: Success (#' + runCount + ')';
      statusBadge.className = 'badge ok';
    } else {
      outputBox.classList.add('err');
      const prefix = data.stage === 'syntax'
        ? 'Syntax/Lex Error:\\n'
        : (data.stage === 'engine' ? 'Engine Error:\\n' : 'Runtime Error:\\n');
      outputBox.textContent = prefix + (data.error || 'Unknown error');
      statusBadge.textContent = data.stage === 'syntax'
        ? 'Status: Syntax Error'
        : (data.stage === 'engine' ? 'Status: Engine Error' : 'Status: Runtime Error');
      statusBadge.className = 'badge err';
    }
  } catch (err) {
    outputBox.classList.add('err');
    outputBox.textContent = 'App Connection Error:\\n' + (err && err.message ? err.message : String(err));
    statusBadge.textContent = 'Status: Disconnected';
    statusBadge.className = 'badge err';
  } finally {
    isRunning = false;
    btnRun.disabled = false;
  }
}

async function loadDemo() {
  try {
    const res = await fetch('/demo');
    if (!res.ok) throw new Error('Server returned HTTP ' + res.status);
    const data = await res.json();
    codeEditor.value = data.code;
    await runCode();
  } catch (err) {
    outputBox.classList.add('err');
    outputBox.textContent = 'Failed to load demo.spl:\\n' + (err && err.message ? err.message : String(err));
    statusBadge.textContent = 'Status: Load Error';
    statusBadge.className = 'badge err';
  }
}

document.getElementById('btnRun').addEventListener('click', () => { runCode(); });
document.getElementById('btnLoad').addEventListener('click', () => { loadDemo(); });
document.getElementById('btnClear').addEventListener('click', () => {
  outputBox.textContent = '';
  outputBox.classList.remove('err');
  astTree.innerHTML = '';
  statusBadge.textContent = 'Status: Cleared';
  statusBadge.className = 'badge';
});
document.getElementById('btnExpand').addEventListener('click', () => {
  astTree.querySelectorAll('details').forEach(d => d.open = true);
});
document.getElementById('btnCollapse').addEventListener('click', () => {
  astTree.querySelectorAll('details').forEach(d => d.open = false);
});

codeEditor.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const s = codeEditor.selectionStart;
    const end = codeEditor.selectionEnd;
    codeEditor.value = codeEditor.value.slice(0, s) + '    ' + codeEditor.value.slice(end);
    codeEditor.selectionStart = codeEditor.selectionEnd = s + 4;
  }
});

// Capture-phase shortcut handler so F5 and Ctrl+Enter work regardless of focused element.
window.addEventListener('keydown', (e) => {
  const isF5 = e.key === 'F5' || e.code === 'F5' || e.keyCode === 116;
  const isCtrlEnter = (e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.code === 'Enter' || e.keyCode === 13);
  if (isF5 || isCtrlEnter) {
    e.preventDefault();
    e.stopPropagation();
    runCode();
  }
}, true);

function pingServer() { fetch('/ping').catch(() => {}); }
setInterval(pingServer, 5000);
window.addEventListener('focus', pingServer);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') pingServer();
});
loadDemo();
</script>
</body>
</html>`;

// ---------- Local HTTP Server + Desktop Window ----------
let lastPing = Date.now();
let sawClient = false;

const server = http.createServer((req, res) => {
  lastPing = Date.now();
  if (req.method === 'GET' && req.url === '/') {
    sawClient = true;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(HTML_PAGE);
  } else if (req.method === 'GET' && req.url === '/demo') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ code: loadDemo() }));
  } else if (req.method === 'GET' && req.url === '/ping') {
    sawClient = true;
    res.writeHead(204);
    res.end();
  } else if (req.method === 'POST' && req.url === '/run') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        const result = evaluateCode(String(parsed.code || ''));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
    });
  } else {
    res.writeHead(404);
    res.end();
  }
});

function openDesktopWindow(url) {
  const edgeCandidates = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ];
  const edgePath = edgeCandidates.find((p) => fs.existsSync(p));
  if (edgePath) {
    const child = spawn(edgePath, [`--app=${url}`, '--window-size=1100,720'], {
      detached: true,
      stdio: 'ignore'
    });
    child.unref();
  } else {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  }
}

server.listen(0, '127.0.0.1', () => {
  const port = server.address().port;
  const url = `http://127.0.0.1:${port}`;
  console.log(`S++ Lite App running at ${url}`);
  if (!process.argv.includes('--no-browser')) {
    openDesktopWindow(url);
  }
});

// Auto-exit only after 5 minutes of no client pings/requests (avoids killing throttled background windows).
setInterval(() => {
  if (sawClient && Date.now() - lastPing > 300000) {
    server.close(() => process.exit(0));
  }
}, 15000);
