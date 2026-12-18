import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { allParts, arrivals, arrivesBy, checkIn, onTheWay, check, columnOrder, defaultKind, delivery, isWebUrl, kindsOf, moveDates, orderDelivery, orderEstimate, plan, projectOrders, receivedOn, staleDays, webUrl } from '../lib/partfolio.mjs';
import { trackingLinks } from '../lib/tracking.mjs';
import { Day, day, dayRange, onDay, plural, termOf } from '../app/src/format.js';
import { Conflict, Invalid, createStore } from '../lib/store.mjs';
import { startServer } from '../lib/server.mjs';

const settings = { currency: 'USD', homeTaxRate: 0.1 };

const part = (id, prices, extra = {}) => ({ id, name: `Part ${id}`, qty: 1, prices, ...extra });
const project = (shops, parts, extra = {}) => ({ name: 'Test', shops, sections: [{ name: 'Parts', parts }], ...extra });
const picks = (result) => Object.entries(result.best).map(([id, b]) => `${id} ${b.shop} ${b.amount}`);
const totals = (result) => Object.entries(result.shops).map(([id, t]) => `${id} ${t.subtotal}+${t.tax}+${t.fees}+${t.shipping}=${t.total}`);

test('each row goes to the shop with the lowest landed unit cost, and shipping joins a shop with any pick', () => {
  const shops = {
    home: { name: 'Home', tax: 'home' },
    local: { name: 'Local', tax: 0.08 },
    japan: { name: 'Japan', international: true },
  };
  const parts = [
    part('a', { home: { price: 100 }, local: { price: 103 }, japan: { price: 95, duties: 3, taxes: 4.5 } }, { qty: 2 }),
    part('b', { home: { price: 20 }, local: { price: 21 } }, { qty: 3 }),
    part('c', { home: { price: 10 }, japan: { price: 12 } }),
  ];
  const result = plan(settings, shops, project(['home', 'local', 'japan'], parts, { shipping: { home: 5, local: 9, japan: 35 } }));
  assert.deepEqual(picks(result), ['a japan 205', 'b home 66', 'c home 11']);
  assert.deepEqual(totals(result), ['home 70+7+0+5=82', 'japan 190+9+6+35=240']);
  assert.equal(result.remaining, 322);
});

test('sales tax counts toward the landed cost, and ties go to the first shop in the project', () => {
  const shops = { a: { name: 'A', tax: 0.1 }, b: { name: 'B', tax: 0 } };
  const parts = [part('x', { a: { price: 10.5 }, b: { price: 11.5 } }), part('y', { a: { price: 10 }, b: { price: 11 } })];
  assert.deepEqual(picks(plan(settings, shops, project(['a', 'b'], parts))), ['x b 11.5', 'y a 11']);
  assert.deepEqual(picks(plan(settings, shops, project(['b', 'a'], parts))), ['x b 11.5', 'y b 11']);
});

test('a row pinned to a shop with its price is bought there, even when another is cheaper', () => {
  const shops = { a: { name: 'A', tax: 0 }, b: { name: 'B', tax: 0 } };
  const pinned = (pin, prices) => ({ ...part('x', prices), pin });
  const result = plan(settings, shops, project(['a', 'b'], [pinned('b', { a: { price: 10 }, b: { price: 12 } })]));
  assert.deepEqual(result.best.x, { shop: 'b', unit: 12, amount: 12, pinned: true, cheapest: { shop: 'a', amount: 10 } }, 'bought at the pinned shop, with what the cheapest would cost');
  assert.equal(result.shops.b.total, 12, "and counted in that shop's total");
  assert.deepEqual(plan(settings, shops, project(['a', 'b'], [pinned('a', { a: { price: 10 }, b: { price: 12 } })])).best.x, { shop: 'a', unit: 10, amount: 10, pinned: true }, 'a pin on the cheapest shop costs nothing more');
  assert.equal(plan(settings, shops, project(['a', 'b'], [pinned('b', { a: { price: 10 } })])).best.x.shop, 'a', 'a pin with no price there goes to the cheapest');
  const file = project(['a', 'b'], [pinned('b', { a: { price: 10 } }), { ...pinned('c', { a: { price: 1 } }), id: 'y' }, { ...pinned(3, {}), id: 'z' }]);
  const issues = check('project', file, { shops: { ...shops, c: { name: 'C', tax: 0 } }, settings }).map((i) => `${i.level} ${i.field}`);
  assert.deepEqual(issues.filter((i) => i.includes('.pin')), ['warning sections[0].parts[0].pin', 'warning sections[0].parts[1].pin', 'error sections[0].parts[2].pin'], 'validate flags a pin it cannot use');
});

test('qty 0 and ordered rows get no best, and orders count as spent', () => {
  const shops = { a: { name: 'A', tax: 0 } };
  const parts = [part('x', { a: { price: 10 } }), part('kit', { a: { price: 99 } }, { qty: 0 }), part('done', { a: { price: 7 } })];
  const orders = { o1: { shop: 'a', date: '2026-12-01', items: [{ project: 't/p', part: 'done', qty: 1, price: 7 }], shipping: 5, tax: 0, fees: 0, total: 12 } };
  const result = plan(settings, shops, project(['a'], parts, { shipping: { a: 5 } }), projectOrders(orders, 't/p'));
  assert.deepEqual(picks(result), ['x a 10']);
  assert.deepEqual([result.remaining, result.spent, result.unpriced], [15, 12, []]);
});

test('rows with no price, and shops with no tax rate, are reported', () => {
  const shops = { a: { name: 'A' } };
  const result = plan(settings, shops, project(['a'], [part('x', { a: { price: 50 } }), part('none', {})]));
  assert.deepEqual(totals(result), ['a 50+5+0+0=55']);
  assert.deepEqual(result.unpriced, ['none']);
  assert.deepEqual(result.warnings, ['No price yet for Part none. Not counted in the total.', 'A: tax rate unknown, estimated at the home rate.']);
  assert.deepEqual(result.missing, { shops: [], prices: ['none'], taxRates: ['a'] });
});

test('the CLI plan of the example data', () => {
  const out = JSON.parse(execFileSync('node', ['bin/partfolio.mjs', 'plan', 'tacoma/front-end-refresh', '--data', 'example', '--json'], { encoding: 'utf8' }));
  assert.deepEqual(Object.entries(out.shops).map(([id, t]) => [id, t.total]), [['amazon', 68.63], ['valley-toyota', 48.17], ['overseas-parts', 329.6]]);
  assert.deepEqual([out.remaining, out.spent, out.unpriced], [446.4, 19.26, ['g7w1']]);
  assert.deepEqual(out.sections, [{ amount: 226.69, remaining: 226.69 }, { amount: 136.54, remaining: 136.54 }, { amount: 54.37, remaining: 48.17 }]);
  assert.deepEqual(out.ordered, { rockauto: { orders: 1, subtotal: 6.2, tax: 0.56, fees: 0, shipping: 12.5, total: 19.26 } });
});

test('validation reports bad files by field', () => {
  const shops = { a: { name: 'A', tax: 0 }, j: { name: 'J', international: true } };
  const bad = {
    name: '',
    term: ' ',
    sectionTerm: 7,
    shops: ['a', 'j', 'zz'],
    shipping: { a: 5, zz: 1, j: 'lots' },
    sections: [{ name: 'S', parts: [
      { id: 'x', name: 'X', qty: 1.5, expected: 'soon', prices: { a: { price: -1, days: 1.5 } } },
      { id: 'x', name: 'Y', qty: -1, prices: { a: { price: 5, duties: 1 }, j: { price: 4, taxes: 'some' } } },
    ] }],
  };
  assert.deepEqual(
    check('project', bad, { file: 's/p/project.json', shops }).map((i) => `${i.level} ${i.field}: ${i.message}`),
    [
      'error name: is required',
      'error shops[2]: "zz" is not in shops.json',
      'error term: must be a word of up to 30 characters, such as Item',
      'error sectionTerm: must be a word of up to 30 characters, such as Room',
      'error shipping.j: must be a number of 0 or more',
      'error sections[0].parts[0].qty: must be a whole number of 0 or more',
      'warning sections[0].parts[0].expected: is from an older Partfolio: Expected By dates belong on the order; opening the app moves it',
      'error sections[0].parts[0].prices.a.price: must be a number of 0 or more',
      'error sections[0].parts[1].id: "x" is used by another part',
      'error sections[0].parts[1].qty: must be a whole number of 0 or more',
      'warning sections[0].parts[1].prices.a.duties: A is domestic, so duties are ignored',
      'error sections[0].parts[1].prices.j.taxes: must be a number of 0 or more',
    ],
  );
  assert.deepEqual(
    check('shops', { 'Bad Id': { name: 'X', tax: 2 }, ok: { name: 'Ok' }, far: { name: 'Far', international: true, tax: 0 }, odd: { name: 'Odd', international: 'yes', archived: 1, tax: 0 } }).map((i) => `${i.level} ${i.field}`),
    ['error Bad Id', 'error Bad Id.tax', 'warning ok.tax', 'error odd.international', 'error odd.archived'],
  );
  assert.deepEqual(check('settings', { currency: 'usd', homeTaxRate: 9 }).map((i) => i.field), ['currency', 'homeTaxRate']);
  assert.deepEqual(check('group', { name: 'Kart', notes: 5 }).map((i) => i.field), ['notes']);
});

test('the store refuses stale writes, invalid records and names outside the data folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'partfolio-test-'));
  const store = createStore(dir);
  assert.deepEqual(store.init({ tax: 0.05 }).slice(0, 2), ['settings.json', 'shops.json']);
  const { version } = store.read('shops');
  store.write('shops', [], { a: { name: 'A', tax: 0 } }, version);
  assert.throws(() => store.write('shops', [], {}, version), (e) => e instanceof Conflict && e.current.data.a.name === 'A');
  assert.throws(() => store.write('group', ['kart'], { name: '' }, null), (e) => e instanceof Invalid && e.errors[0].field === 'name');
  assert.throws(() => store.read('group', '..'), RangeError);
  store.write('group', ['kart'], { name: 'Go-kart' }, null);
  store.write('project', ['kart', 'brakes'], { name: 'Brakes', shops: ['a'], sections: [] }, null);
  utimesSync(join(dir, 'kart/brakes/project.json'), new Date('2026-12-09T15:30:00Z'), new Date('2026-12-09T15:30:00Z'));
  assert.deepEqual(store.list(), [{ id: 'kart', name: 'Go-kart', projects: [{ id: 'brakes', name: 'Brakes', modified: '2026-12-09T15:30:00.000Z' }] }]);
  assert.equal(readFileSync(join(dir, 'kart/group.json'), 'utf8'), '{\n  "name": "Go-kart"\n}\n');
  writeFileSync(join(dir, 'kart/brakes/journal.md'), '## 2026-12-09: note\n');
  const brakes = store.read('project', 'kart', 'brakes');
  assert.throws(() => store.remove('project', ['kart', 'brakes'], 'stale'), Conflict);
  assert.throws(() => store.remove('group', ['kart'], null), RangeError);
  store.remove('project', ['kart', 'brakes'], brakes.version);
  assert.equal(existsSync(join(dir, 'kart/brakes')), false, 'deleting a project removes its folder and journal');
  assert.deepEqual(store.list(), [{ id: 'kart', name: 'Go-kart', projects: [] }]);
  rmSync(dir, { recursive: true });
});

test("the web app's demo data is valid, with no warnings", () => {
  assert.equal(execFileSync('node', ['bin/partfolio.mjs', 'validate', '--data', 'demo'], { encoding: 'utf8' }), 'OK\n');
});

test('validate prints each problem and exits 1 on errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'partfolio-test-'));
  writeFileSync(join(dir, 'settings.json'), '{"currency":"USD","homeTaxRate":0.1}');
  writeFileSync(join(dir, 'shops.json'), '{"a":{"name":"A","tax":"lots"}}');
  const r = spawnSync('node', ['bin/partfolio.mjs', 'validate', '--data', dir], { encoding: 'utf8' });
  rmSync(dir, { recursive: true });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'Error: shops.json a.tax: must be "home" or a number from 0 to 1\n1 error(s).\n');
});

test('tracking numbers link to the carrier their format belongs to', () => {
  assert.deepEqual(
    trackingLinks(' 1z999aa10123456784, 9400111899223197428490;EA123456789JP  RR123456789US 123456789012 1234567890 ABC-123 ').map((l) => `${l.carrier} ${l.number}`),
    ['UPS 1Z999AA10123456784', 'USPS 9400111899223197428490', 'Japan Post EA123456789JP', 'USPS RR123456789US', 'FedEx 123456789012', 'DHL 1234567890', 'Track ABC-123'],
  );
  assert.equal(trackingLinks('ABC 123')[0].url, 'https://parcelsapp.com/en/tracking/ABC');
  assert.deepEqual(trackingLinks(''), []);
});

test('an order estimate counts sales tax at a domestic shop and duties and taxes at an international one', () => {
  const shops = { home: { name: 'Home', tax: 'home' }, japan: { name: 'Japan', international: true } };
  const parts = [part('a', { home: { price: 10 }, japan: { price: 8, duties: 1, taxes: 0.5 } }, { qty: 3 }), part('b', { home: { price: 5 }, japan: { price: 4 } })];
  assert.deepEqual(orderEstimate(settings, shops, 'home', parts), { subtotal: 35, tax: 3.5, fees: 0 });
  assert.deepEqual(orderEstimate(settings, shops, 'japan', parts), { subtotal: 28, tax: 1.5, fees: 3 });
});

test('the server says when its own code changed since it started', async () => {
  const root = mkdtempSync(join(tmpdir(), 'partfolio-app-'));
  for (const dir of ['lib', 'bin']) mkdirSync(join(root, dir));
  writeFileSync(join(root, 'lib', 'a.mjs'), 'export {};\n');
  writeFileSync(join(root, 'bin', 'b.mjs'), '\n');
  const port = 4900 + Math.floor(Math.random() * 90);
  const server = await new Promise((ok) => {
    const s = startServer({ appRoot: root, store: createStore(join(root, 'data')), port, onListening: () => ok(s) });
  });
  const stale = async () => (await (await fetch(`http://localhost:${port}/api/app`, { headers: { 'X-Partfolio': '1' } })).json()).stale;
  try {
    assert.equal(await stale(), false);
    writeFileSync(join(root, 'lib', 'a.mjs'), 'export const changed = true;\n');
    assert.equal(await stale(), true);
  } finally {
    server.close();
    rmSync(root, { recursive: true });
  }
});

test('a shop selling a set is compared by what the row needs in whole sets', () => {
  const shops = { pair: { name: 'Pair', tax: 0 }, each: { name: 'Each', tax: 0 }, japan: { name: 'Japan', international: true } };
  const shocks = (qty) => [part('s', { pair: { price: 300, pack: 2 }, each: { price: 160 }, japan: { price: 280, pack: 2, duties: 10, taxes: 20 } }, { qty })];
  const two = plan(settings, shops, project(['pair', 'each', 'japan'], shocks(2)));
  assert.deepEqual(two.best.s, { shop: 'pair', unit: 150, amount: 300 });
  assert.deepEqual(totals(two), ['pair 300+0+0+0=300']);
  const three = plan(settings, shops, project(['pair', 'each', 'japan'], shocks(3)));
  assert.deepEqual(three.best.s, { shop: 'each', unit: 160, amount: 480 }, 'three shocks need two pairs, so singles win');
  const japan = plan(settings, shops, project(['japan', 'each'], shocks(4)));
  assert.deepEqual(totals(japan), ['japan 560+40+20+0=620'], 'duties and taxes count once per set');
  assert.deepEqual(orderEstimate(settings, shops, 'japan', shocks(4)), { subtotal: 560, tax: 40, fees: 20 });
  assert.deepEqual(
    check('project', project(['pair'], [part('x', { pair: { price: 5, pack: 1 } })]), { shops }).map((i) => `${i.field}: ${i.message}`),
    ['sections[0].parts[0].prices.pair.pack: must be a whole number of 2 or more'],
  );
});

test('custom columns sit at their zero-based place, and their values must fit their type', () => {
  const columns = [
    { id: 'code', name: 'Part Name Code', type: 'text', at: 1 },
    { id: 'done', name: 'Installed', type: 'check', at: 5 },
    { id: 'kg', name: 'Weight', type: 'number', at: 99 },
  ];
  assert.deepEqual(columnOrder({ columns }), ['name', 'col:code', 'partNumber', 'qty', 'shops', 'col:done', 'spent', 'best', 'expected', 'col:kg']);
  assert.deepEqual(columnOrder({}), ['name', 'partNumber', 'qty', 'shops', 'spent', 'best', 'expected']);
  const shops = { a: { name: 'A', tax: 0 } };
  const errors = (parts, extra) => check('project', project(['a'], parts, { columns, ...extra }), { shops }).filter((i) => i.level !== 'warning').map((i) => `${i.field}: ${i.message}`);
  assert.deepEqual(errors([part('x', {}, { fields: { code: '43512', done: true, kg: 1.5 } })]), []);
  assert.deepEqual(errors([part('x', {}, { fields: { done: false, kg: '2', gone: 'x' } })]), [
    'sections[0].parts[0].fields.done: does not fit a Yes/No column',
    'sections[0].parts[0].fields.kg: does not fit a Number column',
    'sections[0].parts[0].fields.gone: "gone" is not one of this project\'s columns',
  ]);
  assert.deepEqual(errors([part('x', {}, { nameCode: '43512' })]), ['sections[0].parts[0].nameCode: Part Name Code is a custom column now: add it to columns and move the value into fields']);
  assert.deepEqual(
    check('project', project(['a'], [], { columns: [{ id: 'd', name: 'D', type: 'colour', at: 0 }] }), { shops }).map((i) => i.field),
    ['columns[0].type', 'columns[0].at'],
  );
});

test('links are web addresses only', () => {
  assert.equal(webUrl(' rockauto.com/parts '), 'https://rockauto.com/parts');
  assert.equal(webUrl('http://example.com'), 'http://example.com');
  assert.equal(webUrl('javascript:alert(1)'), 'javascript:alert(1)');
  assert.equal(webUrl('  '), '');
  assert.deepEqual(['https://a.example', 'http://a.example/x', 'javascript:alert(1)', 'data:text/html,x', 'https://'].map(isWebUrl), [true, true, false, false, false]);
  const shops = { a: { name: 'A', tax: 0, url: 'javascript:alert(1)' } };
  assert.deepEqual(check('shops', shops).map((i) => i.field), ['a.url']);
  const project = {
    name: 'P', added: '2026-12-11', shops: ['a'], columns: [{ id: 'site', name: 'Site', type: 'link', at: 1 }],
    sections: [{ name: 'S', parts: [{ id: 'x', name: 'X', qty: 1, fields: { site: 'javascript:alert(1)' }, prices: { a: { price: 1, url: 'data:text/html,x' } } }] }],
  };
  assert.deepEqual(check('project', project, { shops: { a: { name: 'A', tax: 0 } } }).filter((i) => i.level === 'error').map((i) => i.field).sort(), ['sections[0].parts[0].fields.site', 'sections[0].parts[0].prices.a.url']);
});

test('a kind of row that a shop does not tax pays no sales tax there; a shop can say otherwise', () => {
  const kinds = { ...settings, kinds: [{ id: 'service', name: 'Service', taxed: false }] };
  const shops = { a: { name: 'A', tax: 0.1 }, b: { name: 'B', tax: 0.1, taxed: { service: true } } };
  const r = plan(kinds, shops, project(['a', 'b'], [part('s', { a: { price: 100 }, b: { price: 95 } }, { kind: 'service' }), part('p', { a: { price: 100 }, b: { price: 95 } })]));
  // The service is untaxed at A ($100) and taxed at B ($104.50); the part is taxed at both.
  assert.deepEqual(picks(r), ['s a 100', 'p b 104.5']);
  assert.deepEqual(kindsOf(kinds).map((k) => k.id), ['part', 'service'], 'Part is always a kind, first unless placed');
  assert.equal(defaultKind(kinds), 'part');
  assert.equal(defaultKind({ ...kinds, defaultKind: 'service' }), 'service');
  assert.equal(defaultKind({ ...kinds, defaultKind: 'gone' }), 'part', 'an unknown default falls back to Part');
});

test('shipping is taxed only where the shop or the app says so', () => {
  const shops = { a: { name: 'A', tax: 0.1 }, b: { name: 'B', tax: 0.1, taxShipping: true } };
  const p = project(['a', 'b'], [part('x', { a: { price: 10 } }), part('y', { b: { price: 20 } })], { shipping: { a: 5, b: 10 } });
  assert.deepEqual(totals(plan(settings, shops, p)), ['a 10+1+0+5=16', 'b 20+3+0+10=33']);
  assert.deepEqual(totals(plan({ ...settings, taxShipping: true }, shops, p)), ['a 10+1.5+0+5=16.5', 'b 20+3+0+10=33'], 'the app-wide setting covers shops that say nothing');
  assert.deepEqual(totals(plan({ ...settings, taxShipping: true }, { ...shops, a: { ...shops.a, taxShipping: false } }, p)), ['a 10+1+0+5=16', 'b 20+3+0+10=33'], "a shop's own word wins");
  assert.deepEqual(orderEstimate(settings, shops, 'b', [part('y', { b: { price: 20 } })], 10), { subtotal: 20, tax: 3, fees: 0 }, 'an order estimate taxes shipping where the shop does');
});

test("an international shop's rates estimate duties and taxes that its prices leave out", () => {
  const shops = { far: { name: 'Far', international: true, tax: 'home', duty: 0.15 } };
  // Entered amounts win; missing ones come from the rates: 100 + 15 duty + 10 tax.
  const r = plan(settings, shops, project(['far'], [part('e', { far: { price: 100 } }), part('k', { far: { price: 100, duties: 0, taxes: 0 } })]));
  assert.deepEqual(picks(r), ['e far 125', 'k far 100']);
  assert.deepEqual(totals(r), ['far 200+10+15+0=225']);
  const service = { ...settings, kinds: [{ id: 'service', name: 'Service', taxed: false }] };
  assert.deepEqual(picks(plan(service, shops, project(['far'], [part('s', { far: { price: 100 } }, { kind: 'service' })]))), ['s far 115'], 'an untaxed kind pays duty but no tax');
  assert.deepEqual(picks(plan(settings, { far: { name: 'Far', international: true } }, project(['far'], [part('e', { far: { price: 100 } })]))), ['e far 100'], 'with no rates set, an international shop adds nothing, as before');
});

test('kinds, offers and shop tax rules are checked against settings', () => {
  assert.deepEqual(
    check('settings', { currency: 'USD', homeTaxRate: 0.1, kinds: [{ id: 'service', name: 'Service', taxed: 'no' }, { id: 'service', name: '' }], defaultKind: 'fee', taxShipping: 1 }).map((i) => i.field),
    ['kinds[0].taxed', 'kinds[1].id', 'kinds[1].name', 'kinds[1].taxed', 'defaultKind', 'taxShipping'],
  );
  const kinds = { ...settings, kinds: [{ id: 'service', name: 'Service', taxed: false }] };
  assert.deepEqual(
    check('shops', { a: { name: 'A', tax: 0.1, duty: 0.1, taxed: { service: true, fee: 'x' }, offers: ['part', 'rental'], taxShipping: 'yes' }, b: { name: 'B', international: true, tax: 'home', duty: 2, offers: [] } }, { settings: kinds }).map((i) => `${i.level} ${i.field}`),
    ['error a.taxShipping', 'warning a.duty', 'error a.taxed.fee', 'error a.taxed.fee', 'error a.offers[1]', 'error b.duty', 'error b.offers'],
  );
  assert.deepEqual(check('project', project(['a'], [part('x', {}, { kind: 'service' }), part('y', {}, { kind: 'fee' })]), { shops: { a: { name: 'A' } }, settings: kinds }).map((i) => i.field), ['sections[0].parts[1].kind']);
});

test('a price may say the day it was last seen, as a date', () => {
  const shops = { a: { name: 'A', tax: 0 } };
  const project = (seen) => ({ name: 'P', added: '2026-12-11', shops: ['a'], sections: [{ name: 'S', parts: [{ id: 'x', name: 'X', qty: 1, prices: { a: { price: 1, seen } } }] }] });
  assert.deepEqual(check('project', project('2026-12-11'), { shops }), []);
  assert.deepEqual(check('project', project('last week'), { shops }).map((i) => [i.level, i.field]), [['error', 'sections[0].parts[0].prices.a.seen']]);
  assert.deepEqual([undefined, 0, 30].map((staleDays) => check('settings', { currency: 'USD', homeTaxRate: 0.09, staleDays }).length), [0, 0, 0]);
  assert.deepEqual(check('settings', { currency: 'USD', homeTaxRate: 0.09, term: 'Item', sectionTerm: '' }).map((i) => `${i.field}: ${i.message}`), ['sectionTerm: must be a word of up to 30 characters, such as Room']);
  assert.deepEqual(check('settings', { currency: 'USD', homeTaxRate: 0.09, staleDays: 1.5 }).map((i) => i.field), ['staleDays']);
  // A shop's own number of days wins, including 0 for never; otherwise the app's, then 90.
  assert.deepEqual([[{}, {}], [{ staleDays: 60 }, {}], [{ staleDays: 60 }, { staleDays: 14 }], [{ staleDays: 60 }, { staleDays: 0 }]].map(([settings, shop]) => staleDays(settings, shop)), [90, 60, 14, 0]);
  assert.deepEqual(check('shops', { a: { name: 'A', tax: 0, staleDays: -1 } }).map((i) => i.field), ['a.staleDays']);
});

test('one order can cover parts in several projects, and each project counts its share', () => {
  const orders = {
    big: { shop: 'a', date: '2026-12-01', items: [{ project: 't/one', part: 'x', qty: 1, price: 30 }, { project: 't/two', part: 'y', qty: 2, price: 5 }], shipping: 8, tax: 4, fees: 0, total: 52 },
    solo: { shop: 'a', date: '2026-12-02', items: [{ project: 't/two', part: 'z', qty: 1, price: 9 }], total: 10 },
  };
  const one = projectOrders(orders, 't/one');
  const two = projectOrders(orders, 't/two');
  // $40 of items and $12 more: t/one has $30 of them, so it takes three quarters of the $12.
  assert.deepEqual(one.map((o) => [o.id, o.items.map((i) => i.part), o.spent, o.shared]), [['big', ['x'], 39, true]]);
  assert.deepEqual(two.map((o) => [o.id, o.spent, o.shared]), [['big', 13, true], ['solo', 10, false]]);
  assert.equal(plan(settings, { a: { name: 'A', tax: 0 } }, project(['a'], [part('y', {}), part('z', {})]), two).spent, 23);
  assert.deepEqual(projectOrders(orders, 't/three'), []);
});

test('orders.json is checked against the shops and the projects its items name', () => {
  const shops = { a: { name: 'A', tax: 0 } };
  const projects = new Map([['t/p', new Set(['x'])]]);
  const orders = {
    ok: { shop: 'a', date: '2026-12-01', items: [{ project: 't/p', part: 'x', qty: 1, price: 2, expected: '2026-12-09', received: '2026-12-07' }] },
    'Bad Id': { shop: 'zz', date: 'today', expected: 'soon', received: 'yes', items: [{ project: 'nowhere', part: 'x', qty: 0, price: 2, expected: 'soon', received: 1 }] },
    lost: { shop: 'a', date: '2026-12-01', items: [{ project: 't/gone', part: 'x', qty: 1, price: 2 }, { project: 't/p', part: 'gone', qty: 1, price: 2 }] },
  };
  assert.deepEqual(check('orders', orders, { shops, projects }).map((i) => `${i.level} ${i.field}`), [
    'error Bad Id',
    'error Bad Id.shop',
    'error Bad Id.date',
    'warning Bad Id.expected',
    'warning Bad Id.received',
    'error Bad Id.items[0].project',
    'error Bad Id.items[0].qty',
    'error Bad Id.items[0].expected',
    'error Bad Id.items[0].received',
    'warning lost.items[0].project',
    'warning lost.items[1].part',
  ]);
});

test('opening the app moves orders an older Partfolio kept in project files into orders.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'partfolio-upgrade-'));
  const store = createStore(dir);
  store.init();
  store.write('shops', [], { a: { name: 'A', tax: 0 } }, store.read('shops').version);
  store.write('group', ['t'], { name: 'T' }, null);
  const old = (name, orderId) => ({ name, shops: ['a'], sections: [{ name: 'S', parts: [part('x', { a: { price: 2 } })] }], orders: [{ id: orderId, shop: 'a', date: '2026-12-01', items: [{ part: 'x', qty: 1, price: 2 }], total: 2 }] });
  // Each project numbered its own orders, so two can share an id.
  for (const p of ['one', 'two']) {
    mkdirSync(join(dir, 't', p), { recursive: true });
    writeFileSync(join(dir, 't', p, 'project.json'), JSON.stringify(old(p, 'o1')));
  }
  assert.equal(store.loadAll().issues.filter((i) => i.field === 'orders').length, 2, 'validate says the old orders need moving');
  assert.equal(Object.keys(store.loadAll().orders).length, 2, 'and still counts them until then');
  assert.deepEqual(store.upgrade(), ['t/one', 't/two']);
  const orders = store.read('orders').data;
  assert.equal(Object.keys(orders).length, 2, 'both orders are kept');
  assert.ok(orders.o1, 'the first keeps its id');
  assert.deepEqual(Object.values(orders).map((o) => o.items[0].project).sort(), ['t/one', 't/two'], 'each item names its project');
  assert.equal(store.read('project', 't', 'one').data.orders, undefined, 'the project files no longer hold orders');
  assert.deepEqual(store.upgrade(), [], 'running it again changes nothing');
  assert.deepEqual(store.loadAll().issues, []);
  rmSync(dir, { recursive: true, force: true });
});

test('an ordered part is ordered, late or received, and an order can come in parts', () => {
  const order = { shop: 'a', date: '2026-12-01', items: [{ part: 'x', qty: 1, price: 1, expected: '2026-12-10' }, { part: 'y', qty: 1, price: 1, expected: '2026-12-10' }] };
  const ordered = (o) => new Map(o.items.map((i) => [i.part, o]));
  assert.deepEqual(delivery({ id: 'x' }, ordered(order), '2026-12-09'), { state: 'ordered', date: '2026-12-10' });
  assert.deepEqual(delivery({ id: 'x' }, ordered(order), '2026-12-11'), { state: 'late', date: '2026-12-10' });
  const apart = { ...order, items: [order.items[0], { ...order.items[1], expected: '2026-12-20' }] };
  assert.deepEqual(delivery({ id: 'y' }, ordered(apart), '2026-12-11'), { state: 'ordered', date: '2026-12-20' }, 'each line has its own date');
  assert.deepEqual(orderDelivery(apart, '2026-12-11'), { state: 'late', date: '2026-12-20' }, 'an order is due when its last part is, and late when any part is');
  assert.equal(delivery({ id: 'z' }, ordered(order), '2026-12-11'), null, 'a part not ordered has no delivery');
  assert.deepEqual(orderDelivery(order, '2026-12-11'), { state: 'late', date: '2026-12-10' });
  const whole = { ...order, items: order.items.map((i) => ({ ...i, received: '2026-12-12' })) };
  assert.deepEqual(delivery({ id: 'y' }, ordered(whole), '2026-12-20'), { state: 'received', date: '2026-12-12' });
  assert.deepEqual(orderDelivery(whole, '2026-12-20'), { state: 'received', date: '2026-12-12' });
  const parts = { ...order, items: [{ ...order.items[0], received: '2026-12-08' }, order.items[1]] };
  assert.equal(receivedOn(parts, 'x'), '2026-12-08');
  assert.deepEqual(orderDelivery(parts, '2026-12-09'), { state: 'partly', count: 1, of: 2, date: '2026-12-10', late: false });
  assert.deepEqual(orderDelivery({ ...parts, items: [parts.items[0], { ...order.items[1], received: '2026-12-11' }] }, '2026-12-20'), { state: 'received', date: '2026-12-11' }, 'the last day a part came');
});

test('Expected By and received dates move from parts and whole orders onto order items', () => {
  const projects = new Map([['t/p', { sections: [{ name: 'S', parts: [{ id: 'x', expected: '2026-12-20' }, { id: 'y' }, { id: 'z', expected: '2026-12-25' }] }] }]]);
  const orders = { o: { shop: 'a', date: '2026-12-01', expected: '2026-12-10', received: '2026-12-12', items: [{ project: 't/p', part: 'x', received: '2026-12-11' }, { project: 't/p', part: 'y' }] } };
  assert.deepEqual(moveDates(orders, projects), { projects: ['t/p'], orders: true });
  assert.deepEqual(orders.o.items.map((i) => i.expected), ['2026-12-20', '2026-12-10'], "a part's own date wins over the order's");
  assert.equal(orders.o.expected, undefined);
  assert.deepEqual(orders.o.items.map((i) => i.received), ['2026-12-11', '2026-12-12'], "each part gets the order's received date unless it has its own");
  assert.equal(orders.o.received, undefined, 'and the order has none of its own');
  assert.deepEqual(allParts(projects.get('t/p')).map((p) => p.expected), [undefined, undefined, undefined], 'a part not ordered loses its date');
  assert.deepEqual(moveDates(orders, projects), { projects: [], orders: false }, 'running it again changes nothing');
});

test('a listing arrives the days its shop says after the order', () => {
  assert.equal(arrivesBy({ price: 1, days: 3 }, '2026-12-30'), '2027-01-02');
  assert.equal(arrivesBy({ price: 1, days: 0 }, '2026-12-30'), '2026-12-30');
  assert.equal(arrivesBy({ price: 1 }, '2026-12-30'), undefined);
});

test("a project's word for its rows takes its English plural, irregular ones included", () => {
  const person = termOf({ term: 'Person' });
  assert.deepEqual([person.many, person.words, person.count(1), person.count(3), person.a], ['People', 'people', '1 person', '3 people', 'a person']);
  assert.deepEqual(['Battery', 'Shelf', 'Box', 'Gift idea'].map((w) => termOf({ term: w }).many), ['Batteries', 'Shelves', 'Boxes', 'Gift ideas']);
  assert.deepEqual([plural(1, 'tax rate'), plural(2, 'tax rate')], ['1 tax rate', '2 tax rates']);
});

test('a day next to today reads as yesterday, today or tomorrow', () => {
  const now = '2026-12-17';
  assert.deepEqual(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'].map((d) => day(d, now)), ['Dec 15, 2026', 'yesterday', 'today', 'tomorrow', 'Dec 19, 2026']);
  assert.deepEqual([Day('2026-12-17', now), Day('2026-12-01', now)], ['Today', 'Dec 1, 2026']);
  assert.deepEqual([onDay('2026-12-16', now), onDay('2026-12-01', now)], ['yesterday', 'on Dec 1, 2026']);
  assert.equal(day('', now), '');
});

test('a span of days shares what its ends share', () => {
  assert.equal(dayRange('2026-12-12', '2026-12-12'), 'Dec 12, 2026');
  assert.equal(dayRange('2026-12-12', '2026-12-13'), 'Dec 12 – 13, 2026');
  assert.equal(dayRange('2026-11-28', '2026-12-03'), 'Nov 28 – Dec 3, 2026');
  assert.equal(dayRange('2026-12-30', '2027-01-02'), 'Dec 30, 2026 – Jan 2, 2027');
});

test('an order may say when it was entered', () => {
  const shops = { a: { name: 'A', tax: 0 } };
  const order = (created) => ({ o1: { shop: 'a', date: '2026-12-10', created, items: [] } });
  assert.deepEqual(check('orders', order('2026-12-10T15:04:05.000Z'), { shops }).filter((i) => i.field === 'o1.created'), []);
  assert.equal(check('orders', order('soon'), { shops }).find((i) => i.field === 'o1.created')?.message, 'must be a time like 2026-12-10T15:04:05Z');
});

test('parts due today or late show to check in, and checking them in records the day', () => {
  const item = (part, expected, more) => ({ project: 'g/p', part, qty: 1, price: 1, expected, ...more });
  const orders = {
    o1: { shop: 'rockauto', date: '2026-12-01', items: [item('a', '2026-12-13'), item('b', '2026-12-14'), item('c', '2026-12-13', { received: '2026-12-12' })] },
    o2: { shop: 'valley', date: '2026-12-01', items: [item('d', '2026-12-11'), item('e')] },
    o3: { shop: 'amazon', date: '2026-12-01', items: [item('f', '2026-12-09', { received: '2026-12-10' })] },
    o4: { shop: 'zoro', date: '2026-12-01', items: [item('g', '2026-12-13'), item('h', '2026-12-12')] },
  };
  assert.deepEqual(
    arrivals(orders, '2026-12-13').map((d) => [d.id, d.item.part, d.late]),
    [['o2', 'd', true], ['o4', 'g', false], ['o4', 'h', true], ['o1', 'a', false]],
    'late orders first, each order kept together, then by shop',
  );
  assert.deepEqual(
    onTheWay({ ...orders, o5: { shop: 'amazon', date: '2026-12-01', items: [item('i', '2026-12-20'), item('j', '2026-12-15')] } }, '2026-12-13').map((d) => [d.id, d.item.part]),
    [['o1', 'b'], ['o5', 'i'], ['o5', 'j'], ['o2', 'e']],
    'parts due later, for ones that come early: by the first day each order should come, undated last',
  );

  const both = { shop: 'x', date: '2026-12-01', items: [item('a', '2026-12-11'), { ...item('b', '2026-12-11'), project: 'g/q' }] };
  const one = checkIn(both, [{ project: 'g/p', part: 'a' }], '2026-12-12');
  assert.deepEqual(one.items.map((i) => i.received), ['2026-12-12', undefined], 'only the part checked in');
  assert.equal(both.items[0].received, undefined, 'the order given is left alone');
  const all = checkIn(one, [{ project: 'g/q', part: 'b' }], '2026-12-12');
  assert.deepEqual([all.received, ...all.items.map((i) => i.received)], [undefined, '2026-12-12', '2026-12-12'], 'every part keeps its own date, even when they all came the same day');
});
