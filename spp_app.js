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
    --bg: #040d08; --text: #e7f5ec; --muted: #7f9b8a; --line: rgba(74,222,128,0.16);
    --g1: #4ade80; --g2: #22c55e; --g3: #15803d; --ok: #4ade80; --err: #f87171;
    --node-kind: #86efac; --node-text: #fcd34d;
    --tok-kw: #4ade80; --tok-str: #fcd34d; --tok-num: #67e8f9; --tok-com: #5f7a6a;
    --head: Bahnschrift, "Segoe UI", system-ui, sans-serif;
    --mono: Consolas, "Cascadia Mono", monospace;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; height: 100%; width: 100%; overflow: hidden;
    color: var(--text); font-family: "Segoe UI", system-ui, sans-serif;
    background-color: var(--bg);
    background-image:
      radial-gradient(40% 45% at 0% 0%, rgba(34,197,94,0.22), transparent 70%),
      radial-gradient(38% 45% at 100% 100%, rgba(21,128,61,0.28), transparent 70%);
    background-attachment: fixed;
  }
  .app { display: flex; flex-direction: column; height: 100vh; padding: 14px; gap: 12px; }
  .card {
    background: linear-gradient(160deg, rgba(22,52,36,0.85), rgba(6,17,11,0.96));
    border: 1px solid var(--line); border-radius: 22px;
    box-shadow: 0 18px 44px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.07);
  }
  .toolbar { display: flex; align-items: center; gap: 8px; padding: 8px 10px 8px 14px; border-radius: 999px; }
  .brand { display: flex; align-items: center; gap: 9px; margin-right: 10px; font: 700 18px var(--head); letter-spacing: 0.02em; }
  .logo {
    font-style: normal; width: 30px; height: 30px; border-radius: 10px; display: grid; place-items: center;
    background: linear-gradient(135deg, var(--g1), var(--g3)); color: #03150a; font: 800 14px var(--head);
    box-shadow: 0 0 16px rgba(34,197,94,0.55);
  }
  button {
    background: rgba(255,255,255,0.06); color: var(--text); border: 1px solid var(--line);
    border-radius: 999px; padding: 7px 16px; font: 600 13px "Segoe UI", sans-serif; cursor: pointer;
    transition: background 0.15s, box-shadow 0.15s;
  }
  button:hover { background: rgba(74,222,128,0.14); box-shadow: 0 0 14px rgba(34,197,94,0.35); }
  button:disabled { opacity: 0.55; cursor: default; box-shadow: none; }
  button:focus-visible { outline: 2px solid var(--g1); outline-offset: 2px; }
  button.primary { background: linear-gradient(135deg, var(--g1), var(--g2)); border-color: rgba(255,255,255,0.3); color: #03150a; font-weight: 700; }
  button.primary::after { content: " \\2192"; }
  button.primary:hover { box-shadow: 0 0 22px rgba(74,222,128,0.65); background: linear-gradient(135deg, #86efac, var(--g1)); }
  .spacer { flex: 1; }
  .badge { font-size: 12px; padding: 5px 12px; border-radius: 999px; background: rgba(255,255,255,0.05); border: 1px solid var(--line); color: var(--muted); }
  .badge.ok { color: var(--ok); border-color: rgba(74,222,128,0.5); }
  .badge.err { color: var(--err); border-color: rgba(248,113,113,0.5); }
  .stats { display: grid; grid-template-columns: 1.3fr 1.6fr 1fr 1fr 1fr; gap: 12px; height: 104px; }
  .stat { position: relative; padding: 12px 16px; display: flex; flex-direction: column; justify-content: center; min-width: 0; }
  .lab { font: 700 11px var(--head); letter-spacing: 0.14em; color: var(--muted); text-transform: uppercase; }
  .stat b { font: 700 34px/1.1 var(--head); letter-spacing: 0.01em; }
  .stat small { color: var(--muted); font-size: 12px; margin-left: 4px; }
  .stat.hero { flex-direction: row; align-items: center; gap: 14px; background: linear-gradient(150deg, #1fa858, #0b4d28 70%); border-color: rgba(134,239,172,0.45); box-shadow: 0 0 34px rgba(34,197,94,0.3), inset 0 1px 0 rgba(255,255,255,0.25); }
  .stat.hero .lab { color: rgba(255,255,255,0.8); }
  .ring { width: 74px; height: 74px; flex: none; }
  .ring circle { fill: none; stroke-width: 9; }
  .ring .bg { stroke: rgba(255,255,255,0.2); }
  .ring .fg { stroke: #ecfdf5; stroke-linecap: round; transform: rotate(-90deg); transform-origin: 50% 50%; transition: stroke-dashoffset 0.6s; }
  .bars { display: flex; align-items: flex-end; gap: 6px; height: 34px; margin-top: 4px; }
  .bars i { flex: 1; border-radius: 5px; background: rgba(255,255,255,0.1); height: 22%; }
  .bars i.ok { background: linear-gradient(180deg, var(--g1), var(--g3)); height: 100%; box-shadow: 0 0 10px rgba(34,197,94,0.5); }
  .bars i.bad { background: linear-gradient(180deg, #fca5a5, #b91c1c); height: 45%; }
  .main { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .right { display: grid; grid-template-rows: 42% 1fr; gap: 12px; min-height: 0; }
  .pane { display: flex; flex-direction: column; min-height: 0; overflow: hidden; transition: border-color 0.2s, box-shadow 0.2s; }
  .pane:focus-within { border-color: rgba(74,222,128,0.7); box-shadow: 0 0 0 1px rgba(74,222,128,0.3), 0 0 38px rgba(34,197,94,0.3), 0 18px 44px rgba(0,0,0,0.55); }
  .pane-head { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px 8px; }
  .ttl { display: flex; align-items: center; gap: 9px; font: 700 12px var(--head); letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted); }
  .chip { font-style: normal; font: 700 11px var(--mono); padding: 3px 7px; border-radius: 8px; background: rgba(74,222,128,0.14); color: var(--g1); border: 1px solid var(--line); letter-spacing: 0; }
  .hint { font-size: 12px; font-style: italic; color: var(--muted); }
  .pane-actions { display: flex; gap: 6px; }
  .pane-actions button { padding: 2px 10px; font-size: 11px; }
  pre.output { flex: 1; width: 100%; margin: 0; padding: 4px 16px 14px; overflow: auto; color: var(--text); font: 14px/1.5 var(--mono); }
  pre.output.err { color: var(--err); }
  .editor { flex: 1; min-height: 0; display: flex; }
  .gutter { width: 48px; flex: none; overflow: hidden; padding: 4px 10px 12px 0; text-align: right; color: var(--tok-com); user-select: none; font: 14px/21px var(--mono); }
  .gutter div { padding-bottom: 60px; }
  .code-wrap { position: relative; flex: 1; min-width: 0; }
  #hl, #codeEditor { position: absolute; top: 0; left: 0; width: 100%; height: 100%; margin: 0; padding: 4px 16px 12px 4px; border: none; outline: none; resize: none; font: 14px/21px var(--mono); white-space: pre; tab-size: 4; }
  #hl { overflow: hidden; pointer-events: none; color: var(--text); }
  #codeEditor { overflow: auto; background: transparent; color: transparent; caret-color: var(--g1); }
  #codeEditor::placeholder { color: var(--tok-com); opacity: 1; font-style: italic; }
  #codeEditor::selection { background: rgba(74,222,128,0.35); }
  .tk-kw { color: var(--tok-kw); font-weight: 700; }
  .tk-str { color: var(--tok-str); }
  .tk-num { color: var(--tok-num); }
  .tk-com { color: var(--tok-com); font-style: italic; }
  .tree-wrap { flex: 1; overflow: auto; padding: 4px 16px 12px; font: 13px/1.45 var(--mono); }
  details { margin-left: 14px; }
  .tree-wrap > details { margin-left: 0; }
  summary { cursor: pointer; list-style: none; padding: 2px 4px; border-radius: 6px; display: flex; align-items: center; gap: 6px; }
  summary::-webkit-details-marker { display: none; }
  summary:hover { background: rgba(74,222,128,0.1); }
  .leaf { padding: 2px 4px 2px 20px; display: flex; align-items: center; gap: 6px; }
  .twisty { display: inline-block; width: 12px; color: var(--muted); font-size: 11px; }
  details[open] > summary .twisty { transform: rotate(90deg); }
  .kind { color: var(--node-kind); font-weight: 600; }
  .ntext { color: var(--node-text); }
</style>
</head>
<body>
<div class="app">
  <div class="toolbar card">
    <div class="brand"><i class="logo">S+</i><span>S++ Lite</span></div>
    <button class="primary" id="btnRun">Run (F5 / Ctrl+Enter)</button>
    <button id="btnLoad">Load demo.spl</button>
    <button id="btnClear">Clear</button>
    <div class="spacer"></div>
    <span class="badge" id="engineBadge">Engine: C++ spp.exe</span>
    <span class="badge" id="statusBadge">Status: Ready</span>
  </div>

  <div class="stats">
    <div class="card stat hero">
      <svg class="ring" viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="42"></circle><circle class="fg" id="stRing" cx="50" cy="50" r="42" stroke-dasharray="263.9" stroke-dashoffset="263.9"></circle></svg>
      <div><span class="lab">Success rate</span><br><b id="stRate">--</b><small>%</small></div>
    </div>
    <div class="card stat"><span class="lab">Runs</span><b id="stRuns">0</b><div class="bars" id="stBars"></div></div>
    <div class="card stat"><span class="lab">Last run</span><div><b id="stMs">--</b><small>ms</small></div></div>
    <div class="card stat"><span class="lab">Lines</span><b id="stLines">0</b></div>
    <div class="card stat"><span class="lab">AST nodes</span><b id="stNodes">0</b></div>
  </div>

  <div class="main">
    <div class="pane card">
      <div class="pane-head">
        <span class="ttl"><i class="chip">&lt;/&gt;</i>S++ Lite Code</span>
        <span class="hint">tab inserts 4 spaces</span>
      </div>
      <div class="editor">
        <div class="gutter" id="gutter"></div>
        <div class="code-wrap">
          <pre id="hl" aria-hidden="true"></pre>
          <textarea id="codeEditor" spellcheck="false" wrap="off" placeholder="// write S++ Lite code here, then press Run (F5)"></textarea>
        </div>
      </div>
    </div>

    <div class="right">
      <div class="pane card">
        <div class="pane-head"><span class="ttl"><i class="chip">&gt;_</i>Output</span></div>
        <pre class="output" id="outputBox"></pre>
      </div>
      <div class="pane card">
        <div class="pane-head">
          <span class="ttl"><i class="chip">AST</i>Tree view</span>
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
  const t0 = performance.now();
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
    recordRun(data.ok, t0, data.ast);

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
    recordRun(false, t0, null);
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
    refreshEditor();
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
    refreshEditor();
  }
});

const hlLayer = document.getElementById('hl');
const gutter = document.getElementById('gutter');
const KEYWORDS = ['inscribe', 'perchance', 'otherwise', 'perpetuate', 'proclaim'];

function isWordChar(c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c === '_';
}
function isDigit(c) { return c >= '0' && c <= '9'; }

function highlight(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  const NL = String.fromCharCode(10);
  while (i < n) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      let j = i;
      while (j < n && text[j] !== NL) j++;
      out += '<span class="tk-com">' + esc(text.slice(i, j)) + '</span>';
      i = j;
    } else if (c === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"' && text[j] !== NL) j++;
      if (j < n && text[j] === '"') j++;
      out += '<span class="tk-str">' + esc(text.slice(i, j)) + '</span>';
      i = j;
    } else if (isWordChar(c)) {
      let j = i;
      while (j < n && isWordChar(text[j])) j++;
      const word = text.slice(i, j);
      if (isDigit(c)) out += '<span class="tk-num">' + esc(word) + '</span>';
      else if (KEYWORDS.indexOf(word) >= 0) out += '<span class="tk-kw">' + esc(word) + '</span>';
      else out += esc(word);
      i = j;
    } else {
      out += esc(c);
      i++;
    }
  }
  return out + NL + ' ';
}

function refreshEditor() {
  const text = codeEditor.value;
  hlLayer.innerHTML = highlight(text);
  const lines = text.split(String.fromCharCode(10)).length;
  const nums = [];
  for (let k = 1; k <= lines; k++) nums.push(k);
  gutter.innerHTML = '<div>' + nums.join('<br>') + '</div>';
  const sl = document.getElementById('stLines'); if (sl) sl.textContent = lines;
  syncScroll();
}
function syncScroll() {
  hlLayer.scrollTop = codeEditor.scrollTop;
  hlLayer.scrollLeft = codeEditor.scrollLeft;
  gutter.scrollTop = codeEditor.scrollTop;
}
codeEditor.addEventListener('input', refreshEditor);
codeEditor.addEventListener('scroll', syncScroll);
refreshEditor();

const history = [];
let okRuns = 0, totalRuns = 0;
function countNodes(n) {
  if (!n) return 0;
  let c = 1;
  if (n.kids) for (const k of n.kids) c += countNodes(k);
  return c;
}
function recordRun(ok, t0, ast) {
  totalRuns += 1;
  if (ok) okRuns += 1;
  history.push(ok);
  if (history.length > 7) history.shift();
  const pct = Math.round(okRuns * 100 / totalRuns);
  document.getElementById('stRate').textContent = pct;
  document.getElementById('stRing').style.strokeDashoffset = String(263.9 * (1 - okRuns / totalRuns));
  document.getElementById('stRuns').textContent = totalRuns;
  document.getElementById('stMs').textContent = Math.round(performance.now() - t0);
  document.getElementById('stNodes').textContent = countNodes(ast);
  drawBars();
}
function drawBars() {
  let h = '';
  for (let i = 0; i < 7; i++) {
    const v = history[history.length - 7 + i];
    h += '<i class="' + (v === true ? 'ok' : (v === false ? 'bad' : '')) + '"></i>';
  }
  document.getElementById('stBars').innerHTML = h;
}
drawBars();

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
outputBox.textContent = 'Write some code and press Run (F5), or click Load demo.spl.';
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
