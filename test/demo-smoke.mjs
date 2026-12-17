// Drives the web app's demo in headless Chrome: opening it with no GitHub account, keeping an edit
// across a reload, resetting it, and leaving it. Builds the web app into a temp folder first.
// Run: node test/demo-smoke.mjs
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = mkdtempSync(join(tmpdir(), 'partfolio-demo-'));
const profile = mkdtempSync(join(tmpdir(), 'partfolio-chrome-'));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 4800 + Math.floor(Math.random() * 500);
const CDP_PORT = PORT + 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

execFileSync('npx', ['vite', 'build', '--mode', 'web', '--outDir', out, '--emptyOutDir'], { cwd: appRoot, stdio: 'ignore' });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
const server = createServer((req, res) => {
  const path = join(out, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  try {
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path));
  } catch {
    res.writeHead(404).end();
  }
}).listen(PORT);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, '--window-size=1500,1000', 'about:blank'], { stdio: 'ignore' });

let ws;
let seq = 0;
const pending = new Map();
const problems = [];
const send = (method, params = {}) => {
  const msg = { id: ++seq, method, params };
  ws.send(JSON.stringify(msg));
  return new Promise((res, rej) => pending.set(msg.id, { res, rej }));
};
async function js(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n  in: ${expression.slice(0, 120)}`);
  return r.result.value;
}
async function until(check, what) {
  for (let i = 0; i < 60; i++) {
    try {
      if (await check()) return;
    } catch {}
    await sleep(100);
  }
  throw new Error(`Timed out waiting for: ${what}`);
}
const has = (selector) => js(`!!document.querySelector(${JSON.stringify(selector)})`);
const click = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
const rowNames = () => js(`[...document.querySelectorAll('tbody[data-section="0"] tr[data-part]')].map((tr) => tr.querySelector('[data-key="' + tr.dataset.part + ':name"]').value)`);
const MOM = ['Cast iron Dutch oven, 6 qt', 'Pottery class for two'];

try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    target = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === 'page')).catch(() => null);
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') problems.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') problems.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: `http://localhost:${PORT}/` });

  await until(() => has('[data-try-demo]'), 'the connect page offers the demo');
  await click('[data-try-demo]');
  await until(() => has('a[href="#/p/holidays/christmas-list"]') && has('a[href="#/p/lexus-gx-470/repairs-and-upgrades"]'), 'the demo opens on its two sample projects');
  assert.equal(await has('[data-demo]'), true, 'a banner says it is a demo');
  assert.equal(await has('[data-backup]'), false, 'with no Back up button, since there is nowhere to back up to');

  await js(`location.hash = '#/p/holidays/christmas-list'`);
  await until(async () => JSON.stringify(await rowNames()) === JSON.stringify(MOM), "the Christmas list's first person");
  assert.equal(await js(`document.querySelector('tbody[data-section="0"] tr.add-row input').placeholder`), '+ Gift', 'the list calls each row a Gift');

  await js(`(() => { const el = document.querySelector('tbody[data-section="0"] tr.add-row input'); el.focus(); })()`);
  await send('Input.insertText', { text: 'Wool scarf' });
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await until(async () => (await rowNames()).includes('Wool scarf'), 'a gift added in the demo');
  await send('Page.reload');
  await until(async () => JSON.stringify(await rowNames()) === JSON.stringify([...MOM, 'Wool scarf']), 'is still there after a reload');

  await click('[data-demo-reset]');
  await until(() => has('.mantine-Modal-content [data-submit]'), 'reset asks first');
  await click('.mantine-Modal-content [data-submit]');
  await until(async () => JSON.stringify(await rowNames()) === JSON.stringify(MOM), 'Reset demo puts the sample back');

  await click('[data-demo-leave]');
  await until(() => has('.mantine-Modal-content [data-submit]'), 'leaving asks first');
  await click('.mantine-Modal-content [data-submit]');
  await until(() => has('[data-connect]') && has('[data-try-demo]'), 'Connect your own repo leaves the demo for the connect page');
  assert.equal(await js(`['partfolio:auth', 'partfolio:demo'].map((k) => localStorage.getItem(k)).join()`), ',', 'and forgets the demo');

  assert.deepEqual(problems, [], 'no errors in the browser console');
  console.log('Demo smoke test passed.');
} catch (e) {
  console.error(e.message);
  if (problems.length) console.error(`Browser errors:\n  ${problems.join('\n  ')}`);
  process.exitCode = 1;
} finally {
  ws?.close();
  chrome.kill();
  server.close();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
  rmSync(out, { recursive: true, force: true });
}
