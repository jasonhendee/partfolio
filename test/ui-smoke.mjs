// Drives the real app in headless Chrome against a copy of the example data, then checks the files
// it wrote and that the grid's totals match `partfolio plan --json`. Serves the built app, so build first
// (npm run test:ui does).
// Run: node test/ui-smoke.mjs [workDir]   (the copy and screenshots go in workDir; default a temp folder)
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const work = process.argv[2] ? resolve(process.argv[2]) : mkdtempSync(join(tmpdir(), 'partfolio-smoke-'));
const copy = join(work, 'smoke-data');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 4300 + Math.floor(Math.random() * 500);
const CDP_PORT = PORT + 1000;
const P = 'tacoma/front-end-refresh';

rmSync(copy, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
cpSync(join(appRoot, 'example'), copy, { recursive: true });
// The example's order is due on a fixed day; push it far ahead so it never turns late as the calendar moves on.
{
  const file = join(copy, 'orders.json');
  writeFileSync(file, readFileSync(file, 'utf8').replace('"expected": "2026-12-15"', '"expected": "2099-12-15"'));
}

const cli = (...args) => execFileSync('node', [join(appRoot, 'bin/partfolio.mjs'), ...args, '--data', copy], { encoding: 'utf8' });
const planJson = () => JSON.parse(cli('plan', P, '--json'));
const project = () => JSON.parse(readFileSync(join(copy, P, 'project.json'), 'utf8'));
const part = (id) => project().sections.flatMap((s) => s.parts).find((p) => p.id === id);
const num = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shopsFile = () => JSON.parse(readFileSync(join(copy, 'shops.json'), 'utf8'));
// Every order, oldest first, with its id.
const orderList = () => Object.entries(JSON.parse(readFileSync(join(copy, 'orders.json'), 'utf8'))).map(([id, o]) => ({ id, ...o }));

const server = spawn('node', [join(appRoot, 'bin/partfolio.mjs'), 'ui', '--no-open', '--port', String(PORT), '--data', copy], { stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'partfolio-chrome-'));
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
const OPEN = `.mantine-Modal-content form, .mantine-Popover-dropdown form, .mantine-Drawer-content form`;
const click = (selector) => js(`document.querySelector(${JSON.stringify(selector)}).click()`);
// A real mouse click at the element's centre, which moves focus the way a person's click does.
const mouseClick = async (selector) => {
  const { x, y } = await js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
};
const textOf = (selector) => js(`document.querySelector(${JSON.stringify(selector)})?.textContent`);
const press = async (key) => {
  const keys = { Enter: { code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }, Escape: { code: 'Escape', windowsVirtualKeyCode: 27 } };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, ...keys[key] });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: keys[key].code, windowsVirtualKeyCode: keys[key].windowsVirtualKeyCode });
};
// Types into a field the way a person does: focus, replace what is there, type.
const type = async (selector, text) => {
  await js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.focus(); el.select(); })()`);
  await send('Input.insertText', { text });
};
// Sets fields of the open dialog or popover by name, one at a time so fields that appear can be filled.
async function fill(fields) {
  for (const [name, value] of Object.entries(fields)) {
    await until(() => js(`!!document.querySelector(${JSON.stringify(OPEN)})?.elements[${JSON.stringify(name)}]`), `field ${name}`);
    await js(`(() => { const el = document.querySelector(${JSON.stringify(OPEN)}).elements[${JSON.stringify(name)}];
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); })()`);
    await sleep(50);
  }
}
// Picks a day in a calendar field the way a person does: open it, step to the month, click the day.
async function pickDate(selector, iso) {
  await click(selector);
  await until(() => js(`!!document.querySelector('.mantine-DatePickerInput-day')`), `the calendar of ${selector}`);
  const today = await js(`(() => { const el = document.querySelector('.mantine-DatePickerInput-day[data-today]:not([data-selected])'); return el && [el.hasAttribute('data-highlight-today'), getComputedStyle(el).fontWeight]; })()`);
  if (today) assert.deepEqual(today, [true, '700'], 'the calendar marks today');
  const [y, m, d] = iso.split('-').map(Number);
  for (let i = 0; i < 36; i++) {
    const shown = new Date(`${await js(`document.querySelector('.mantine-DatePickerInput-calendarHeaderLevel').textContent`)} 1`);
    const diff = (y - shown.getFullYear()) * 12 + (m - 1 - shown.getMonth());
    if (!diff) break;
    await js(`document.querySelector('.mantine-DatePickerInput-calendarHeaderControl[data-direction="${diff > 0 ? 'next' : 'previous'}"]').click()`);
    await sleep(50);
  }
  await js(`[...document.querySelectorAll('.mantine-DatePickerInput-day:not([data-outside])')].find((b) => b.textContent === '${d}').click()`);
  await until(() => js(`!document.querySelector('.mantine-DatePickerInput-day')`), 'the calendar closes');
}
const shot = async (name) => writeFileSync(join(work, name), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
const submit = () => click(`:is(${OPEN}) [data-submit]`);
const menuItem = async (opener, label) => {
  await click(opener);
  await until(() => js(`[...document.querySelectorAll('[role=menuitem]')].some((b) => b.textContent.startsWith(${JSON.stringify(label)}))`), `menu item ${label}`);
  await js(`[...document.querySelectorAll('[role=menuitem]')].find((b) => b.textContent.startsWith(${JSON.stringify(label)})).click()`);
};
const shopAction = (shop, label) => menuItem(`th[data-shop=${shop}] .shop-menu`, label);
const openPrice = async (key) => {
  await click(`[data-key="${key}"]`);
  await until(() => js(`!!document.querySelector('.mantine-Popover-dropdown form')`), `price form for ${key}`);
};

// What each shop column shows: what is left to buy there plus what its orders cost, for shops with something left.
const shopColumns = (plan) => Object.fromEntries(Object.entries(plan.shops).map(([id, t]) => [id, num(t.total + (plan.ordered[id]?.total ?? 0))]));

// What pointing at a total's cell lists, by piece. With `full`, also its heading, its ordered and to-buy split, and its total.
// It points near the cell's bottom left corner, away from the amount, since the whole cell shows it.
async function breakdown(selector, full) {
  const at = await js(`(() => { const r = document.querySelector('${selector}').closest('td').getBoundingClientRect(); return { x: r.x + 4, y: r.bottom - 4 }; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
  await until(() => js(`!!document.querySelector('[data-breakdown]')`), `the breakdown of ${selector}`);
  const pick = (attr) => js(`Object.fromEntries([...document.querySelectorAll('[data-breakdown] [${attr}]')].map((l) => [l.getAttribute('${attr}'), l.querySelector('[data-amount]').textContent]))`);
  const lines = full
    ? { heading: await textOf('[data-breakdown] > p'), split: await pick('data-split'), pieces: await pick('data-piece'), total: await textOf('[data-breakdown] [data-total] [data-amount]') }
    : await pick('data-piece');
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
  await until(() => js(`!document.querySelector('[data-breakdown]')`), 'the breakdown closes');
  return lines;
}

async function footerMatchesPlan(what) {
  const plan = planJson();
  const shown = await js(`Object.fromEntries([...document.querySelectorAll('[data-foot]')].map((td) => [td.dataset.foot, td.textContent]))`);
  assert.deepEqual(shown, { ...shopColumns(plan), best: num(plan.remaining), spent: num(plan.spent) }, `${what}: column totals`);
  assert.deepEqual(
    await js(`[...document.querySelectorAll('td.chosen [data-key]')].map((b) => b.dataset.key).sort()`),
    Object.entries(plan.best).map(([p, b]) => `${p}:v:${b.shop}`).sort(),
    `${what}: the highlighted cell of each row is its best price`,
  );
  const cents = (n) => num(Math.round(n * 100) / 100);
  // A bar leaves out a half with nothing in it.
  const bar = (spent, remaining, show) => [spent, remaining].filter((n) => Math.round(n * 100)).map(show);
  assert.deepEqual(await js(`[...document.querySelectorAll('[data-spend-stat] [data-amount]')].map((a) => a.textContent)`), bar(plan.spent, plan.remaining, num), `${what}: the Total card's bar shows spent, then remaining, leaving out $0`);
  assert.equal(await js(`document.querySelector('[data-spend-stat] [data-total]').textContent`), cents(plan.spent + plan.remaining), `${what}: the Total card`);
  const whole = (n) => `$${Math.round(n)}`;
  assert.deepEqual(
    await js(`Object.fromEntries([...document.querySelectorAll('[data-shop-bar]')].map((el) => [el.dataset.shopBar, [...el.querySelectorAll('[data-amount]')].map((a) => a.textContent)]))`),
    Object.fromEntries(project().shops.filter((id) => plan.shops[id] || plan.ordered[id]).map((id) => [id, bar(plan.ordered[id]?.total ?? 0, plan.shops[id]?.total ?? 0, whole)])),
    `${what}: each shop's bar shows what its orders cost, then what is left to buy there`,
  );
  const sections = await js(`[...document.querySelectorAll('tbody[data-section]')].map((s) => [Number(s.dataset.section), s.querySelector('[data-section-best]')?.textContent ?? '', [...s.querySelectorAll('[data-section-sub]')].map((a) => a.textContent)])`);
  assert.deepEqual(
    sections,
    sections.map(([i]) => {
      const { amount, remaining } = plan.sections[i];
      return [i, amount ? num(amount) : '', amount ? bar(amount - remaining, remaining, cents) : []];
    }),
    `${what}: each section's total beside its part count, and its spent and remaining in those columns`,
  );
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
  // Act as the focused window, as a real one is, so focus styles apply.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  const api = (path, headers = { 'X-Partfolio': '1' }) => fetch(`http://localhost:${PORT}/api/${path}`, { headers }).then((r) => r.status);
  assert.equal(await api('shops', {}), 403, 'API refuses requests without the Partfolio header');
  assert.equal(await api('groups/..%2Fx'), 400, 'API refuses names outside the data folder');
  assert.equal(await api('projects/tacoma'), 400, 'API refuses incomplete names');
  const rebound = await new Promise((ok, bad) =>
    httpGet({ host: '127.0.0.1', port: PORT, path: '/api/shops', headers: { 'X-Partfolio': '1', Host: 'evil.example' } }, (r) => ok(r.statusCode)).on('error', bad),
  );
  assert.equal(rebound, 403, 'API refuses other host names');

  await send('Page.navigate', { url: `http://localhost:${PORT}/#/p/${P}` });
  await until(() => js(`document.querySelectorAll('tr.part').length === 12`), 'the grid lists every part');
  await footerMatchesPlan('example as loaded');
  assert.equal(await js(`document.querySelector('table.grid').offsetWidth <= document.querySelector('.table-wrap').clientWidth`), true, 'the whole grid fits a desktop window');
  assert.equal(await js(`(() => { const w = document.querySelector('.table-wrap'); return w.scrollHeight <= Math.max(w.clientHeight, w.querySelector('table').offsetHeight); })()`), true, 'nothing hangs past the grid to make it scroll when its rows fit');
  await shot('grid.png');
  {
    // A narrow desktop window gets the phone list, and the wheel over it scrolls the page.
    await send('Emulation.setDeviceMetricsOverride', { width: 719, height: 600, deviceScaleFactor: 1, mobile: false });
    await until(() => js(`!!document.querySelector('.phone-part[data-part]')`), 'a narrow window shows the phone list');
    const at = await js(`(() => { const r = document.querySelector('.phone-part[data-part]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: Math.min(r.y + r.height / 2, 500) }; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at, deltaX: 0, deltaY: 300 });
    await until(() => js(`scrollY > 0`), 'the wheel over the list scrolls the page');
    await js(`scrollTo(0, 0)`);
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await idle();
  assert.equal(await js(`document.documentElement.scrollWidth <= window.innerWidth`), true, 'no sideways page scroll on a phone');
  await shot('phone.png');
  {
    const plan = planJson();
    assert.equal(await js(`document.querySelectorAll('.phone-part[data-part]').length`), 12, 'a phone lists every part');
    assert.deepEqual(
      await js(`Object.fromEntries([...document.querySelectorAll('[data-shop-total] [data-foot]')].map((el) => [el.dataset.foot, el.textContent]))`),
      shopColumns(plan),
      'a phone shows each shop total from the plan',
    );
    assert.deepEqual(
      await js(`Object.fromEntries([...document.querySelectorAll('.phone-part[data-part]')].filter((el) => el.querySelector('.phone-best')).map((el) => [el.dataset.part, el.querySelector('.phone-best').textContent]))`),
      Object.fromEntries(Object.entries(plan.best).map(([p, b]) => [p, `${num(b.amount)}${shopsFile()[b.shop].name}`])),
      'a phone shows each part at its best shop and amount',
    );
    const partLines = () => js(`document.querySelectorAll('.phone-part[data-part]').length`);
    await mouseClick('section[data-section="0"] .phone-section-name .nowrap');
    await until(async () => (await partLines()) === 12 - project().sections[0].parts.length, 'tapping anywhere on a section row folds it');
    await mouseClick('section[data-section="0"] .phone-section-name .nowrap');
    await until(async () => (await partLines()) === 12, 'and tapping again unfolds it');
    await click('[data-collapse-all]');
    await until(async () => (await partLines()) === 0, 'one button folds every section on a phone');
    await click('[data-collapse-all]');
    await until(async () => (await partLines()) === 12, 'and unfolds them again');
    // On a phone the legend's chips sit behind a filter button.
    const best = Object.keys(plan.best).length + plan.unpriced.length;
    await click('[data-action=legend]');
    await until(() => js(`!!document.querySelector('[data-phone-legend] [data-legend=best]')`), 'the filter button opens the chips');
    assert.equal(await js(`!!document.querySelector('[data-phone-legend] [data-legend-clear]')`), false, 'with nothing picked there is nothing to clear');
    await click('[data-phone-legend] [data-legend=best]');
    await until(async () => (await partLines()) === best, 'a phone narrows its list to the picked rows');
    assert.match(await js(`document.querySelector('[data-action=legend]').getAttribute('aria-label')`), /^Showing Needed only$/, 'and the button says what it shows');
    assert.equal(await textOf('[data-phone-legend] [data-legend-clear]'), 'Clear filter', 'the legend has a clear action');
    await click('[data-phone-legend] [data-legend-clear]');
    await until(async () => (await partLines()) === 12, 'Clear filter shows every row again');
    await until(() => js(`!document.querySelector('[data-phone-legend]')`), 'and closes the menu');
    {
      // A tap away from an open menu only closes it; the part under the finger doesn't open.
      if (!(await js(`!!document.querySelector('[data-phone-legend]')`))) await click('[data-action=legend]');
      await until(() => js(`!!document.querySelector('[data-phone-legend]')`), 'the chips are open');
      const [x, y] = await js(`(() => { const el = document.querySelector('.phone-part[data-part=k3f9]'); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return [r.x + 20, r.y + r.height / 2]; })()`);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await until(() => js(`!document.querySelector('[data-phone-legend]')`), 'tapping away closes the chips');
      await sleep(300);
      assert.equal(await js(`!!document.querySelector('[data-part-sheet] .sheet-header')`), false, 'without opening the part under the finger');
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await until(() => js(`!!document.querySelector('[data-part-sheet] .sheet-header')`), 'and the next tap opens it');
      await js(`document.querySelector('[data-part-sheet] .mantine-Modal-close').click()`);
      await until(() => js(`!document.querySelector('[data-part-sheet] .sheet-header')`), 'the part sheet closes');
    }
    // A finger holds a part's grip, then drags it, as on a phone.
    const touchDrag = async (fromSel, toSel) => {
      await js(`document.querySelector(${JSON.stringify(fromSel)}).scrollIntoView({ block: 'center' })`);
      await sleep(100);
      const at = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      const [x, y] = await at(fromSel);
      const [, ty] = await at(toSel);
      const touch = (type, ty2) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: ty2 }] });
      await touch('touchStart', y);
      await sleep(400);
      for (let i = 1; i <= 12; i++) {
        await touch('touchMove', y + ((ty - y) * i) / 12);
        await sleep(30);
      }
      await sleep(250);
      await touch('touchEnd');
    };
    await type('[data-search]', 'disc');
    await until(() => js(`document.querySelectorAll('.phone-part[data-part]').length < 12`), 'search narrows the phone list');
    assert.equal(await js(`getComputedStyle(document.querySelector('[data-grip]')).visibility`), 'hidden', 'grips hide while searching, since a filtered list has nowhere sensible to drop');
    await click('[data-clear-search]');
    await until(() => js(`document.querySelectorAll('.phone-part[data-part]').length === 12 && getComputedStyle(document.querySelector('[data-grip]')).visibility === 'visible'`), 'and come back when the search clears');
    const order = () => project().sections[0].parts.map((x) => x.id);
    const before = order();
    await touchDrag('[data-grip=k3f9]', '.phone-part[data-part=s4n8]');
    await until(() => order().indexOf('k3f9') === 2, 'holding a grip and dragging moves a part on a phone');
    await idle();
    await touchDrag('[data-grip=k3f9]', `.phone-part[data-part=${before[0] === 'k3f9' ? before[1] : before[0]}]`);
    await until(() => order().join() === before.join(), 'and moves it back');
    await idle();
    await click('.phone-part[data-part=k3f9]');
    await until(() => js(`!!document.querySelector('[data-phone-price=amazon]')`), 'the part sheet');
    {
      const shopsBefore = project().shops;
      await sleep(500); // the sheet slides in
      await touchDrag('[data-shop-grip=amazon]', '[data-shop-row][data-shop=overseas-parts]');
      await until(() => project().shops.join() === 'valley-toyota,amazon,overseas-parts', "dragging a shop's grip in the part sheet moves the shop");
      await idle();
      await touchDrag('[data-shop-grip=amazon]', '[data-shop-row][data-shop=valley-toyota]');
      await until(() => project().shops.join() === shopsBefore.join(), 'and moves it back');
      await idle();
    }
    await click('[data-phone-price=amazon]');
    await fill({ price: '55.50' });
    await submit();
    await until(() => part('k3f9').prices.amazon?.price === 55.5, 'a price set on a phone is saved');
    await until(() => js(`document.querySelector('[data-phone-price=amazon]')?.textContent === '$55.50'`), 'saving a price goes back to the part');
    await click('[data-phone-price=amazon]');
    await fill({ price: '' });
    await submit();
    await until(() => part('k3f9').prices.amazon === undefined, 'an emptied price is removed');
    {
      // A price typed in can be ordered at once, and the part sheet closes behind the order.
      const cancel = () => js(`[...document.querySelectorAll('[data-order-form] button')].find((b) => b.textContent === 'Cancel').click()`);
      const orderOnly = () => js(`document.querySelector('[data-order-form] input[value=k3f9]')?.checked === true && !document.querySelector('[data-part-sheet] .sheet-header')`);
      await click('[data-phone-price=amazon]');
      await fill({ price: '44.10' });
      await click('[data-record-order]');
      await until(() => part('k3f9').prices.amazon?.price === 44.1, 'Record order saves the price typed first');
      await until(orderOnly, 'then opens the order with the part ticked, the part sheet closed');
      await cancel();
      await until(() => js(`!document.querySelector('[data-order-form]')`), 'the order closes');
      // The part sheet orders at the part's cheapest shop, as a wide screen's row menu does.
      await click('.phone-part[data-part=k3f9]');
      await until(() => js(`!!document.querySelector('[data-sheet-order=k3f9]')`), "the part sheet offers to record an order");
      const best = planJson().best.k3f9.shop;
      assert.equal(await textOf('[data-sheet-order=k3f9]'), `Record order at ${JSON.parse(readFileSync(join(copy, 'shops.json'), 'utf8'))[best].name}`, 'at its cheapest shop');
      await click('[data-sheet-order=k3f9]');
      await until(orderOnly, 'which opens the order with the part ticked, the part sheet closed');
      await cancel();
      await until(() => js(`!document.querySelector('[data-order-form]')`), 'the order closes');
      await click('.phone-part[data-part=k3f9]');
      await until(() => js(`!!document.querySelector('[data-phone-price=amazon]')`), 'the part sheet again');
      await click('[data-phone-price=amazon]');
      await fill({ price: '' });
      await submit();
      await until(() => part('k3f9').prices.amazon === undefined, 'and the price is removed again');
      await sleep(500); // the sheet slides in
    }
    {
      // Pulling the sheet down by its header closes it.
      const [x, y] = await js(`(() => { const r = document.querySelector('[data-part-sheet] .sheet-header').getBoundingClientRect(); return [r.x + r.width / 3, r.y + 8]; })()`);
      const touch = (type, ty) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: ty }] });
      await touch('touchStart', y);
      for (let i = 1; i <= 10; i++) {
        await touch('touchMove', y + i * 40);
        await sleep(30);
      }
      await touch('touchEnd');
      await until(() => js(`!document.querySelector('[data-part-sheet] .sheet-header')`), 'pulling a sheet down closes it');
    }
    await click('.phone-part[data-part=o2f4]');
    await until(() => js(`!!document.querySelector('[data-phone-price=amazon]')`), 'the ordered part sheet');
    assert.deepEqual(await js(`[...document.querySelectorAll('[data-phone-price]')].map((b) => [b.dataset.phonePrice, Boolean(b.dataset.opensOrder)])`), [...new Set([...project().shops, 'rockauto'])].map((shop) => [shop, shop === 'rockauto']), 'an ordered part lists every shop, and the one it was bought from opens the order');
    assert.equal(await textOf('[data-phone-price=rockauto]'), '$6.20', 'the shop it was bought from shows what was paid');
    assert.equal(await js(`!!document.querySelector('[data-prices-locked]')`), true, 'and says so');
    const cancelOrder = () => js(`[...document.querySelectorAll('[data-order-form] button')].find((b) => b.textContent === 'Cancel').click()`);
    await click('[data-part-sheet] [data-ordered-badge=o2f4]');
    await until(() => js(`document.querySelector('[data-order-form] input[name=order]')?.value === 'W-1001' && !document.querySelector('[data-part-sheet] [data-ordered-badge]')`), "the sheet's ordered tag closes the sheet and opens its order");
    await cancelOrder();
    await until(() => js(`!document.querySelector('[data-order-form]')`), 'the order closes');
    await click('.phone-line [data-ordered-badge=o2f4]');
    await until(() => js(`document.querySelector('[data-order-form] input[name=order]')?.value === 'W-1001'`), "an ordered part's tag in the list opens its order");
    await cancelOrder();
    await until(() => js(`!document.querySelector('[data-order-form]')`), 'the order closes again');
    await idle();
    await menuItem('[data-action=project-menu]', 'Fields');
    await until(() => js(`!!document.querySelector('[data-columns-form]')`), 'the fields form from the phone menu');
    assert.equal(
      await js(`[...document.querySelectorAll('[data-columns-form] input[aria-label="Field name"]')].every((el) => el.offsetWidth > 200)`),
      true,
      'on a phone each field name gets the full width',
    );
    await js(`[...document.querySelectorAll('[data-columns-form] button')].find((b) => b.textContent === 'Cancel').click()`);
    await idle();
  }
  await send('Emulation.clearDeviceMetricsOverride');
  await idle();
  assert.equal(await textOf('tr[data-part=o2f4] .best'), 'RockAutoordered', 'an ordered row shows where it was ordered');
  assert.equal(await textOf('tr[data-part=o2f4] .spent'), '$6.20', 'ordered row shows what it cost');
  {
    // An ordered part's other prices stay editable; the one it was bought at opens the order (below).
    await click('[data-key="o2f4:v:amazon"]');
    await until(() => js(`document.querySelectorAll('.mantine-Popover-dropdown form').length === 1`), "an ordered part's other prices open the price box");
    await press('Escape');
    await until(() => js(`!document.querySelector('.mantine-Popover-dropdown form')`), 'which Escape closes');
    await js(`document.activeElement.blur()`);
  }
  const cursor = (sel) => js(`getComputedStyle(document.querySelector('${sel}')).cursor`);
  assert.deepEqual(
    [await cursor('[data-key="k3f9:v:amazon"]'), await cursor('[data-key="o2f4:expected"]'), await cursor('[data-key="k3f9:partNumber"]'), await cursor('tr[data-part=k3f9] a.link'), await cursor('[data-action=orders]')],
    ['text', 'text', 'text', 'pointer', 'pointer'],
    'editable cells show the text cursor, links and buttons the hand',
  );
  assert.equal(await js(`document.querySelector('tr[data-part=o2f4] [aria-label^="Delete"]')`), null, 'an ordered part has no delete button');

  const rowsIn = (si) => js(`document.querySelectorAll('tbody[data-section="${si}"] tr.part').length`);
  const shown = await rowsIn(0);
  await click('[data-collapse="0"]');
  await until(async () => (await rowsIn(0)) === 0, 'a section collapses');
  await send('Page.reload');
  await until(() => js(`document.querySelectorAll('tbody[data-section]').length > 1`), 'the grid reloads');
  assert.equal(await rowsIn(0), 0, 'a collapsed section stays collapsed after a reload');
  assert.ok((await rowsIn(1)) > 0, 'other sections stay open');
  await click('[data-collapse-all]');
  await until(() => js(`document.querySelectorAll('tr.part').length === 0`), 'collapse all hides every part');
  assert.equal(await js(`document.querySelector('[data-collapse-all]').getAttribute('aria-label')`), 'Expand all sections');
  await click('[data-collapse-all]');
  await until(() => js(`document.querySelectorAll('tr.part').length === 12`), 'expand all shows every part');
  assert.equal(await rowsIn(0), shown);
  // On a wide screen too, a click anywhere on a section's row folds it, except on its name, which edits it.
  await mouseClick('tbody[data-section="0"] tr.section .section-head > .nowrap');
  await until(async () => (await rowsIn(0)) === 0, "clicking a section's row collapses it");
  await mouseClick('tbody[data-section="0"] tr.section .section-head > .nowrap');
  await until(async () => (await rowsIn(0)) === shown, 'and again expands it');
  await mouseClick('tbody[data-section="0"] tr.section input.section-name');
  await sleep(200);
  assert.equal(await rowsIn(0), shown, "clicking the section's name edits it instead");
  await js(`document.activeElement.blur()`);

  const visibleParts = () => js(`[...document.querySelectorAll('tr.part')].map((r) => r.dataset.part)`);
  await type('[data-search]', '3529');
  await until(async () => (await visibleParts()).length === 3, 'search filters as you type');
  assert.deepEqual(await visibleParts(), ['k3f9', 'p7a2', 'b2k6'], 'search finds part numbers');
  assert.equal(await js(`document.querySelectorAll('tbody[data-section]').length`), 1, 'sections without a match are hidden');
  assert.equal(await js(`document.querySelectorAll('tr.add-row').length`), 0, 'no add rows while searching');
  assert.match(await textOf('tr.section .section-head .nowrap'), /^3 of (\d+) parts · \$[\d,.]+ for all \1$/, "a narrowed section's amount says it is for all its parts");
  await type('[data-search]', 'front disc');
  await until(async () => (await visibleParts()).length === 2, 'every word must match');
  assert.deepEqual(await visibleParts(), ['k3f9', 'p7a2']);
  await type('[data-search]', '4504639535');
  await until(async () => (await visibleParts()).join() === 't5r3', 'search ignores dashes');
  await until(() => js(`!!document.querySelector('[data-clear-search]')`), 'a clear button shows while searching');
  await click('[data-clear-search]');
  await until(() => js(`document.querySelectorAll('tr.part').length === 12 && document.querySelector('[data-search]').value === ''`), 'the clear button empties the search');

  // The warnings open from anywhere on their line, and a part named in them is a link to its row,
  // which opens its folded section and scrolls it into view.
  await js(`document.querySelector('[data-warnings-toggle] svg').dispatchEvent(new MouseEvent('click', { bubbles: true }))`);
  await until(() => js(`!!document.querySelector('[data-reveal=g7w1]')?.checkVisibility()`), 'clicking the warning icon opens the list');
  assert.equal(await textOf('[data-reveal=g7w1]'), 'Gasket, water outlet', 'the part with no price is named as a link');
  await click('[data-section-row="2"] [data-collapse]');
  await until(() => js(`!document.querySelector('tr[data-part=g7w1]')`), 'its section folds');
  await click('[data-reveal=g7w1]');
  await until(() => js(`(() => { const r = document.querySelector('tr[data-part=g7w1]')?.getBoundingClientRect(); const box = document.querySelector('.table-wrap').getBoundingClientRect(); return r && r.top >= box.top && r.bottom <= box.bottom; })()`), 'the link opens its section and brings the row into view');
  {
    // A section's heading sticks under the column headings while its rows scroll beneath it, once
    // the link's smooth scroll has settled.
    await until(async () => { const top = await js(`document.querySelector('.table-wrap').scrollTop`); await sleep(100); return top === (await js(`document.querySelector('.table-wrap').scrollTop`)); }, 'the scroll settles');
    await js(`document.querySelector('.table-wrap').scrollTo({ top: 0, behavior: 'instant' })`);
    const row = `document.querySelector('[data-section-row="0"]')`;
    const below = await js(`${row}.getBoundingClientRect().top`);
    await js(`document.querySelector('.table-wrap').scrollTo({ top: 60, behavior: 'instant' })`);
    await until(() => js(`${row}.hasAttribute('data-stuck')`), 'a section heading with rows under it is marked stuck');
    assert.ok(Math.abs((await js(`${row}.getBoundingClientRect().top`)) - below) < 1, 'and stays where it was, under the column headings');
    await js(`document.querySelector('.table-wrap').scrollTo({ top: 0, behavior: 'instant' })`);
    await until(() => js(`!${row}.hasAttribute('data-stuck')`), 'and is not stuck at the top of the grid');
  }
  {
    const at = await js(`(() => { const r = document.querySelector('[data-key="k3f9:partNumber"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    await idle();
    assert.deepEqual(
      await js(`(() => { const el = document.activeElement; return [el.dataset.key, el.selectionStart, el.selectionEnd, el.value.length]; })()`),
      ['k3f9:partNumber', 0, '43512-35290'.length, '43512-35290'.length],
      'clicking a cell selects all its text',
    );
    await js(`document.activeElement.blur()`);
  }
  await type('[data-search]', 'zzz');
  await until(() => js(`!!document.querySelector('[data-no-match]')`), 'search says when nothing matches');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await until(() => js(`document.querySelectorAll('tr.part').length === 12`), 'Escape clears the search');
  await type('[data-search]', 'engine');
  await until(() => js(`document.querySelectorAll('tr.part').length === 3`), "search finds a section's parts by its name");
  assert.equal(await js(`[...document.querySelectorAll('tr.part')].every((tr) => tr.closest('tbody').dataset.section === '2')`), true, 'only the Engine parts');
  await click('[data-clear-search]');
  await until(() => js(`document.querySelectorAll('tr.part').length === 12`), 'clearing the search shows every row');
  assert.equal(await textOf('tr[data-part=g7w1] .best'), 'no price', 'unpriced row flagged');
  assert.equal(await js(`document.querySelector('tr[data-part=b2k6]').classList.contains('zero')`), true, 'a qty 0 alternative is dimmed');
  assert.equal(await textOf('tr[data-part=b2k6] .best'), '', 'a qty 0 alternative has no best');
  assert.equal(await textOf('[data-key="k3f9:v:overseas-parts"]'), '$64.10+$6.50', 'an international price shows its duties and taxes');
  {
    // A price cell opens its price box on Enter, and gets the focus back when the box closes.
    const cell = '[data-key="k3f9:v:overseas-parts"]';
    const opened = () => js(`[...document.querySelectorAll('.mantine-Popover-dropdown')].some((d) => d.offsetParent)`);
    await js(`document.querySelector('${cell}').focus()`);
    await press('Enter');
    await until(opened, 'Enter on a price cell opens its price box');
    await until(() => js(`!!document.activeElement.closest('.mantine-Popover-dropdown')`), 'with the focus in it');
    await press('Escape');
    await until(async () => !(await opened()), 'Escape closes the price box');
    await until(async () => (await js(`document.activeElement?.dataset.key`)) === 'k3f9:v:overseas-parts', 'closing the price box puts the focus back on the cell');
    await press('Enter');
    await until(opened, 'so Enter opens it again');
    await until(() => js(`!!document.activeElement.closest('.mantine-Popover-dropdown')`), 'with the focus in it again');
    await press('Escape');
    await until(async () => !(await opened()), 'Escape closes it');
    await js(`document.activeElement.blur()`);
  }
  {
    const hover = async (sel) => {
      const at = await js(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
      return js(`document.querySelector('${sel}').title`);
    };
    assert.equal(await hover('[data-key="t5r3:col:name-code"]'), '45046(RH)/45047(LH)', 'cut-off text shows in full on hover');
    assert.equal(await hover('[data-key="k3f9:col:name-code"]'), '', 'text that fits gets no tooltip');
  }

  const scrolled = await js(`(() => { const el = document.querySelector('.table-wrap'); el.scrollTop = 60; return el.scrollTop; })()`);
  assert.ok(scrolled > 0, 'the grid scrolls inside itself');
  await openPrice('t5r3:v:amazon');
  await fill({ price: '20', url: 'https://example.com/tie-rod' });
  await submit();
  await until(() => part('t5r3').prices.amazon?.price === 20, 'price saved');
  const today = new Date().toLocaleDateString('en-CA');
  assert.deepEqual(part('t5r3').prices.amazon, { price: 20, seen: today, url: 'https://example.com/tie-rod' }, 'price cell writes price, link and the day it was seen');
  await idle();
  await footerMatchesPlan('after a price edit');
  assert.equal(await js(`document.querySelector('.table-wrap').scrollTop`), scrolled, 'the grid keeps its scroll position across an edit');

  assert.equal(await textOf('[data-key="t5r3:v:amazon"]'), '$20.00', 'prices show the currency symbol');

  await openPrice('u6b2:v:amazon');
  await fill({ price: '12', pack: '2' });
  assert.equal(await textOf('[data-pack-note]'), '2 needed means buying 1 set.', 'the price form says how many sets the row needs');
  await submit();
  await until(() => part('u6b2').prices.amazon?.pack === 2, 'a set price is saved');
  assert.deepEqual(part('u6b2').prices.amazon, { price: 12, seen: today, pack: 2 }, 'the set size is stored with the price');
  assert.deepEqual(planJson().best.u6b2, { shop: 'amazon', unit: 6.54, amount: 13.08 }, 'a pair for $12 beats two singles');
  await idle();
  assert.equal(await textOf('[data-key="u6b2:v:amazon"]'), '$12.00/2', 'the cell shows the set size');
  await footerMatchesPlan('after a set price');

  await openPrice('l8m4:v:overseas-parts');
  assert.deepEqual(await js(`[...document.querySelectorAll('.mantine-Popover-dropdown label')].map((l) => l.textContent)`), ['Unit price', 'Sold as a set of', 'Duties for all 2', 'Taxes for all 2', 'Link', 'Arrives in', 'Pin: buy it here even when another shop is cheaper'], 'international price form asks for duties and taxes for the row');
  await fill({ price: '20', duties: '2.2', taxes: '2' });
  await submit();
  await until(() => part('l8m4').prices['overseas-parts']?.price === 20, 'international price saved');
  assert.deepEqual(part('l8m4').prices['overseas-parts'], { price: 20, seen: today, duties: 1.1, taxes: 1 }, 'duties and taxes are stored per unit');
  assert.deepEqual(planJson().best.l8m4, { shop: 'overseas-parts', unit: 22.1, amount: 44.2 }, 'landed cost counts duties and taxes');
  await idle();
  await footerMatchesPlan('after an international price');

  assert.equal(await js(`!!document.querySelector('[data-restart]')`), false, 'no restart notice while the server runs the current code');
  assert.match(await textOf('[data-subtitle]'), /^Added Nov 28, 2026 · Modified today at \d{1,2}:\d{2} [AP]M$/, 'the project page shows when it was added, and that it changed today');
  assert.equal(await js(`!!document.querySelector('tfoot tr.totals [data-foot=overseas-parts]')`), true, "each shop's total sits in the totals row");
  assert.equal(await js(`(() => { const w = document.querySelector('.table-wrap').getBoundingClientRect(), f = document.querySelector('tr.totals > .col-name').getBoundingClientRect(); return f.bottom <= w.bottom + 1 && f.bottom > w.bottom - 40; })()`), true, 'the totals row stays at the bottom of the grid');
  {
    const t = planJson().shops['overseas-parts'];
    const pieces = Object.fromEntries(['subtotal', 'tax', 'fees', 'shipping'].filter((k) => t[k]).map((k) => [k, num(t[k])]));
    assert.deepEqual(await breakdown('[data-foot=overseas-parts]'), pieces, "pointing at a total lists its parts, tax, duties and shipping");
  }
  await shopAction('amazon', 'Estimate shipping');
  await fill({ amount: '6.5' });
  await submit();
  await until(() => project().shipping?.amazon === 6.5, "shipping estimated from a shop's menu is saved on the project");
  await idle();
  assert.equal((await breakdown('[data-foot=amazon]')).shipping, '$6.50', 'the breakdown shows the shipping');
  assert.equal(planJson().shops.amazon.shipping, 6.5, 'the plan adds the project shipping to that shop');
  await idle();
  await footerMatchesPlan('after shipping');
  await shopAction('amazon', 'Estimate shipping');
  await until(() => js(`document.querySelector('[data-shipping-form] input[name=amount]')?.value === '6.5'`), 'the shipping form shows the saved amount');
  await click('[data-shipping-form] [data-remove-shipping]');
  await until(() => project().shipping?.amazon === undefined, 'Remove clears the shipping');
  await shopAction('amazon', 'Estimate shipping');
  await fill({ amount: '6.5' });
  await submit();
  await until(() => project().shipping?.amazon === 6.5, 'and it can be set again');
  await idle();

  const layout = () => project().sections.map((sec) => `${sec.name}: ${sec.parts.map((x) => x.id).join(' ')}`);
  const before = layout();
  assert.deepEqual(
    await js(`[...document.querySelectorAll('tr.section [aria-label^="Move "]')].map((b) => b.getAttribute('aria-label'))`),
    ['Move Brakes down', 'Move Suspension & Steering up', 'Move Suspension & Steering down', 'Move Engine up'],
    'a section shows only the arrows it can use',
  );
  await click('[aria-label="Move Brakes down"]');
  await until(() => project().sections[1].name === 'Brakes', 'a section moves down');
  assert.deepEqual(layout(), [before[1], before[0], before[2]], 'moving a section keeps its parts');
  await idle();
  await click('[aria-label="Move Brakes up"]');
  await until(() => project().sections[0].name === 'Brakes', 'a section moves back up');
  await idle();
  const drag = async (fromSel, toSel) => {
    await js(`document.querySelector('.table-wrap').scrollTop = 0; document.querySelector(${JSON.stringify(fromSel)}).scrollIntoView({ block: 'center' })`);
    await sleep(100);
    const at = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const [x, y] = await at(fromSel);
    const [, ty] = await at(toSel);
    const mouse = (type, mx, my) => send('Input.dispatchMouseEvent', { type, x: mx, y: my, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', x, y);
    for (let i = 1; i <= 12; i++) {
      await mouse('mouseMoved', x, y + ((ty - y) * i) / 12);
      await sleep(30);
    }
    await sleep(200);
    await mouse('mouseReleased', x, ty);
  };
  {
    // A shop column's header drags sideways; it lands on the near side of the header it is dropped on.
    const dragAcross = async (fromSel, toSel, side) => {
      const at = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width]; })()`);
      const [x, y] = await at(fromSel);
      const [tx, , w] = await at(toSel);
      const to = tx + side * w * 0.3;
      const mouse = (type, mx) => send('Input.dispatchMouseEvent', { type, x: mx, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
      await mouse('mousePressed', x - 30);
      for (let i = 1; i <= 10; i++) {
        await mouse('mouseMoved', x - 30 + ((to - x + 30) * i) / 10);
        await sleep(20);
      }
      await mouse('mouseReleased', to);
    };
    const shopsBefore = project().shops;
    assert.equal(shopsBefore.join(), 'amazon,valley-toyota,overseas-parts');
    await dragAcross('th[data-shop=amazon]', 'th[data-shop=overseas-parts]', 1);
    await until(() => project().shops.join() === 'valley-toyota,overseas-parts,amazon', "dragging a shop's header past another moves the column");
    await idle();
    assert.equal(await js(`[...document.querySelectorAll('th[data-shop]')].map((th) => th.dataset.shop).join()`), 'valley-toyota,overseas-parts,amazon', 'the grid shows the new order');
    await dragAcross('th[data-shop=amazon]', 'th[data-shop=valley-toyota]', -1);
    await until(() => project().shops.join() === shopsBefore.join(), 'and back to the front');
    await idle();
  }
  await drag('tr[data-part=k3f9] .grip', 'tr[data-part=s4n8]');
  await until(() => project().sections[0].parts.findIndex((x) => x.id === 'k3f9') === 2, 'dragging a part reorders it within its section');
  await idle();
  await drag('tr[data-part=v3e5] .grip', 'tr[data-part=c1p7]');
  await until(() => project().sections[1].parts.some((x) => x.id === 'v3e5'), 'dragging a part moves it to another section');
  assert.equal(project().sections[2].parts.some((x) => x.id === 'v3e5'), false, 'the moved part leaves its old section');
  await idle();
  await footerMatchesPlan('after moving parts');

  writeFileSync(join(copy, P, 'project.json'), JSON.stringify({ ...project(), name: 'Front end refresh (edited by an agent)' }, null, 2) + '\n');
  await type('[data-key="k3f9:qty"]', '4');
  await press('Enter');
  await until(() => part('k3f9').qty === 4, 'qty saved');
  await idle();
  assert.equal(await js(`document.activeElement.dataset.key`), `${(({ parts }) => parts[parts.findIndex((x) => x.id === 'k3f9') + 1].id)(project().sections[0])}:qty`, 'Enter saves and moves down the column');
  assert.equal(project().name, 'Front end refresh (edited by an agent)', 'an edit made on disk meanwhile is kept, not clobbered');
  writeFileSync(join(copy, P, 'project.json'), JSON.stringify({ ...project(), name: 'Front end refresh (seen on focus)' }, null, 2) + '\n');
  await js(`window.dispatchEvent(new Event('focus'))`);
  await until(async () => (await textOf('h1')) === 'Front end refresh (seen on focus)', 'returning to the window shows edits made on disk');
  await idle();

  // A price not seen in months is marked, and saving it again marks it seen today.
  const old = new Date(Date.now() - 200 * 86400000).toLocaleDateString('en-CA');
  const aged = project();
  aged.sections.flatMap((s) => s.parts).find((x) => x.id === 't5r3').prices.amazon.seen = old;
  writeFileSync(join(copy, P, 'project.json'), JSON.stringify(aged, null, 2) + '\n');
  await js(`window.dispatchEvent(new Event('focus'))`);
  await until(() => js(`!!document.querySelector('[data-key="t5r3:v:amazon"] [data-stale]')`), 'a price seen months ago is marked');
  assert.equal(await js(`document.querySelectorAll('[data-stale]').length`), 1, 'only the old price is marked');
  await openPrice('t5r3:v:amazon');
  assert.equal(await textOf('[data-seen-alert]'), 'Seen 6 months ago. Still $20.00?Yes, still current', 'the price form asks whether an old price is still current');
  await click('[data-confirm-seen]');
  await until(() => part('t5r3').prices.amazon.seen === today, 'confirming marks the price seen today');
  assert.equal(part('t5r3').prices.amazon.price, 20, 'and keeps the price');
  await until(() => js(`!document.querySelector('[data-stale]')`), 'and the mark goes away');
  await idle();
  await openPrice('t5r3:v:amazon');
  assert.equal(await textOf('[data-seen]'), 'Seen today', 'a fresh price says when it was seen');
  await press('Escape');
  await idle();

  // Many old prices at once: confirm one shop's from its menu, then the rest from the legend.
  {
    const stale = project();
    const inOrders = new Set(orderList().flatMap((o) => o.items.map((i) => i.part)));
    const open = stale.sections.flatMap((s) => s.parts).filter((x) => !inOrders.has(x.id));
    const other = open.find((x) => x.prices?.['valley-toyota']);
    open.find((x) => x.id === 't5r3').prices.amazon.seen = old;
    other.prices['valley-toyota'].seen = old;
    writeFileSync(join(copy, P, 'project.json'), JSON.stringify(stale, null, 2) + '\n');
    await js(`window.dispatchEvent(new Event('focus'))`);
    await until(async () => (await textOf('[data-old-prices]')) === '2 old prices', 'the legend counts the old prices');
    await shopAction('amazon', 'Prices still current');
    await until(() => part('t5r3').prices.amazon.seen === today, "a shop's prices can be confirmed from its menu");
    assert.equal(part(other.id).prices['valley-toyota'].seen, old, "and other shops' prices are left alone");
    await until(async () => (await textOf('[data-old-prices]')) === '1 old price', 'the count goes down');
    await menuItem('[data-old-prices]', 'All prices are still current');
    await until(() => part(other.id).prices['valley-toyota'].seen === today, 'every old price can be confirmed at once');
    await until(() => js(`!document.querySelector('[data-old-prices]')`), 'and the legend drops the count');
    await idle();
  }

  await type('[data-key="u6b2:qty"]', '0');
  await press('Enter');
  await until(() => part('u6b2').qty === 0, 'qty 0 saved');
  await idle();
  assert.equal(planJson().best.u6b2, undefined, 'a qty 0 row leaves the plan');
  assert.equal(await js(`document.querySelector('tr[data-part=u6b2]').classList.contains('zero')`), true, 'a qty 0 row is dimmed');
  await footerMatchesPlan('after qty 0');

  assert.equal(await js(`document.querySelector('th.col-date').textContent`), 'Expected By');
  assert.equal(await js(`document.querySelector('[data-key="p7a2:expected"]').children.length`), 0, 'a part not ordered has no Expected By date');
  {
    // An ordered part's date lives on its line in the order.
    const itemOf = (id) => orderList().flatMap((o) => o.items).find((i) => i.part === id);
    assert.equal(await textOf('[data-key="o2f4:expected"]'), 'Dec 15, 2099', "an ordered part shows its line's date");
    await click('[data-key="o2f4:expected"]');
    await until(() => js(`!!document.querySelector('.mantine-DatePickerInput-day')`), 'the expected by cell opens a calendar');
    assert.equal(await js(`document.querySelector('.mantine-DatePickerInput-weekday').textContent`), 'Su', 'calendars start on Sunday');
    await js(`[...document.querySelectorAll('.mantine-DatePickerInput-day:not([data-outside])')].find((d) => d.textContent === '24').click()`);
    await until(() => /^\d{4}-\d{2}-24$/.test(itemOf('o2f4').expected ?? ''), 'a picked date is saved on the order line as YYYY-MM-DD');
    assert.equal(part('o2f4').expected, undefined, 'and not on the part');
    await idle();
    assert.match(await textOf('[data-key="o2f4:expected"]'), /^[A-Z][a-z]{2} 24, \d{4}$/, 'the date shows like Dec 24, 2026');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await idle();
    await js(`document.activeElement.blur()`);
    const clear = '[aria-label="Clear expected by date of Oil filter"]';
    const shown = () => js(`getComputedStyle(document.querySelector('${clear}').closest('.mantine-DatePickerInput-section')).opacity`);
    const point = async (sel) => {
      const p = await js(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p });
      await sleep(100);
    };
    await js(`document.querySelector('${clear}').scrollIntoView({ block: 'center' })`);
    await point('[data-key="o2f4:qty"]');
    assert.equal(await shown(), '0', "a date's clear button stays hidden while pointing elsewhere in the row");
    const at = await js(`(() => { const b = document.querySelector('${clear}'); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
    await sleep(100);
    assert.equal(await shown(), '1', 'and shows on its own cell');
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    await until(() => itemOf('o2f4').expected === undefined, 'the date can be cleared');
    await idle();
    assert.equal(await textOf('[data-key="o2f4:expected"]'), '', 'the cell is empty');
  }

  await type('tbody[data-section="2"] tr.add-row input', 'Thermostat');
  await type('tbody[data-section="2"] tr.add-row [aria-label^="New part number"]', '90916-03100');
  await press('Enter');
  await until(() => project().sections[2].parts.some((p) => p.name === 'Thermostat'), 'part added');
  assert.deepEqual(
    (({ name, partNumber, qty, prices }) => ({ name, partNumber, qty, prices }))(project().sections[2].parts.at(-1)),
    { name: 'Thermostat', partNumber: '90916-03100', qty: 1, prices: {} },
    'new part saved at the end of its section',
  );
  {
    const id = project().sections[2].parts.at(-1).id;
    await idle();
    await type(`[data-key="${id}:col:name-code"]`, '90916');
    await press('Enter');
    await until(() => project().sections[2].parts.at(-1).fields?.['name-code'] === '90916', 'a custom text column saves into fields');
  }
  {
    const count = project().sections[2].parts.length;
    await type('tbody[data-section="2"] tr.add-row input', 'Coolant');
    await click('tbody[data-section="2"] tr.add-row [data-add-price=amazon]');
    await until(() => project().sections[2].parts.length === count + 1, 'clicking an empty price cell adds the typed part');
    const id = project().sections[2].parts.at(-1).id;
    assert.equal(project().sections[2].parts.at(-1).name, 'Coolant');
    await until(() => js(`[...document.querySelectorAll('.mantine-Popover-dropdown')].some((d) => d.textContent.includes('Coolant'))`), "the new part's price editor opens at once");
    await fill({ price: '9' });
    await submit();
    await until(() => part(id).prices.amazon?.price === 9, 'the price is saved on the new part');
    await idle();
    await footerMatchesPlan('after adding a part from its price cell');
  }
  {
    // A project can call its rows something other than parts.
    await click('[data-action=columns]');
    await until(() => js(`!!document.querySelector('[data-columns-form] [data-term]')`), 'the fields form asks what a row is');
    await fill({ term: 'Battery', sectionTerm: 'Shelf' });
    await click('[data-columns-form] [data-submit]');
    await until(() => project().term === 'Battery' && project().sectionTerm === 'Shelf', 'both terms are saved');
    await idle();
    assert.equal(await textOf('[data-action=add-section]'), 'Shelf', 'the add button uses the section term');
    assert.equal(await js(`document.querySelector('[data-collapse-all]').getAttribute('aria-label')`), 'Collapse all shelves', 'and makes its plural');
    assert.equal(await js(`document.querySelector('[data-search]').placeholder`), 'Search batteries', 'the search uses the plural');
    assert.match(await textOf('tbody[data-section="0"] tr.section'), /\d+ batteries/, 'section counts use it');
    assert.equal(await js(`document.querySelector('tbody[data-section="0"] tr.add-row input').placeholder`), '+ Battery', 'and the add row');
    await click('[data-action=columns]');
    await until(() => js(`!!document.querySelector('[data-columns-form] [data-term]')`), 'the fields form again');
    await fill({ term: 'Part', sectionTerm: '' });
    await click('[data-columns-form] [data-submit]');
    await until(() => project().term === undefined && project().sectionTerm === undefined, 'the defaults are not stored');
    await idle();
  }
  {
    const heads = () => js(`[...document.querySelectorAll('tr.heads th')].map((th) => th.textContent.replace(/\\s*…$/, '').trim())`);
    await click('[data-action=columns]');
    await until(() => js(`!!document.querySelector('[data-columns-form]')`), 'the columns editor opens');
    await click('[data-add-column]');
    await until(() => js(`document.querySelectorAll('[data-column-row]').length === 2`), 'a new column row');
    await type('[data-column-row="1"] [aria-label="Field name"]', 'Installed');
    // Mantine's select opens and picks on real mouse events, not element.click().
    const mouse = async (find) => {
      const at = await js(`(() => { const el = ${find}; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
    };
    await mouse(`document.querySelector('[data-column-row="1"] [aria-label="Field type"]')`);
    await until(() => js(`[...document.querySelectorAll('[role=option]')].some((o) => o.textContent === 'Yes/No' && o.getBoundingClientRect().height > 0)`), 'the type list opens');
    await idle();
    await mouse(`[...document.querySelectorAll('[role=option]')].find((o) => o.textContent === 'Yes/No' && o.getBoundingClientRect().height > 0)`);
    await until(() => js(`document.querySelector('[data-column-row="1"] [aria-label="Field type"]').value === 'Yes/No'`), 'the type is picked');
    assert.deepEqual(
      await js(`[...document.querySelector('[data-column-row="1"] [aria-label="Show after"]').options].map((o) => o.textContent)`),
      ['Name', 'Part Name Code', 'Part Number', 'Qty', 'Shop prices', 'Spent', 'Remaining', 'Expected By'],
      'a new field can follow any other',
    );
    await js(`(() => { const el = document.querySelector('[data-column-row="1"] [aria-label="Show after"]'); el.value = 'qty'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const preview = () => js(`[...document.querySelectorAll('[data-column-preview] li')].map((li) => li.textContent).join(' · ')`);
    await until(async () => (await preview()).includes('Qty · Installed · Shop prices'), 'the preview places the field');
    assert.equal(await preview(), 'Name · Part Name Code · Part Number · Qty · Installed · Shop prices · Spent · Remaining · Expected By', 'the preview lists the grid in order');
    await click('[data-columns-form] [data-submit]');
    await until(() => project().columns?.length === 2, 'a new column is saved');
    assert.deepEqual(project().columns[1], { id: 'installed', name: 'Installed', type: 'check', at: 4 });
    await idle();
    assert.deepEqual((await heads()).slice(0, 5), ['Name', 'Part Name Code', 'Part Number', 'Qty', 'Installed'], 'the column sits at its position');
    await click('[data-key="k3f9:col:installed"]');
    await until(() => part('k3f9').fields?.installed === true, 'a Yes/No column saves a tick');
    await idle();
    await click('[data-action=columns]');
    await until(() => js(`document.querySelectorAll('[data-column-row]').length === 2`), 'the columns editor lists both');
    await click('[data-column-row="1"] [aria-label="Remove Installed"]');
    await until(() => js(`document.querySelector('[data-column-loss]')?.textContent === 'Removing Installed clears 1 value.'`), 'the editor says what removing a column clears');
    await click('[data-columns-form] [data-submit]');
    await until(() => project().columns.length === 1 && part('k3f9').fields?.installed === undefined, 'removing a column clears its values');
    await idle();
  }
  {
    // An empty note button shows only while the pointer is on the part's name cell.
    const pointAt = async (sel) => {
      const at = await js(`(() => { const el = document.querySelector('${sel}'); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
      await sleep(100);
    };
    const shown = () => js(`getComputedStyle(document.querySelector('[data-notes=k3f9]')).opacity`);
    await pointAt('[data-key="k3f9:qty"]');
    assert.equal(await shown(), '0', 'the note button stays hidden while pointing elsewhere in the row');
    await pointAt('tr[data-part=k3f9] td.col-name');
    assert.equal(await shown(), '1', 'and shows on the name cell');
  }
  {
    await click('[data-notes=k3f9]');
    await until(() => js(`!!document.querySelector('form[aria-label="Notes on Disc, front"] textarea')`), 'the notes editor opens');
    await type('form[aria-label="Notes on Disc, front"] textarea', 'Check the runout first.');
    await click('form[aria-label="Notes on Disc, front"] [data-submit]');
    await until(() => part('k3f9').notes === 'Check the runout first.', 'notes typed in the grid are saved');
    await until(() => js(`document.querySelector('[data-notes=k3f9]').classList.contains('has-notes')`), 'a part with notes shows its note button');
    await mouseClick('[data-notes=k3f9]');
    await until(() => js(`document.querySelector('form[aria-label="Notes on Disc, front"] textarea')?.value === 'Check the runout first.'`), 'the editor shows the saved notes');
    await until(() => js(`(() => { const el = document.querySelector('form[aria-label="Notes on Disc, front"] textarea'); return document.activeElement === el && el.selectionStart === 0 && el.selectionEnd === el.value.length; })()`), 'and selects them, ready to type over');
    await mouseClick('form[aria-label="Notes on Disc, front"] [data-remove-notes]');
    await until(() => part('k3f9').notes === undefined, 'Remove clears the notes');
    await idle();
    assert.equal(await js(`getComputedStyle(document.querySelector('[data-notes=k3f9]')).opacity`), '0', 'the note button hides once its notes are gone');
  }
  await idle();
  assert.equal(await js(`document.querySelector('tbody[data-section="2"] tr.add-row input').value`), '', 'the add row clears after adding');

  await type('tbody[data-section="2"] tr.add-row input', 'Radiator cap');
  await js(`document.activeElement.blur()`);
  await until(() => project().sections[2].parts.some((p) => p.name === 'Radiator cap'), 'part added when focus leaves the add row');
  await idle();
  await js(`document.activeElement.blur()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 });
  await until(() => !project().sections[2].parts.some((p) => p.name === 'Radiator cap'), 'Cmd+Z undoes the last change');
  await until(async () => !(await js(`[...document.querySelectorAll('tr.part')].some((tr) => tr.querySelector('input').value === 'Radiator cap')`)), 'the grid shows the undo');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 | 8 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 | 8 });
  await until(() => project().sections[2].parts.some((p) => p.name === 'Radiator cap'), 'Cmd+Shift+Z redoes it');
  await js(`document.querySelectorAll('.mantine-Notification-root button').forEach((b) => b.click())`);
  await idle();

  await click('[data-action=add-shop]');
  await fill({ pick: '', name: 'Parts Barn' });
  assert.equal(await js(`document.querySelector(${JSON.stringify(OPEN)}).elements.tax.value`), 'home', 'a new shop charges the home rate unless told otherwise');
  await fill({ tax: 'own' });
  assert.equal(await js(`!!document.querySelector(${JSON.stringify(OPEN)}).elements.rate`), true, 'its own rate asks for the rate');
  await fill({ tax: 'home' });
  assert.equal(await js(`!!document.querySelector(${JSON.stringify(OPEN)}).elements.duty`), false, 'a shop in my country has no duty rate');
  await fill({ where: 'international', duty: '15%', url: 'https://example.com/parts-barn' });
  await submit();
  await until(() => project().shops.includes('parts-barn'), 'shop column added');
  assert.deepEqual(JSON.parse(readFileSync(join(copy, 'shops.json'), 'utf8'))['parts-barn'], { name: 'Parts Barn', url: 'https://example.com/parts-barn', tax: 'home', international: true, duty: 0.15 }, 'an international shop saves its tax and duty rates with its website');
  await idle();
  assert.equal(await js(`document.querySelectorAll('th.col-shop').length`), 4, 'grid shows the new shop column');
  assert.equal(await js(`document.querySelector('th[data-shop=parts-barn] > span').title`), 'international · duty 15% · home tax 9%', 'the column says it is international, with its rates');
  {
    // A price with no duties or taxes is estimated from the shop's rates: 15% duty and 9% tax.
    await openPrice('s4n8:v:parts-barn');
    await fill({ price: '100' });
    assert.deepEqual(
      await js(`[...document.querySelectorAll('.mantine-Popover-dropdown form input[name=duties], .mantine-Popover-dropdown form input[name=taxes]')].map((i) => i.placeholder)`),
      ['est. $15.00', 'est. $9.00'],
      'an international price shows its estimated duties and taxes',
    );
    assert.equal(await js(`!!document.querySelector('[data-estimate-note]')`), true, 'and asks for the cart amounts to check them');
    await submit();
    await until(() => part('s4n8').prices['parts-barn']?.price === 100, 'the price saves');
    assert.equal(part('s4n8').prices['parts-barn'].duties, undefined, 'estimates are not saved as if from the cart');
    await until(() => js(`document.querySelector('[data-key="s4n8:v:parts-barn"] [data-charges]')?.textContent === '+$24.00 est.'`), 'the cell marks the duties and taxes as estimated');
    await openPrice('s4n8:v:parts-barn');
    await fill({ duties: '12', taxes: '9' });
    await until(() => js(`document.querySelector('[data-rate-check=duties]')?.textContent.startsWith("Your cart's duty is 12% of the price; Parts Barn's duty rate is 15%.")`), 'a cart amount off the rate says so');
    assert.equal(await js(`!!document.querySelector('[data-rate-check=taxes]')`), false, 'a cart amount on the rate says nothing');
    await click('[data-use-rate=duties]');
    await until(() => shopsFile()['parts-barn'].duty === 0.12, "the cart's rate can become the shop's");
    await submit();
    await until(() => part('s4n8').prices['parts-barn']?.duties === 12, 'cart amounts save');
    await idle();
    await openPrice('s4n8:v:parts-barn');
    await click('[data-remove-price]');
    await until(() => !part('s4n8').prices['parts-barn'], 'Remove takes the price away');
    await idle();
  }
  assert.equal(await js(`[...document.querySelectorAll('tr.heads th')].every((th) => th.getBoundingClientRect().height < 64)`), true, 'column headers keep their names on one line');

  {
    // A price can say how many days it takes to arrive; the Remaining cell tells when pointed at.
    const best = planJson().best.k3f9.shop;
    await openPrice(`k3f9:v:${best}`);
    await type('.mantine-Popover-dropdown [data-days]', '7');
    await click('.mantine-Popover-dropdown [data-submit]');
    await until(() => part('k3f9').prices[best].days === 7, 'Arrives in saves as whole days');
    await idle();
    assert.match(await js(`document.querySelector('tr[data-part=k3f9] [data-arrives]').title`), /: arrives in 7 days$/, 'Remaining says how soon it arrives');
    // A part still to buy can be pinned to a pricier shop, and the plan buys it there.
    const other = project().shops.find((v) => v !== best && part('k3f9').prices[v]);
    await openPrice(`k3f9:v:${other}`);
    await click('.mantine-Popover-dropdown input[data-pin]');
    await click('.mantine-Popover-dropdown [data-submit]');
    await until(() => part('k3f9').pin === other, 'Pin saves the shop on the part');
    await until(() => planJson().best.k3f9.shop === other, 'and the plan buys it there');
    await idle();
    assert.ok(await js(`!!document.querySelector('[data-key="k3f9:v:${other}"] [data-pinned]')`), 'the pinned price shows a pin');
    assert.ok(await js(`document.querySelector('tr[data-part=k3f9] [data-best-pinned]')?.title.startsWith('Pinned to ')`), 'Remaining says it is pinned, and what the cheapest would be');
    await footerMatchesPlan('a pin moves the part into its shop total');
    await openPrice(`k3f9:v:${other}`);
    assert.equal(await js(`document.querySelector('.mantine-Popover-dropdown input[data-pin]').checked`), true, 'the price box shows the pin');
    await click('.mantine-Popover-dropdown input[data-pin]');
    await click('.mantine-Popover-dropdown [data-submit]');
    await until(() => part('k3f9').pin === undefined && planJson().best.k3f9.shop === best, 'unpinning goes back to the cheapest shop');
    await idle();
    // A row can be ordered from any shop's price, even one that isn't its cheapest.
    await openPrice(`k3f9:v:${other}`);
    await click('.mantine-Popover-dropdown [data-record-order]');
    await until(() => js(`!!document.querySelector('[data-order-form] input[value=k3f9]')`), 'Record order in a price opens an order at that shop');
    const ticked = await js(`[...document.querySelectorAll('[data-order-form] input[name=part]')].filter((c) => c.checked).map((c) => c.value).sort()`);
    assert.deepEqual(ticked, ['k3f9'], 'with only that row ticked');
    await js(`[...document.querySelectorAll('[data-order-form] button')].find((b) => b.textContent === 'Cancel').click()`);
    await until(() => js(`!document.querySelector('[data-order-form]')`), 'the order closes');
    await click('[data-row-menu=k3f9]');
    await until(() => js(`!!document.querySelector('[data-row-order=k3f9]')`), "the row's menu offers to record an order");
    assert.equal(await textOf('[data-row-order=k3f9]'), `Record order at ${planJson().shops[best] ? JSON.parse(readFileSync(join(copy, 'shops.json'), 'utf8'))[best].name : best}`, 'at its cheapest shop');
    await click('[data-row-order=k3f9]');
    await until(() => js(`document.querySelector('[data-order-form] input[value=k3f9]')?.checked === true`), 'which opens with the row ticked');
    assert.equal(await js(`document.querySelectorAll('[data-order-form] input[name=part]:checked').length`), 1, 'and no other row');
    await js(`[...document.querySelectorAll('[data-order-form] button')].find((b) => b.textContent === 'Cancel').click()`);
    await until(() => js(`!document.querySelector('[data-order-form]')`), 'the order closes');
  }

  const amazon = planJson().shops.amazon;
  const parts = Object.fromEntries(project().sections.flatMap((s) => s.parts).map((p) => [p.id, p]));
  const lineOf = (id) => ({ project: P, part: id, qty: parts[id].qty, price: parts[id].prices.amazon.price });
  // A new order expects each part the days its price says after the order date.
  const plusDays = (n) => {
    const d = new Date(`${new Date().toLocaleDateString('en-CA')}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const arriving = (id) => (parts[id].prices.amazon.days != null ? { expected: plusDays(parts[id].prices.amazon.days) } : {});
  const cents = (n) => Math.round(n * 100) / 100;
  const firstIds = amazon.parts.filter((id) => id !== 'f9d1');
  await shopAction('amazon', 'Record an order');
  await until(() => js(`!!document.querySelector('[data-order-form] input[value=f9d1]')`), 'the order form lists the parts to tick');
  assert.deepEqual(
    await js(`[...document.querySelectorAll('[data-order-form] input[name=part]')].filter((c) => c.checked).map((c) => c.value).sort()`),
    [...amazon.parts].sort(),
    'the parts whose best is that shop start ticked',
  );
  {
    const listed = await js(`[...document.querySelectorAll('[data-order-section]')].map((s) => [s.dataset.orderSection, [...s.querySelectorAll('input[name=part]')].map((c) => c.value)])`);
    const fromGrid = await js(`[...document.querySelectorAll('tbody[data-section]')].map((b) => [b.querySelector('.section-name')?.value ?? b.querySelector('.section-name')?.textContent, [...b.querySelectorAll('tr.part')].map((r) => r.dataset.part)])`);
    const expected = fromGrid.map(([name, ids]) => [name, ids.filter((id) => listed.flatMap(([, x]) => x).includes(id))]).filter(([, ids]) => ids.length);
    assert.deepEqual(listed, expected, 'the order form groups parts by section, in the grid order');
    // Each section's own box ticks or clears all its rows.
    const [name, ids] = listed.find(([, x]) => x.length > 1) ?? listed[0];
    const ticked = () => js(`[...document.querySelectorAll('[data-order-section="${name}"] input[name=part]')].filter((c) => c.checked).length`);
    const before = await js(`[...document.querySelectorAll('[data-order-form] input[name=part]')].filter((c) => c.checked).map((c) => c.value).sort()`);
    const all = `[data-order-all="${name}"]`;
    if ((await ticked()) < ids.length) {
      await click(all);
      await until(async () => (await ticked()) === ids.length, "a section's box ticks all its rows when some were not");
    }
    await click(all);
    await until(async () => (await ticked()) === 0, 'and clears them when all were ticked');
    // Put the ticks back as they were.
    for (const id of ids) if ((await js(`document.querySelector('[data-order-form] input[value="${id}"]').checked`)) !== before.includes(id)) await click(`[data-order-form] input[value="${id}"]`);
    assert.deepEqual(await js(`[...document.querySelectorAll('[data-order-form] input[name=part]')].filter((c) => c.checked).map((c) => c.value).sort()`), before, 'the ticks are back as they were');
  }
  assert.deepEqual(await js(`[...document.querySelectorAll('[data-order-form] label')].map((l) => l.textContent).filter((t) => /^(Shipping|Tax|Fees|Duties)/.test(t))`), ['Shipping', 'Tax', 'Fees'], 'a domestic order has fees, not duties');
  await click('[data-order-form] input[value=f9d1]');
  await fill({ order: 'A-1', tracking: '1z999aa10123456784 1234567890' });
  await until(() => js(`document.querySelectorAll('[data-order-form] [data-tracking] a').length === 2`), 'tracking numbers become links as they are typed');
  await submit();
  await until(() => orderList().length === 2, 'order recorded');
  assert.ok(Math.abs(Date.parse(orderList()[1].created) - Date.now()) < 60000, 'a new order notes when it was entered');
  {
    const items = firstIds.map((id) => ({ ...lineOf(id), ...arriving(id) }));
    const subtotal = cents(items.reduce((s, l) => s + l.qty * l.price, 0));
    const tax = cents(subtotal * 0.09);
    assert.deepEqual(
      { ...orderList()[1], id: 'x', created: undefined },
      { id: 'x', created: undefined, shop: 'amazon', date: new Date().toLocaleDateString('en-CA'), order: 'A-1', tracking: '1z999aa10123456784 1234567890', items, shipping: 6.5, tax, fees: 0, total: cents(subtotal + 6.5 + tax) },
      'an order holds only the ticked parts, with tax worked out for them',
    );
  }
  await idle();
  assert.equal(planJson().best.f9d1?.shop, 'amazon', 'an unticked part stays on the buy list');
  await shopAction('amazon', 'Record an order');
  await until(() => js(`!!document.querySelector('[data-order-form]')`), 'a second order form opens');
  await fill({ order: 'A-2' });
  await pickDate('[data-order-form] [data-date=expected]', '2026-12-20');
  assert.equal(await js(`!!document.querySelector('[data-order-form] [data-due-split]')`), false, 'a single part has no Different days');
  assert.equal(await textOf('[data-order-form] [data-item-expected-fixed=f9d1]'), 'Dec 20, 2026', "the order's Expected date shows on each ticked row, under Expected");
  assert.equal(await textOf('[data-order-form] [data-item-received-fixed=f9d1]'), '–', 'and a dash under Received until it comes');
  await submit();
  await until(() => orderList().length === 3, 'a second order at the same shop');
  assert.deepEqual(orderList()[2].items, [{ ...lineOf('f9d1'), expected: '2026-12-20' }], 'the second order takes the rest, with its Expected date on the line');
  assert.equal(orderList()[2].expected, undefined, 'and none on the order itself');
  await idle();
  await until(() => textOf('[data-key="f9d1:expected"]').then((t) => t === 'Dec 20, 2026'), "an ordered part's Expected By is its line's");
  await click('[data-key="f9d1:v:amazon"]');
  await until(() => js(`document.querySelector('[data-order-form] input[name=order]')?.value === 'A-2'`), 'the price a part was bought at opens its order');
  assert.equal(await js(`getComputedStyle(document.querySelector('[data-key="f9d1:v:amazon"]')).cursor`), 'pointer', 'and shows the hand');
  await js(`[...document.querySelectorAll('[data-order-form] button')].find((b) => b.textContent === 'Cancel').click()`);
  await until(() => js(`!document.querySelector('[data-order-form]')`), 'the order closes');
  await click('[data-open-order=f9d1]');
  await until(() => js(`document.querySelector('[data-order-form] input[name=order]')?.value === 'A-2'`), "a row's ordered tag opens its order");
  await pickDate('[data-order-form] [data-date=expected]', '2026-12-22');
  await submit();
  await until(() => orderList()[2].items[0].expected === '2026-12-22', 'a new Expected date saves on the line');
  await idle();
  await until(() => textOf('[data-key="f9d1:expected"]').then((t) => t === 'Dec 22, 2026'), 'and the row shows it');
  {
    // Parts that come on different days each get their own Expected date.
    const id = orderList()[1].id;
    const items = orderList()[1].items;
    await click(`[data-open-order="${items[0].part}"]`);
    await until(() => js(`!!document.querySelector('[data-order-form] [data-due-split]')`), 'an order of several parts offers Different days');
    assert.equal(await js(`document.querySelector('[data-order-form] [data-due-split]').checked`), false, 'off while they share a day');
    await click('[data-order-form] [data-due-split]');
    await until(() => js(`document.querySelectorAll('[data-order-form] [data-item-expected]').length === ${items.length}`), 'each part gets an Expected date');
    assert.match(await textOf('[data-order-form] [data-order-date-heads]'), /^Expected/, 'the dates beside the parts are headed Expected');
    await pickDate(`[data-item-expected="${items[0].part}"]`, '2027-01-08');
    await submit();
    await until(() => orderList().find((o) => o.id === id).items[0].expected === '2027-01-08', 'the part picked saves its own day');
    assert.deepEqual(orderList().find((o) => o.id === id).items.slice(1).map((i) => i.expected), items.slice(1).map((i) => i.expected), 'and the rest keep theirs');
    await idle();
    await until(() => textOf(`[data-key="${items[0].part}:expected"]`).then((t) => t === 'Jan 8, 2027'), 'the row shows its own day');
    await click(`[data-open-order="${items[0].part}"]`);
    await until(() => js(`document.querySelector('[data-order-form] [data-due-split]')?.checked === true`), 'an order whose parts differ opens with Different days on');
    await pickDate('[data-order-form] [data-date=received]', '2026-12-12');
    await sleep(200);
    assert.equal(await js(`document.querySelectorAll('[data-order-form] [data-item-expected]').length`), items.length, 'with the whole order received, each part still shows its Expected date');
    assert.equal(await textOf(`[data-order-form] [data-item-received-fixed="${items[0].part}"]`), 'Dec 12, 2026', "and the order's Received date beside it, to read only");
    assert.match(await textOf('[data-order-form] [data-order-date-heads]'), /^ExpectedReceived$/, 'under both headings');
    assert.ok(await js(`!!document.querySelector('[data-order-form] [data-item-expected="${items[0].part}"]').closest('.mantine-Group-root').parentElement.textContent.includes('$')`), 'a dated row keeps its price on a wide screen');
    await js(`[...document.querySelectorAll('[data-order-form] button')].find((b) => b.textContent === 'Cancel').click()`);
    await until(() => js(`!document.querySelector('[data-order-form]')`), 'the order closes');
  }
  {
    const amazonSpent = orderList().filter((o) => o.shop === 'amazon').reduce((t, o) => t + o.total, 0);
    assert.equal(await textOf('[data-foot-ordered=amazon]'), `$${amazonSpent.toFixed(2)}`, 'a column with everything ordered says so and shows what it cost');
    const font = (sel) => js(`(() => { const s = getComputedStyle(document.querySelector('${sel}')); return s.fontSize + ' ' + s.fontWeight; })()`);
    assert.equal(await font('[data-foot-ordered=amazon]'), await font('[data-foot=best]'), 'an all-ordered total uses the same font as the other totals');
    const tip = await breakdown('[data-foot-ordered=amazon]', true);
    assert.equal(tip.heading, 'Amazon', "a shop's total names the shop");
    const count = orderList().filter((o) => o.shop === 'amazon').length;
    assert.deepEqual(tip.split, { [`Ordered (${count} order${count === 1 ? '' : 's'})`]: `$${amazonSpent.toFixed(2)}`, 'Still to buy': '$0.00' }, 'and splits it into ordered and still to buy');
    assert.equal(tip.total, `$${amazonSpent.toFixed(2)}`, 'then ends with the total');
  }

  await click('[data-action=orders]');
  await until(() => js(`document.querySelectorAll('[data-orders] [data-order]').length === 3`), 'the orders list shows every order');
  {
    // The legend narrows the grid to one kind of row or several, and unpicking them all shows every row.
    await js(`document.querySelector('.mantine-Drawer-close')?.click()`);
    await until(() => js(`!document.querySelector('[data-orders]')`), 'the orders panel closes');
    const rows = () => js(`[...document.querySelectorAll('tr.part')].map((tr) => tr.dataset.part).sort()`);
    const all = await rows();
    await click('[data-legend=ordered]');
    const ordered = orderList().flatMap((o) => o.items.map((i) => i.part)).filter((id) => all.includes(id)).sort();
    await until(async () => JSON.stringify(await rows()) === JSON.stringify(ordered), 'Ordered shows only ordered rows');
    assert.equal(await js(`document.querySelector('[data-legend=ordered]').getAttribute('aria-pressed')`), 'true', 'and stays pressed');
    const best = [...Object.keys(planJson().best), ...planJson().unpriced].sort();
    await click('[data-legend=best]');
    await until(async () => JSON.stringify(await rows()) === JSON.stringify([...ordered, ...best].sort()), 'picking Needed too shows both kinds');
    await click('[data-legend=ordered]');
    await until(async () => JSON.stringify(await rows()) === JSON.stringify(best), 'unpicking Ordered leaves only rows still to buy');
    assert.equal(await js(`document.querySelector('[data-legend=ordered]').getAttribute('aria-pressed')`), 'false', 'and Ordered is no longer pressed');
    // The picked chips are remembered in this browser, for every project.
    await send('Page.reload');
    await until(() => js(`document.querySelector('[data-legend=best]')?.getAttribute('aria-pressed') === 'true'`), 'the picked chips survive a reload');
    await until(async () => JSON.stringify(await rows()) === JSON.stringify(best), 'and still narrow the grid');
    await click('[data-collapse-all]');
    await until(async () => (await rows()).length === 0, 'collapse all folds every section while chips are picked');
    assert.ok(await js(`document.querySelectorAll('tbody[data-section] tr.section').length > 0`), 'and keeps the sections with picked rows');
    await click('[data-collapse-all]');
    await until(async () => JSON.stringify(await rows()) === JSON.stringify(best), 'expand all shows the picked rows again');
    await js(`location.hash = '#/p/printer/hotend-rebuild'`);
    await until(() => js(`location.hash === '#/p/printer/hotend-rebuild' && document.querySelector('[data-legend=best]')?.getAttribute('aria-pressed') === 'true'`), 'another project uses the same chips');
    await js(`location.hash = '#/p/tacoma/front-end-refresh'`);
    await until(() => js(`location.hash === '#/p/tacoma/front-end-refresh' && !!document.querySelector('tr[data-part=k3f9]') && !!document.querySelector('[data-legend=best]')`), 'back to the first project');
    await idle();
    await click('[data-legend=best]');
    await until(async () => (await rows()).length === all.length, 'with none picked, every row shows');
    await click('[data-action=orders]');
    await until(() => js(`document.querySelectorAll('[data-orders] [data-order]').length === 3`), 'the orders panel opens again');
  }
  {
    // With orders at more than one shop, the list can show one shop's.
    const pick = async (label) => {
      await click('[data-orders-shop]');
      await until(() => js(`[...document.querySelectorAll('.mantine-Select-option')].some((o) => o.textContent.startsWith(${JSON.stringify(label)}))`), `the ${label} option`);
      await js(`[...document.querySelectorAll('.mantine-Select-option')].find((o) => o.textContent.startsWith(${JSON.stringify(label)})).click()`);
    };
    await pick('Amazon');
    await until(() => js(`[...document.querySelectorAll('[data-orders] [data-order]')].length === 2`), 'the shop filter shows only that shop');
    await pick('All shops');
    await until(() => js(`document.querySelectorAll('[data-orders] [data-order]').length === 3`), 'All shops shows them all again');
  }
  {
    // The orders search finds orders by their parts, the same way the grid's search does, section names included.
    const search = (text) => js(`(() => { const el = document.querySelector('[data-orders-search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(text)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const shownOrders = () => js(`[...document.querySelectorAll('[data-orders] [data-order]')].map((el) => el.dataset.order).sort().join()`);
    const sectionOf = new Map(project().sections.flatMap((s) => s.parts.map((p) => [p.id, s.name])));
    const section = sectionOf.get(orderList()[1].items[0].part);
    const want = orderList().filter((o) => o.items.some((i) => sectionOf.get(i.part) === section)).map((o) => o.id).sort().join();
    await search(section.split(' ')[0].toLowerCase());
    await until(async () => (await shownOrders()) === want, `the orders search finds orders with parts in ${section}`);
    await search('zzz');
    await until(() => js(`!!document.querySelector('[data-orders-none]') && !document.querySelector('[data-orders] [data-order]')`), 'and says when no order matches');
    await search('');
    await until(() => js(`document.querySelectorAll('[data-orders] [data-order]').length === 3`), 'clearing it shows every order');
  }
  {
    // A shop's menu opens the orders panel on just that shop's orders; the Orders button shows them all.
    await click('.mantine-Drawer-close');
    await until(() => js(`!document.querySelector('[data-orders]')`), 'the orders panel closes');
    await shopAction('amazon', 'Show orders');
    await until(() => js(`document.querySelectorAll('[data-orders] [data-order]').length === 2 && document.querySelector('[data-orders-shop]').value.startsWith('Amazon')`), "Show orders in a shop's menu shows only that shop's orders");
    await click('.mantine-Drawer-close');
    await until(() => js(`!document.querySelector('[data-orders]')`), 'the orders panel closes again');
    await click('[data-action=orders]');
    await until(() => js(`document.querySelectorAll('[data-orders] [data-order]').length === 3`), 'the Orders button shows every shop again');
  }
  const first = orderList()[1].id;
  {
    const ids = orderList()[1].items.map((i) => i.part);
    if (ids.length > 4) {
      assert.equal(await js(`document.querySelectorAll('[data-order="${first}"] [data-order-line]').length`), 3, 'a long order lists its first few parts');
      assert.equal(await textOf(`[data-order="${first}"] [data-order-more]`), `${ids.length - 3} more…`, 'and says how many more');
      await click(`[data-order="${first}"] [data-order-more]`);
      await until(() => js(`document.querySelectorAll('[data-order="${first}"] [data-order-line]').length === ${ids.length}`), 'which opens the rest');
    }
    const sections = project().sections.filter((s) => s.parts.some((p) => ids.includes(p.id))).map((s) => s.name);
    assert.deepEqual(await js(`[...document.querySelectorAll('[data-order="${first}"] [data-order-section]')].map((s) => s.dataset.orderSection)`), sections, "an order's parts sit under their sections, in the grid's order");
  }
  assert.equal(await textOf(`[data-order="${orderList()[2].id}"] [data-order-status]`), 'Expected Dec 22, 2026', 'the orders list shows when an order should arrive');
  assert.deepEqual(
    await js(`[...document.querySelectorAll('[data-order="${first}"] [data-tracking] a')].map((a) => [a.textContent, a.href])`),
    [
      ['UPS 1Z999AA10123456784', 'https://www.ups.com/track?tracknum=1Z999AA10123456784'],
      ['DHL 1234567890', 'https://www.dhl.com/us-en/home/tracking/tracking-express.html?submit=1&tracking-id=1234567890'],
    ],
    'tracking numbers link to their carriers',
  );
  await click(`[data-order="${first}"]`);
  await until(() => js(`document.querySelector('[data-order-form] input[name=order]')?.value === 'A-1'`), 'an order opens for editing');
  assert.equal(await js(`!!document.activeElement.closest('input, textarea, button:not([tabindex="-1"])')`), false, 'opening an order focuses no field');
  await mouseClick('[data-order-form] input[name=order]');
  await sleep(100);
  assert.deepEqual(await js(`(() => { const el = document.activeElement; return [el.name, el.selectionStart, el.selectionEnd]; })()`), ['order', 0, 3], "clicking a form's field selects its text");
  {
    const id = orderList()[1].items[0].part;
    await click(`[data-order-form] input[value=${id}]`);
    await until(() => js(`!!document.querySelector('[data-dropped]')`), 'unticking a placed part warns');
    assert.match(await textOf('[data-dropped]'), /goes back on your buy list when you save\. Lower the total if you were refunded\./);
    await click(`[data-order-form] input[value=${id}]`);
    await until(() => js(`!document.querySelector('[data-dropped]')`), 'ticking it again clears the warning');
  }
  await fill({ order: 'A-1b', total: '99.99' });
  await submit();
  await until(() => orderList()[1].order === 'A-1b', 'an edited order is saved');
  assert.equal(orderList()[1].total, 99.99, 'the edited total is kept');
  assert.equal(orderList()[1].id, first, 'editing keeps the same order');
  await idle();
  {
    // An order is received all at once, or part by part when its parts came separately.
    const second = orderList()[2].id;
    const todayIso = new Date().toLocaleDateString('en-CA');
    await click(`[data-order="${second}"]`);
    await until(() => js(`!!document.querySelector('[data-order-form] [data-date=received]')`), 'an order on its way has a Received date');
    await pickDate('[data-order-form] [data-date=received]', todayIso);
    await submit();
    await until(() => orderList()[2].items.every((i) => i.received === todayIso), "the order's received date saves on each of its parts");
    assert.equal(orderList()[2].received, undefined, 'and the order keeps no date of its own');
    await idle();
    assert.equal(await js(`[...document.querySelectorAll('[data-order="${second}"] [data-line-date]')].map((el) => el.dataset.lineDate).join()`), orderList()[2].items.map(() => 'received').join(), 'each part on the card shows the day it came');
    assert.equal(await js(`document.querySelector('[data-open-order=f9d1]')?.dataset.delivery`), 'received', "the row's tag says received");
    assert.equal(await textOf('[data-key="f9d1:expected"]'), '✓ Today', 'and Expected By says when, as Today for today');
    assert.equal(await js(`document.querySelector('[data-order="${second}"] [data-order-status]').dataset.orderStatus`), 'received', 'the card says received');
    assert.equal(await js(`[...document.querySelectorAll('[data-orders] [data-order]')].at(-1).dataset.order`), second, 'and a received order moves below those on their way');
    assert.equal(await js(`!!document.querySelector('[data-orders-received] [data-order="${second}"]')`), true, 'into the Received section');
    assert.equal(await js(`document.querySelector('[data-orders-archive]').getAttribute('aria-expanded')`), 'false', 'which starts folded');
    assert.equal(await js(`document.querySelector('[data-orders-received] [data-order="${second}"]').getBoundingClientRect().height`), 0, 'so its orders are hidden');
    await click('[data-orders-archive]');
    await until(() => js(`document.querySelector('[data-orders-archive]').getAttribute('aria-expanded') === 'true'`), 'and unfolds on a click');
    await until(() => js(`document.querySelector('[data-orders-received] [data-order="${second}"]').getBoundingClientRect().height > 0`), 'showing the received orders');
    await click('[data-orders-archive]');
    {
      const due = (o) => o.items.filter((i) => !i.received).map((i) => i.expected).filter(Boolean).sort()[0] ?? '￿';
      const open = await js(`[...document.querySelectorAll('[data-orders] [data-order]')].filter((el) => !el.closest('[data-orders-received]')).map((el) => el.dataset.order)`);
      const dues = open.map((id) => due(orderList().find((o) => o.id === id)));
      assert.deepEqual(dues, [...dues].sort(), 'orders on their way are listed by when their parts start to arrive');
    }

    const items = orderList()[1].items;
    await click(`[data-order="${first}"]`);
    await until(() => js(`!!document.querySelector('[data-order-form] [data-split]')`), 'the first order opens');
    await click('[data-order-form] [data-split]');
    await until(() => js(`document.querySelectorAll('[data-order-form] [data-item-received]').length === ${items.length}`), 'each part gets a received date when they came separately');
    assert.match(await textOf('[data-order-form] [data-order-date-heads]'), /Received$/, 'and Received');
    await pickDate(`[data-item-received="${items[0].part}"]`, todayIso);
    await submit();
    await until(() => orderList()[1].items[0].received === todayIso, "one part's received date is saved on its item");
    assert.deepEqual(orderList()[1].items.slice(1).map((i) => i.received), items.slice(1).map(() => undefined), 'the others are still on their way');
    assert.equal(orderList()[1].received, undefined, 'and the order has no date of its own');
    await idle();
    assert.equal(await textOf(`[data-order="${first}"] [data-order-status]`), `1 of ${items.length} received`, 'the card counts what came');
    assert.equal(await js(`document.querySelector('[data-open-order=${items[0].part}]')?.dataset.delivery`), 'received', 'the part that came says received');
    assert.equal(await js(`document.querySelector('[data-open-order=${items[1].part}]')?.dataset.delivery`), 'ordered', 'the rest say ordered');
  }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await idle();
  const finalPlan = await footerMatchesPlan('after recording orders');
  assert.equal(finalPlan.shops.amazon, undefined, 'ordered parts leave the plan');
  assert.equal(finalPlan.spent, cents(orderList().reduce((s, o) => s + o.total, 0)), 'orders count as spent');
  {
    // Deleting is at the bottom of the order itself.
    const last = orderList()[2];
    await click('[data-action=orders]');
    await until(() => js(`!!document.querySelector('[data-order="${last.id}"]')`), 'the orders list');
    assert.equal(await js(`!!document.querySelector('[data-orders] [aria-label="Delete order"]')`), false, 'the list has no delete buttons');
    await click(`[data-order="${last.id}"]`);
    await until(() => js(`!!document.querySelector('[data-order-form] [data-delete-order]')`), 'clicking an order opens it, with Delete at the bottom');
    await click('[data-order-form] [data-delete-order]');
    await until(() => js(`[...document.querySelectorAll('.mantine-Modal-content button')].some((b) => b.textContent === 'Delete')`), 'delete asks first');
    await js(`[...document.querySelectorAll('.mantine-Modal-content button')].find((b) => b.textContent === 'Delete').click()`);
    await until(() => !orderList().some((o) => o.id === last.id), 'the order is deleted');
    await idle();
    assert.equal(planJson().best.f9d1?.shop, 'amazon', 'its parts go back on the buy list');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await idle();
    await footerMatchesPlan('after deleting an order');
  }


  await send('Page.navigate', { url: `http://localhost:${PORT}/#/shops` });
  await until(() => js(`document.querySelectorAll('tr[data-shop]').length === 6`), 'shops page lists every shop');
  assert.deepEqual(
    await js(`[...document.querySelectorAll('tr[data-shop]')].map((tr) => tr.dataset.shop)`),
    ['amazon', 'maker-supply', 'overseas-parts', 'parts-barn', 'rockauto', 'valley-toyota'],
    'shops are listed by name',
  );
  const pickTax = (shop, kind) => js(`(() => { const el = document.querySelector('[data-key="shop:${shop}:tax"]'); el.value = '${kind}'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await type('[aria-label="Valley Toyota tax rate"]', '8.5%');
  await press('Enter');
  await until(() => shopsFile()['valley-toyota'].tax === 0.085, 'shop tax rate edited');
  await idle();
  assert.equal(await textOf('tr[data-shop=rockauto] [data-used]'), '1', 'a shop in an order counts as used');
  {
    // What is left to buy at a shop, across every project, matches each project's plan.
    const refs = cli('list').match(/^\s+\S+\/\S+/gm).map((r) => r.trim());
    const plans = refs.map((ref) => [ref, JSON.parse(cli('plan', ref, '--json'))]);
    const shop = 'valley-toyota';
    const left = plans.filter(([, pl]) => pl.shops[shop]);
    assert.ok(left.length, 'some project has parts left to buy at the shop');
    assert.equal(await textOf(`tr[data-shop=${shop}] [data-to-buy] button`), num(left.reduce((t, [, pl]) => t + pl.shops[shop].total, 0)), 'the Shops page totals what is left to buy at a shop across projects');
    await click(`tr[data-shop=${shop}] [data-to-buy] button`);
    await until(() => js(`document.querySelectorAll('[data-to-buy-list] a').length === ${left.length}`), 'and lists each project with parts left there');
    await press('Escape');
  }
  const pickWhere = (shop, where) => js(`(() => { const el = document.querySelector('[data-key="shop:${shop}:where"]'); el.value = '${where}'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await pickWhere('maker-supply', 'international');
  await until(() => shopsFile()['maker-supply'].international === true, 'shop switched to international');
  assert.deepEqual(shopsFile()['maker-supply'], { name: 'Maker Supply Co', tax: 'home', notes: 'Fictional online shop for printer parts.', international: true }, 'an international shop keeps its tax setting');
  await idle();
  await pickTax('maker-supply', 'own');
  await until(() => js(`!!document.querySelector('[aria-label="Maker Supply Co tax rate"]')`), 'its own rate asks for the rate');
  assert.equal(shopsFile()['maker-supply'].tax, 'home', 'nothing is saved until the rate is typed');
  await type('[aria-label="Maker Supply Co tax rate"]', '7%');
  await press('Enter');
  await until(() => shopsFile()['maker-supply'].tax === 0.07, 'a typed rate saves the shop as charging its own rate');
  await pickWhere('maker-supply', 'domestic');
  await until(() => !shopsFile()['maker-supply'].international, 'and back to my country');
  await pickTax('maker-supply', 'home');
  await until(() => shopsFile()['maker-supply'].tax === 'home', 'the home rate is one pick away');
  await idle();
  {
    // The full editor: tax on shipping, and what the shop sells and taxes once there are kinds.
    await menuItem('[data-shop-menu=maker-supply]', 'Edit');
    await until(() => js(`!!document.querySelector('[data-shop-form]')`), 'the shop editor opens from its menu');
    await fill({ taxShipping: 'yes', stale: 'days', staleDays: '30' });
    await click('[data-shop-form] [data-submit]');
    await until(() => shopsFile()['maker-supply'].taxShipping === true, 'a shop can tax shipping');
    assert.equal(shopsFile()['maker-supply'].staleDays, 30, 'and mark its prices old sooner than the app does');
    await idle();
  }
  await shot('shops.png');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await idle();
  await shot('shops-phone.png');
  assert.equal(await js(`document.querySelectorAll('.phone-part[data-shop]').length`), 6, 'a phone lists every shop');
  await click('.phone-part[data-shop=amazon]');
  await until(() => js(`!!document.querySelector('[data-shop-form]')`), 'a shop opens in a sheet on a phone');
  await fill({ notes: 'Prime shipping.' });
  await click('[data-shop-form] [data-submit]');
  await until(() => shopsFile().amazon.notes === 'Prime shipping.', 'the sheet saves the shop');
  await idle();
  await send('Emulation.clearDeviceMetricsOverride');
  await idle();
  await menuItem('[data-shop-menu=rockauto]', 'Delete');
  await idle();
  assert.equal(shopsFile().rockauto?.name, 'RockAuto', 'a shop in use cannot be deleted');
  await menuItem('[data-shop-menu=rockauto]', 'Archive');
  await until(() => shopsFile().rockauto?.archived === true, 'a shop in use can be archived');
  await until(() => js(`!document.querySelector('tr[data-shop=rockauto]') && !!document.querySelector('[data-archived-toggle]')`), 'archived shops sit in a collapsed section');
  await click('[data-archived-toggle] button');
  await until(() => js(`!!document.querySelector('tr[data-shop=rockauto].archived')`), 'the archived section opens');
  await menuItem('[data-shop-menu=rockauto]', 'Restore');
  await until(() => shopsFile().rockauto?.archived === undefined, 'an archived shop can be restored');

  await send('Page.navigate', { url: `http://localhost:${PORT}/#/` });
  await until(() => js(`document.querySelectorAll('tr[data-project]').length === 2`), 'projects page lists every project');
  const remainingAll = ['tacoma/front-end-refresh', 'printer/hotend-rebuild'].reduce((s, ref) => s + JSON.parse(cli('plan', ref, '--json')).remaining, 0);
  assert.equal(await js(`document.querySelector('[data-spend-stat] [data-half=remaining] [data-amount]').textContent`), num(remainingAll), 'projects page totals what is left to buy');
  const tacoma = JSON.parse(cli('plan', 'tacoma/front-end-refresh', '--json'));
  assert.deepEqual(await js(`[...document.querySelectorAll('[data-project-bar="tacoma/front-end-refresh"] [data-amount]')].map((a) => a.textContent)`), [tacoma.spent, tacoma.remaining].filter((n) => Math.round(n * 100)).map(num), "a project's row shows its bar of spent, then remaining, leaving out $0");
  assert.deepEqual(await js(`[...document.querySelectorAll('tr[data-group] [data-group-name]')].map((el) => el.textContent)`), ['2004 Toyota Tacoma', 'Workshop 3D printer'], 'projects are grouped under their names');
  await shot('projects.png');
  await click('[data-action=add-project]');
  await fill({ group: '', name: 'Spring tune up', newGroup: 'Garden mower' });
  await submit();
  await until(() => js(`location.hash === '#/p/garden-mower/spring-tune-up' && !!document.querySelector('table.grid')`), 'project created under a new name and opened');
  assert.deepEqual(JSON.parse(readFileSync(join(copy, 'garden-mower', 'group.json'), 'utf8')), { name: 'Garden mower' }, 'the new heading is saved');
  assert.equal(JSON.parse(readFileSync(join(copy, 'garden-mower', 'spring-tune-up', 'project.json'), 'utf8')).added, new Date().toLocaleDateString('en-CA'), 'a new project records the day it was added');

  await send('Page.navigate', { url: `http://localhost:${PORT}/#/` });
  await until(() => js(`document.querySelectorAll('tr[data-project]').length === 3`), 'projects page lists the new project');
  assert.match(await textOf('tr[data-project="tacoma/front-end-refresh"] td:nth-child(5)'), /^Today at \d{1,2}:\d{2} [AP]M$/, 'projects show when they last changed, as Today for today');
  await menuItem('[data-project-menu="tacoma/front-end-refresh"]', 'Rename');
  await fill({ name: 'Front end, round 2' });
  await submit();
  await until(() => project().name === 'Front end, round 2', "a project is renamed from its menu");
  await idle();
  await menuItem('[data-project-menu="garden-mower/spring-tune-up"]', 'Delete');
  await until(() => js(`!!document.querySelector('.mantine-Modal-content [data-submit]')`), 'delete asks first');
  await click('.mantine-Modal-content [data-submit]');
  await until(() => !existsSync(join(copy, 'garden-mower', 'spring-tune-up')), 'the project folder is deleted');
  await until(() => js(`document.querySelectorAll('tr[data-project]').length === 2`), 'the deleted project leaves the list');
  await click('tr[data-project="tacoma/front-end-refresh"] td:nth-child(3)');
  await until(() => js(`location.hash === '#/p/tacoma/front-end-refresh' && !!document.querySelector('tr[data-part]')`), 'clicking anywhere on a row opens the project');
  await click('[data-project-title]');
  await until(() => js(`!!document.querySelector('[data-project-title-input]')`), 'clicking the name lets you rename the project');
  await type('[data-project-title-input]', 'Front end refresh');
  await press('Enter');
  await until(() => project().name === 'Front end refresh', 'the project is renamed from its title');
  await idle();
  assert.equal(await textOf('[data-project-title]'), 'Front end refresh', 'the title shows the new name');
  await click('[data-project-switch]');
  await until(() => js(`document.querySelectorAll('[data-switch-to]').length > 1`), 'the switcher lists every project');
  assert.deepEqual(await js(`[...document.querySelectorAll('.mantine-Combobox-group')].map((g) => g.querySelector('.mantine-Combobox-groupLabel').textContent)`), ['2004 Toyota Tacoma', 'Workshop 3D printer'], 'projects are grouped and sorted as on the Projects page');
  await type('[aria-label="Search projects"]', 'hotend');
  await until(() => js(`[...document.querySelectorAll('[data-switch-to]')].map((o) => o.dataset.switchTo).join() === 'printer/hotend-rebuild'`), 'search narrows the projects');
  await click('[data-switch-to="printer/hotend-rebuild"]');
  await until(() => js(`location.hash === '#/p/printer/hotend-rebuild' && !!document.querySelector('tr[data-part]')`), 'picking a project opens it');
  await js(`location.hash = '#/p/tacoma/front-end-refresh'`);
  await until(() => js(`!!document.querySelector('[data-project-title]') && document.querySelector('[data-project-title]').textContent === 'Front end refresh'`), 'back to the first project');
  await idle();
  {
    // Kinds of row: add Service in Settings, untaxed, and make a row one.
    const settingsFile = () => JSON.parse(readFileSync(join(copy, 'settings.json'), 'utf8'));
    await click('[data-settings-link]');
    await until(() => js(`!!document.querySelector('[data-settings-dialog] [data-settings-tab=general]')`), 'the gear opens Settings');
    assert.equal(await js(`!!document.querySelector('tr[data-part]')`), true, 'as a dialog over the project');
    await click('[data-settings-tab=kinds]');
    await until(() => js(`location.hash === '#/settings/kinds' && !!document.querySelector('[data-add-kind]')`), 'each section has its own link');
    await click('[data-add-kind]');
    await fill({ name: 'Service', taxed: 'no' });
    await submit();
    await until(() => settingsFile().kinds?.some((k) => k.id === 'service' && k.taxed === false), 'a new kind is saved in settings');
    // Old prices: the owner picks how many days, or turns the mark off.
    await click('[data-settings-tab=prices]');
    await until(() => js(`!!document.querySelector('[data-stale-days]')`), 'the Prices section');
    await type('[data-stale-days]', '30');
    await js(`document.querySelector('[data-stale-days]').blur()`);
    await until(() => settingsFile().staleDays === 30, 'the days before a price is old are saved');
    await click('[data-stale-on]');
    await until(() => settingsFile().staleDays === 0, 'turning the mark off saves 0');
    assert.equal(await js(`!!document.querySelector('[data-stale-days]')`), false, 'and hides the days');
    await click('[data-stale-on]');
    await until(() => settingsFile().staleDays === undefined, 'turning it back on returns to the default');
    // How long the app waits after the last edit before backing up on its own, or never.
    await click('[data-settings-tab=backup]');
    await until(() => js(`!!document.querySelector('[data-backup-after]')`), 'the Back up section');
    const pickWait = (n) => js(`(() => { const el = document.querySelector('[data-backup-after]'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, '${n}'); el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.equal(await js(`document.querySelector('[data-backup-after]').value`), '2', 'backing up on its own starts at 2 minutes');
    await pickWait(0);
    await until(() => settingsFile().backupAfter === 0, 'turning it off saves 0');
    await pickWait(2);
    await until(() => settingsFile().backupAfter === undefined, 'the default leaves it out');
    // What rows and sections are called, for every project that doesn't say otherwise.
    await click('[data-settings-tab=general]');
    await until(() => js(`!!document.querySelector('[data-settings-term]')`), 'the General section');
    await type('[data-settings-term]', 'Item');
    await js(`document.querySelector('[data-settings-term]').blur()`);
    await type('[data-settings-section-term]', 'Room');
    await js(`document.querySelector('[data-settings-section-term]').blur()`);
    await until(() => settingsFile().term === 'Item' && settingsFile().sectionTerm === 'Room', 'the words are saved in settings');
    await click('[data-settings-dialog] .mantine-Modal-close');
    await until(() => js(`location.hash === '#/p/tacoma/front-end-refresh' && !document.querySelector('[data-settings-tab]')`), 'closing Settings goes back to the project');
    // The agent tips and privacy notes open as dialogs over the page too.
    for (const [route, attr] of [['agents', 'data-agents'], ['privacy', 'data-privacy']]) {
      await js(`location.hash = '#/${route}'`);
      await until(() => js(`!!document.querySelector('.mantine-Modal-content [${attr}]') && !!document.querySelector('tr[data-part]')`), `#/${route} opens over the project`);
      await click('.mantine-Modal-content .mantine-Modal-close');
      await until(() => js(`location.hash === '#/p/tacoma/front-end-refresh' && !document.querySelector('[${attr}]')`), `and closes back to it`);
    }
    await idle();
    assert.equal(await js(`document.querySelector('[data-search]').placeholder`), 'Search items', "a project uses the settings' word for rows");
    assert.equal(await textOf('[data-action=add-section]'), 'Room', 'and for sections');
    await click('[data-action=columns]');
    await until(() => js(`document.querySelector('[data-columns-form] [data-term]')?.placeholder === 'Item'`), "the project's Fields show the settings' word");
    await fill({ term: 'Item', sectionTerm: 'Shelf' });
    await click('[data-columns-form] [data-submit]');
    await until(() => project().sectionTerm === 'Shelf', 'a project can use its own word');
    assert.equal(project().term, undefined, "and a word the same as the settings' is not stored");
    await idle();
    assert.equal(await textOf('[data-action=add-section]'), 'Shelf', "the project's own word wins");
    await click('[data-action=columns]');
    await until(() => js(`!!document.querySelector('[data-columns-form] [data-section-term]')`), 'the fields form again');
    await fill({ sectionTerm: '' });
    await click('[data-columns-form] [data-submit]');
    await until(() => project().sectionTerm === undefined, 'clearing it follows the settings again');
    await idle();
    await js(`location.hash = '#/settings'`);
    await until(() => js(`!!document.querySelector('[data-settings-term]')`), 'settings again');
    await js(`(() => { const el = document.querySelector('[data-settings-term]'); el.focus(); el.value = ''; el.blur(); })()`);
    await type('[data-settings-section-term]', 'Section');
    await js(`document.querySelector('[data-settings-section-term]').blur()`);
    await until(() => settingsFile().term === undefined && settingsFile().sectionTerm === undefined, 'clearing a word, or typing the built-in one, leaves it out');
    await js(`location.hash = '#/p/tacoma/front-end-refresh'`);
    await until(() => js(`!!document.querySelector('[data-row-menu=c1p7]')`), 'back to the project');
    await idle();
    await menuItem('[data-row-menu=c1p7]', 'Service');
    await until(() => part('c1p7').kind === 'service', 'a row becomes a service from its menu');
    await until(() => js(`document.querySelector('tr[data-part=c1p7] [data-kind-tag]')?.textContent === 'Service'`), 'and says so beside its name');
    await idle();
    await footerMatchesPlan('with an untaxed service');
    await js(`location.hash = '#/settings/kinds'`);
    await until(() => js(`!!document.querySelector('[data-kind=service]')`), 'settings lists the kind');
    assert.equal(await js(`!!document.querySelector('[data-remove-kind=service]')`), false, 'a kind a row uses cannot be removed');
    await js(`location.hash = '#/p/tacoma/front-end-refresh'`);
    await until(() => js(`!!document.querySelector('[data-row-menu=c1p7]')`), 'back to the project again');
    await idle();
  }
  await menuItem('[data-row-menu=c1p7]', 'Delete');
  await until(() => js(`!!document.querySelector('.mantine-Modal-content [data-submit]')`), 'deleting a part asks first');
  await click('.mantine-Modal-content [data-submit]');
  await until(() => !part('c1p7'), "the row's menu deletes a part");
  {
    await js(`location.hash = '#/settings/kinds'`);
    await until(() => js(`!!document.querySelector('[data-remove-kind=service]')`), 'with no rows of it, a kind can be removed');
    await click('[data-remove-kind=service]');
    await until(() => js(`!!document.querySelector('.mantine-Modal-content [data-submit]')`), 'removing a kind asks first');
    await click('.mantine-Modal-content [data-submit]');
    await until(() => !JSON.parse(readFileSync(join(copy, 'settings.json'), 'utf8')).kinds.some((k) => k.id === 'service'), 'and is gone');
    await js(`location.hash = '#/p/tacoma/front-end-refresh'`);
    await until(() => js(`!!document.querySelector('tr[data-part]')`), 'back to the project once more');
    await idle();
  }

  {
    // Parts due today or late, from any project, show in the top bar to check in, on an earlier day if need be.
    const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86400000).toLocaleDateString('en-CA');
    const ordersPath = join(copy, 'orders.json');
    const item = (part, expected) => ({ project: 'printer/hotend-rebuild', part, qty: 1, price: 5, expected });
    const due = { shop: 'maker-supply', date: iso(9), items: [item('h8b3', iso(3)), item('t2m6', iso(0))], shipping: 0, tax: 0, fees: 0, total: 10 };
    writeFileSync(ordersPath, JSON.stringify({ ...JSON.parse(readFileSync(ordersPath, 'utf8')), due }, null, 2) + '\n');
    await js(`window.dispatchEvent(new Event('focus'))`);
    await until(async () => (await textOf('[data-arrivals]')) === '2 due', 'a late part and one due today show in the top bar');
    // The orders list marks a part due today, on its line and on the card when nothing else is still to come.
    await js(`location.hash = '#/p/printer/hotend-rebuild'`);
    await until(() => js(`!!document.querySelector('[data-action=orders]')`), 'to the project of the order due today');
    await click('[data-action=orders]');
    await until(() => js(`!!document.querySelector('[data-orders] [data-order=due]')`), 'its orders list shows the order');
    assert.deepEqual(await js(`[...document.querySelectorAll('[data-order=due] [data-line-date]')].map((el) => el.dataset.lineDate)`), ['late', 'today'], 'a line due today says Today, beside one that is late');
    assert.equal(await textOf('[data-order=due] [data-line-date=today] [data-today]'), 'Today', 'in a badge');
    assert.equal(await js(`!!document.querySelector('[data-order=due] [data-order-status] [data-today]')`), false, 'a card with a late part says so, without the badge');
    await press('Escape');
    await until(() => js(`!document.querySelector('[data-orders]')`), 'the orders list closes');
    await js(`location.hash = '#/p/tacoma/front-end-refresh'`);
    await until(() => js(`!!document.querySelector('tr[data-part]')`), 'back to the first project');
    await click('[data-arrivals]');
    await until(() => js(`document.querySelectorAll('[data-arrivals-dialog] [data-arrival-order=due] [data-arrival]').length === 2`), 'the button lists them');
    assert.deepEqual(await js(`[...document.querySelectorAll('[data-today]')].map((b) => [b.closest('[data-arrival]').dataset.arrival, b.textContent])`), [['t2m6', 'Today']], 'only the part due today gets the Today badge');
    assert.equal(await js(`document.querySelector('[data-arrivals-save]').disabled`), true, 'nothing is checked in until a part is ticked');
    assert.equal(await textOf('[data-arrivals-dialog] .mantine-Modal-title'), 'Arriving', 'the dialog is called Arriving');
    assert.equal(await js(`document.querySelector('[data-arrivals-coming-toggle]').getAttribute('aria-expanded')`), 'true', 'parts due later show under On the way');
    assert.match(await textOf('[data-arrivals-coming-toggle]'), /^On the way \(\d+\)$/, 'which says how many there are');
    await click('[data-arrivals-coming-toggle]');
    await until(() => js(`document.querySelector('[data-arrivals-coming-toggle]').getAttribute('aria-expanded') === 'false'`), 'and folds away');
    assert.equal(await js(`getComputedStyle(document.querySelector('[data-arrivals-footer]')).position`), 'sticky', 'the date and Check in stay at the bottom');
    const searchArrivals = (text) => js(`(() => { const el = document.querySelector('[data-arrivals-search]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(text)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await searchArrivals('oil');
    await until(() => js(`document.querySelector('[data-arrivals-coming-toggle]').getAttribute('aria-expanded') === 'true'`), 'a search opens On the way');
    const listed = () => js(`[...document.querySelectorAll('[data-arrivals-dialog] [data-arrival]')].map((el) => el.dataset.arrival).join()`);
    assert.match(await listed(), /o2f4/, 'and finds a part due later');
    assert.doesNotMatch(await listed(), /h8b3|t2m6/, 'and leaves out the parts that do not match');
    await searchArrivals('maker');
    await until(async () => (await listed()) === 'h8b3,t2m6', 'a search finds parts by their shop too');
    await searchArrivals('nothing like it');
    await until(() => js(`!!document.querySelector('[data-arrivals-none]')`), 'a search with no match says so');
    await type('[data-arrivals-search]', 'oil');
    await until(() => js(`document.querySelector('[data-arrivals-search]').value === 'oil'`), 'typing in the search');
    await press('Escape');
    await until(() => js(`document.querySelector('[data-arrivals-search]')?.value === ''`), 'Escape in a search clears it');
    await sleep(300);
    assert.ok(await js(`!!document.querySelector('[data-arrivals-dialog] form')`), 'and leaves the dialog open');
    await click('[data-arrival=h8b3]');
    await pickDate('[data-arrivals-date]', iso(1));
    await click('[data-arrivals-save]');
    const saved = () => orderList().find((o) => o.id === 'due');
    await until(() => saved().items[0].received === iso(1), 'a late part is checked in on the day it came');
    assert.equal(saved().items[1].received, undefined, 'the part not ticked is still on its way');
    await until(async () => (await textOf('[data-arrivals]')) === '1 due', 'and leaves the list');
    await press('Escape');
    await until(() => js(`!document.querySelector('[data-arrivals-dialog] form')`), 'the dialog closes');
    await js(`location.hash = '#/p/printer/hotend-rebuild'`);
    await until(() => js(`!!document.querySelector('[data-action=orders]')`), 'to the order again');
    await click('[data-action=orders]');
    await until(async () => (await textOf('[data-order=due] [data-order-status]')) === '1 of 2 received, Today', 'with only a part due today left, the card says Today');
    assert.equal(await textOf('[data-order=due] [data-order-status] [data-today]'), 'Today', 'in a badge');
    await press('Escape');
    await until(() => js(`!document.querySelector('[data-orders]')`), 'the orders list closes');
    await js(`location.hash = '#/p/tacoma/front-end-refresh'`);
    await until(() => js(`!!document.querySelector('tr[data-part]')`), 'back to the first project');
    await click('[data-arrivals]');
    await until(() => js(`!!document.querySelector('[data-arrival=t2m6]')`), 'Arriving opens again');
    await click('[data-arrival=t2m6]');
    await click('[data-arrivals-save]');
    await until(() => saved().items[1].received === iso(0), 'the other part is checked in today');
    assert.equal(saved().items[0].received, iso(1), 'and the part that came another day keeps its own date');
    await until(() => js(`!document.querySelector('[data-arrivals-dialog] form') && document.querySelector('[data-arrivals]')?.title === 'Parts on the way'`), 'with nothing left due, the dialog closes and the button stays quiet for parts on the way');
    await click('[data-arrivals]');
    await until(async () => /o2f4/.test(await listed()) && !/h8b3|t2m6/.test(await listed()), 'with nothing due, the parts on the way show open');
    await press('Escape');
    await until(() => js(`!document.querySelector('[data-arrivals-dialog] form')`), 'and the dialog closes');
    await idle();
  }

  assert.match(cli('validate'), /OK\n$/, 'every file the app wrote is valid');
  assert.deepEqual(problems, [], 'no errors in the browser console');
  console.log(`UI smoke test passed. Screenshots: ${['grid', 'phone', 'shops', 'shops-phone', 'projects'].map((n) => join(work, `${n}.png`)).join(', ')}`);
} catch (e) {
  console.error(e.message);
  const shot = await send('Page.captureScreenshot', { format: 'png' }).catch(() => null);
  if (shot) writeFileSync(join(work, 'failed.png'), Buffer.from(shot.data, 'base64'));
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
