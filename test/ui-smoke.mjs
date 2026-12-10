// Drives the real app in headless Chrome against a copy of the example garage, then checks the files
// it wrote and that the grid's totals match `garage plan --json`.
// Run: node test/ui-smoke.mjs [workDir]   (the copy and grid.png go in workDir; default a temp folder)
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const work = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(), 'garage-smoke-'));
const copy = join(work, 'smoke-data');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 4300 + Math.floor(Math.random() * 500);
const CDP_PORT = PORT + 1000;
const P = 'tacoma/front-end-refresh';

rmSync(copy, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
cpSync(join(appRoot, 'example'), copy, { recursive: true });

const cli = (...args) => execFileSync('node', [join(appRoot, 'bin/garage.mjs'), ...args, '--data', copy], { encoding: 'utf8' });
const planJson = () => JSON.parse(cli('plan', P, '--json'));
const project = () => JSON.parse(readFileSync(join(copy, P, 'project.json'), 'utf8'));
const part = (id) => project().sections.flatMap((s) => s.parts).find((p) => p.id === id);
const num = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('node', [join(appRoot, 'bin/garage.mjs'), 'ui', '--no-open', '--port', String(PORT), '--data', copy], { stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'garage-chrome-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, '--window-size=1500,1000', 'about:blank'], { stdio: 'ignore' });

let ws;
let seq = 0;
const pending = new Map();
const problems = [];
function send(method, params = {}) {
  const msg = { id: ++seq, method, params };
  ws.send(JSON.stringify(msg));
  return new Promise((res, rej) => pending.set(msg.id, { res, rej }));
}
async function js(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n  in: ${expression.slice(0, 120)}`);
  return r.result.value;
}
async function until(check, what) {
  for (let i = 0; i < 40; i++) {
    try {
      if (await check()) return;
    } catch {}
    await sleep(100);
  }
  throw new Error(`Timed out waiting for: ${what}`);
}
const idle = () => sleep(300);
const fill = (fields) =>
  js(`(() => { const f = document.querySelector('dialog[open] form, .popover form'); const v = ${JSON.stringify(fields)};
    for (const [k, val] of Object.entries(v)) { f.elements[k].value = val; f.elements[k].dispatchEvent(new Event('input', { bubbles: true })); } })()`);
const submit = () => js(`document.querySelector('dialog[open] button.primary, .popover button.primary').click()`);

async function footerMatchesPlan(what) {
  const plan = planJson();
  const shown = await js(`Object.fromEntries([...document.querySelectorAll('[data-foot]')].map((td) => [td.dataset.foot, td.textContent]))`);
  for (const cart of plan.carts) for (const key of ['subtotal', 'tax', 'fees', 'shipping', 'total']) assert.equal(shown[`${cart.vendor}:${key}`], num(cart[key]), `${what}: ${cart.vendor} ${key}`);
  assert.equal(shown['all:total'], num(plan.remaining), `${what}: overall total`);
  assert.equal(await js(`document.querySelector('[data-remaining]').textContent`), `$${num(plan.remaining)}`, `${what}: remaining`);
  assert.equal(await js(`document.querySelector('[data-spent]').textContent`), `$${num(plan.spent)}`, `${what}: spent`);
  return plan;
}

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

  const api = (path, headers = { 'X-Garage': '1' }) => fetch(`http://localhost:${PORT}/api/${path}`, { headers }).then((r) => r.status);
  assert.equal(await api('vendors', {}), 403, 'API refuses requests without the Garage header');
  assert.equal(await api('things/..%2Fx'), 400, 'API refuses names outside the garage');
  assert.equal(await api('projects/tacoma'), 400, 'API refuses incomplete names');
  const rebound = await new Promise((ok, bad) =>
    httpGet({ host: '127.0.0.1', port: PORT, path: '/api/vendors', headers: { 'X-Garage': '1', Host: 'evil.example' } }, (r) => ok(r.statusCode)).on('error', bad),
  );
  assert.equal(rebound, 403, 'API refuses other host names');

  await send('Page.navigate', { url: `http://localhost:${PORT}/#/p/${P}` });
  await until(() => js(`document.querySelectorAll('tr.part').length === 12`), 'the grid lists every part');
  await js(`window.confirm = () => true; true`);
  await footerMatchesPlan('example as loaded');
  assert.deepEqual(
    await js(`[...document.querySelectorAll('td.chosen button')].map((b) => b.dataset.key).sort()`),
    Object.entries(planJson().assignments).map(([p, v]) => `${p}:v:${v}`).sort(),
    'the chosen cell of each row is the plan assignment',
  );
  assert.equal(await js(`document.querySelector('[data-actions=amayama] .tag').textContent`), 'from cart', 'Amayama shows its real cart totals');
  assert.match(await js(`document.querySelector('tr[data-part=o2f4] .best').textContent`), /ordered RockAuto 6\.20/, 'ordered row shows vendor and price');
  assert.equal(await js(`document.querySelector('tr[data-part=g7w1] .best').textContent`), 'no price', 'unpriced row flagged');

  await js(`document.querySelector('[data-key="t5r3:v:amazon"]').click()`);
  await fill({ price: '20', fees: '', url: 'https://example.com/tie-rod' });
  await submit();
  await until(() => part('t5r3').prices.amazon?.price === 20, 'price saved');
  assert.deepEqual(part('t5r3').prices.amazon, { price: 20, url: 'https://example.com/tie-rod' }, 'price cell writes price and link');
  await idle();
  await footerMatchesPlan('after a price edit');

  writeFileSync(join(copy, P, 'project.json'), JSON.stringify({ ...project(), name: 'Front end refresh (edited by an agent)' }, null, 2) + '\n');
  await js(`(() => { const i = document.querySelector('[data-key="k3f9:qty"]'); i.value = '4'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(() => part('k3f9').qty === 4, 'qty saved');
  assert.equal(project().name, 'Front end refresh (edited by an agent)', 'an edit made on disk meanwhile is kept, not clobbered');
  await idle();

  await js(`(() => { const row = document.querySelectorAll('tr.add-row')[2]; const [n, pn, q] = row.querySelectorAll('input');
    n.value = 'Thermostat'; pn.value = '90916-03100'; q.value = '1'; pn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
  await until(() => project().sections[2].parts.some((p) => p.name === 'Thermostat'), 'part added');
  assert.deepEqual(
    (({ name, partNumber, qty, prices }) => ({ name, partNumber, qty, prices }))(project().sections[2].parts.at(-1)),
    { name: 'Thermostat', partNumber: '90916-03100', qty: 1, prices: {} },
    'new part saved at the end of its section',
  );
  await idle();

  await js(`[...document.querySelectorAll('.toolbar button')].find((b) => b.textContent === 'Add vendor').click()`);
  await fill({ pick: '', name: 'Parts Barn', tax: '7%', shipping: '5', freeShippingOver: '' });
  await submit();
  await until(() => project().vendors.includes('parts-barn'), 'vendor column added');
  assert.deepEqual(JSON.parse(readFileSync(join(copy, 'vendors.json'), 'utf8'))['parts-barn'], { name: 'Parts Barn', tax: 0.07, shipping: 5 }, 'new vendor saved');
  await idle();
  assert.equal(await js(`document.querySelectorAll('th.col-vendor').length`), 5, 'grid shows the new vendor column');

  await js(`(() => { const m = document.querySelector('tr[data-part=l8m4] .row-menu'); m.click(); })()`);
  await js(`[...document.querySelectorAll('.menu button')].find((b) => b.textContent.startsWith('Park')).click()`);
  await until(() => part('l8m4').parked === true, 'part parked');
  await idle();

  const valleyCart = planJson().carts.find((c) => c.vendor === 'valley-toyota');
  await js(`[...document.querySelectorAll('[data-actions=valley-toyota] button')].find((b) => b.textContent === 'Cart totals').click()`);
  await fill({ shipping: '2.5', tax: '3.6', fees: '0' });
  await submit();
  await until(() => project().carts?.['valley-toyota'], 'cart totals saved');
  assert.deepEqual(
    project().carts['valley-toyota'],
    { items: Object.fromEntries(valleyCart.items.map((i) => [i.part, i.qty])), shipping: 2.5, tax: 3.6, fees: 0, asOf: new Date().toLocaleDateString('en-CA') },
    'cart totals saved with the planned items',
  );
  await idle();
  assert.equal(planJson().carts.find((c) => c.vendor === 'valley-toyota').cartOverride, 'used', 'plan uses the entered cart');
  await footerMatchesPlan('after cart totals');

  const amazonCart = planJson().carts.find((c) => c.vendor === 'amazon');
  await js(`[...document.querySelectorAll('[data-actions=amazon] button')].find((b) => b.textContent === 'Mark ordered').click()`);
  await fill({ order: 'A-1' });
  await submit();
  await until(() => project().orders.length === 2, 'order recorded');
  const order = project().orders[1];
  assert.deepEqual(
    { ...order, id: 'x' },
    { id: 'x', vendor: 'amazon', date: new Date().toLocaleDateString('en-CA'), order: 'A-1', items: amazonCart.items.map(({ part, qty, price }) => ({ part, qty, price })), shipping: amazonCart.shipping, tax: amazonCart.tax, fees: amazonCart.fees, total: amazonCart.total },
    'order recorded from the planned cart',
  );
  await idle();
  const finalPlan = await footerMatchesPlan('after marking ordered');
  assert.equal(finalPlan.carts.some((c) => c.vendor === 'amazon'), false, 'ordered parts leave the plan');

  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(work, 'grid.png'), Buffer.from(data, 'base64'));

  await send('Page.navigate', { url: `http://localhost:${PORT}/#/vendors` });
  await until(() => js(`document.querySelectorAll('.sheet tbody tr').length === 6`), 'vendors page lists every vendor');
  await js(`(() => { const i = document.querySelector('[aria-label="Valley Toyota tax"]'); i.value = '8.5%'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until(() => JSON.parse(readFileSync(join(copy, 'vendors.json'), 'utf8'))['valley-toyota'].tax === 0.085, 'vendor tax edited');

  await send('Page.navigate', { url: `http://localhost:${PORT}/#/` });
  await until(() => js(`document.querySelectorAll('.card').length === 2`), 'home lists things');
  await js(`document.querySelector('.title-row .primary').click()`);
  await fill({ name: 'Garden mower' });
  await submit();
  await until(() => js(`document.querySelectorAll('.card').length === 3`), 'thing created');
  await js(`[...document.querySelectorAll('.card')].find((c) => c.textContent.includes('Garden mower')).querySelector('button').click()`);
  await fill({ name: 'Spring tune up' });
  await submit();
  await until(() => js(`location.hash === '#/p/garden-mower/spring-tune-up' && !!document.querySelector('table.grid')`), 'project created and opened');

  assert.match(cli('validate'), /OK\n$/, 'every file the app wrote is valid');
  assert.deepEqual(problems, [], 'no errors in the browser console');
  console.log(`UI smoke test passed. Screenshot: ${join(work, 'grid.png')}`);
} catch (e) {
  console.error(e.message);
  if (problems.length) console.error(`Browser errors:\n  ${problems.join('\n  ')}`);
  process.exitCode = 1;
} finally {
  ws?.close();
  chrome.kill();
  server.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
  if (!process.argv[2]) rmSync(work, { recursive: true, force: true });
}
