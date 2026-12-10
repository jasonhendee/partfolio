import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check, plan } from '../lib/garage.mjs';
import { Conflict, Invalid, createStore } from '../lib/store.mjs';

const garage = { currency: 'USD', homeTaxRate: 0.1 };

const part = (id, prices, extra = {}) => ({ id, name: `Part ${id}`, qty: 1, prices, ...extra });
const project = (vendors, parts, extra = {}) => ({ name: 'Test', vendors, sections: [{ name: 'Parts', parts }], ...extra });
const summary = (result) => ({
  carts: result.carts.map((c) => [c.vendor, c.items.map((i) => i.part).join(','), c.subtotal, c.tax, c.fees, c.shipping, c.total]),
  remaining: result.remaining,
});

test('tax follows the vendor a part is assigned to, and per-item fees count per unit', () => {
  const vendors = { rock: { name: 'Rock', tax: 'home' }, japan: { name: 'Japan', tax: 0 } };
  const parts = [part('a', { rock: { price: 100 }, japan: { price: 95, fees: 3 } }, { qty: 2 })];
  assert.deepEqual(summary(plan(garage, vendors, project(['rock', 'japan'], parts))), {
    carts: [['japan', 'a', 190, 0, 6, 0, 196]],
    remaining: 196,
  });
  parts[0].pin = 'rock';
  assert.deepEqual(summary(plan(garage, vendors, project(['rock', 'japan'], parts))), {
    carts: [['rock', 'a', 200, 20, 0, 0, 220]],
    remaining: 220,
  });
});

test('a free shipping threshold changes the chosen split', () => {
  const vendors = (over) => ({ amazon: { name: 'Amazon', tax: 0, shipping: 6, freeShippingOver: over }, local: { name: 'Local', tax: 0, shipping: 0 } });
  const parts = [part('a', { amazon: { price: 20 }, local: { price: 21 } }), part('b', { amazon: { price: 10 }, local: { price: 10.5 } })];
  assert.deepEqual(summary(plan(garage, vendors(25), project(['amazon', 'local'], parts))), {
    carts: [['amazon', 'a,b', 30, 0, 0, 0, 30]],
    remaining: 30,
  });
  assert.deepEqual(summary(plan(garage, vendors(50), project(['amazon', 'local'], parts))), {
    carts: [['local', 'a,b', 31.5, 0, 0, 0, 31.5]],
    remaining: 31.5,
  });
});

test('a pin forces a part to its vendor even when another is cheaper', () => {
  const vendors = { a: { name: 'A', tax: 0 }, b: { name: 'B', tax: 0.08 } };
  const result = plan(garage, vendors, project(['a', 'b'], [part('x', { a: { price: 10 }, b: { price: 40 } }, { pin: 'b' }), part('y', { a: { price: 5 }, b: { price: 6 } })]));
  assert.deepEqual(result.assignments, { y: 'a', x: 'b' });
  assert.equal(result.remaining, 48.2);
});

test('parked and ordered parts leave the plan, and orders count as spent', () => {
  const vendors = { a: { name: 'A', tax: 0, shipping: 5 } };
  const parts = [part('x', { a: { price: 10 } }), part('kit', { a: { price: 99 } }, { parked: true }), part('done', { a: { price: 7 } })];
  const orders = [{ id: 'o1', vendor: 'a', date: '2026-12-01', items: [{ part: 'done', qty: 1, price: 7 }], shipping: 5, tax: 0, fees: 0, total: 12 }];
  const result = plan(garage, vendors, project(['a'], parts, { orders }));
  assert.deepEqual(summary(result), { carts: [['a', 'x', 10, 0, 0, 5, 15]], remaining: 15 });
  assert.equal(result.spent, 12);
});

test('parts with no price, or pinned to a vendor without one, are reported and left out', () => {
  const vendors = { a: { name: 'A', tax: 0 }, b: { name: 'B', tax: 0 } };
  const parts = [part('x', { a: { price: 10 } }), part('none', {}), part('pinned', { a: { price: 3 } }, { pin: 'b', name: 'Pinned part' })];
  const result = plan(garage, vendors, project(['a', 'b'], parts));
  assert.deepEqual(result.unpriced, ['none', 'pinned']);
  assert.equal(result.remaining, 10);
  assert.deepEqual(result.warnings, ['"Pinned part" is pinned to B, which has no price for it.', 'No price yet for Part none, Pinned part. Not counted in the total.']);
});

test('real cart totals replace estimates only while the cart is unchanged', () => {
  const vendors = { japan: { name: 'Japan', tax: 0, shipping: 35 } };
  const parts = [part('d', { japan: { price: 64.1, fees: 6.5 } }, { qty: 2 })];
  const carts = { japan: { items: { d: 2 }, shipping: 38.5, tax: 0, fees: 14.1, asOf: '2026-12-10' } };
  const used = plan(garage, vendors, project(['japan'], parts, { carts }));
  assert.deepEqual(summary(used), { carts: [['japan', 'd', 128.2, 0, 14.1, 38.5, 180.8]], remaining: 180.8 });
  assert.equal(used.carts[0].cartOverride, 'used');

  parts[0].qty = 3;
  const stale = plan(garage, vendors, project(['japan'], parts, { carts }));
  assert.deepEqual(summary(stale), { carts: [['japan', 'd', 192.3, 0, 19.5, 35, 246.8]], remaining: 246.8 });
  assert.equal(stale.carts[0].cartOverride, 'stale');
  assert.deepEqual(stale.warnings, ['Japan: cart totals from 2026-12-10 are stale because the cart changed. Using estimates.']);
});

test('a tie goes to the plan with fewer vendors', () => {
  const vendors = { a: { name: 'A', tax: 0 }, b: { name: 'B', tax: 0 }, c: { name: 'C', tax: 0 } };
  const parts = [part('x', { a: { price: 10 }, b: { price: 99 }, c: { price: 10 } }), part('y', { a: { price: 99 }, b: { price: 10 }, c: { price: 10 } })];
  assert.deepEqual(summary(plan(garage, vendors, project(['a', 'b', 'c'], parts))), { carts: [['c', 'x,y', 20, 0, 0, 0, 20]], remaining: 20 });
});

test('a vendor with no tax rate is estimated at the home rate with a warning', () => {
  const vendors = { a: { name: 'A' } };
  const result = plan(garage, vendors, project(['a'], [part('x', { a: { price: 50 } })]));
  assert.equal(result.carts[0].tax, 5);
  assert.deepEqual(result.warnings, ['A: tax rate unknown, estimated at the home rate.']);
});

test('the CLI plan of the example garage', () => {
  const out = JSON.parse(execFileSync('node', ['bin/garage.mjs', 'plan', 'tacoma/front-end-refresh', '--data', 'example', '--json'], { encoding: 'utf8' }));
  assert.deepEqual(
    out.carts.map((c) => [c.vendor, c.total, c.cartOverride]),
    [['rockauto', 106.65, null], ['amazon', 20.69, null], ['valley-toyota', 48.17, null], ['amayama', 265.9, 'used']],
  );
  assert.deepEqual([out.remaining, out.spent, out.unpriced], [441.41, 19.26, ['g7w1']]);
});

test('validation reports bad files by field', () => {
  const vendors = { a: { name: 'A', tax: 0 } };
  const bad = {
    name: '',
    vendors: ['a', 'zz'],
    sections: [{ name: 'S', parts: [
      { id: 'x', name: 'X', qty: 1.5, pin: 'q', prices: { a: { price: -1 } } },
      { id: 'x', name: 'Y', qty: 1 },
    ] }],
    carts: { a: { items: { x: 0 } } },
    orders: [{ id: 'o', vendor: 'a', date: 'today', items: [{ part: 'gone', qty: 1, price: 2 }] }],
  };
  assert.deepEqual(
    check('project', bad, { file: 's/p/project.json', vendors }).map((i) => `${i.level} ${i.field}: ${i.message}`),
    [
      'error name: is required',
      'error vendors[1]: "zz" is not in vendors.json',
      'error sections[0].parts[0].qty: must be a whole number of 0 or more',
      'error sections[0].parts[0].pin: "q" is not one of this project\'s vendors',
      'error sections[0].parts[0].prices.a.price: must be a number of 0 or more',
      'error sections[0].parts[1].id: "x" is used by another part',
      'error carts.a.items.x: must be a whole number of 1 or more',
      'error orders[0].date: must be a date like 2026-12-10',
      'warning orders[0].items[0].part: "gone" is not a part in this project',
    ],
  );
  assert.deepEqual(
    check('vendors', { 'Bad Id': { name: 'X', tax: 2 }, ok: { name: 'Ok' } }).map((i) => `${i.level} ${i.field}`),
    ['error Bad Id', 'error Bad Id.tax', 'warning ok.tax'],
  );
  assert.deepEqual(check('garage', { currency: 'usd', homeTaxRate: 9 }).map((i) => i.field), ['currency', 'homeTaxRate']);
  assert.deepEqual(check('subject', { name: 'Kart', notes: 5 }).map((i) => i.field), ['notes']);
});

test('the store refuses stale writes, invalid records and names outside the garage', () => {
  const dir = mkdtempSync(join(tmpdir(), 'garage-test-'));
  const store = createStore(dir);
  assert.deepEqual(store.init({ tax: 0.05 }).slice(0, 2), ['garage.json', 'vendors.json']);
  const { version } = store.read('vendors');
  store.write('vendors', [], { a: { name: 'A', tax: 0 } }, version);
  assert.throws(() => store.write('vendors', [], {}, version), (e) => e instanceof Conflict && e.current.data.a.name === 'A');
  assert.throws(() => store.write('thing', ['kart'], { name: '' }, null), (e) => e instanceof Invalid && e.errors[0].field === 'name');
  assert.throws(() => store.read('thing', '..'), RangeError);
  store.write('thing', ['kart'], { name: 'Go-kart' }, null);
  store.write('project', ['kart', 'brakes'], { name: 'Brakes', vendors: ['a'], sections: [] }, null);
  assert.deepEqual(store.list(), [{ id: 'kart', name: 'Go-kart', projects: [{ id: 'brakes', name: 'Brakes' }] }]);
  assert.equal(readFileSync(join(dir, 'kart/subject.json'), 'utf8'), '{\n  "name": "Go-kart"\n}\n');
  rmSync(dir, { recursive: true });
});

test('validate prints each problem and exits 1 on errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'garage-test-'));
  writeFileSync(join(dir, 'garage.json'), '{"currency":"USD","homeTaxRate":0.1}');
  writeFileSync(join(dir, 'vendors.json'), '{"a":{"name":"A","tax":"lots"}}');
  const r = spawnSync('node', ['bin/garage.mjs', 'validate', '--data', dir], { encoding: 'utf8' });
  rmSync(dir, { recursive: true });
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'Error: vendors.json a.tax: must be "home" or a number from 0 to 1\n1 error(s).\n');
});
