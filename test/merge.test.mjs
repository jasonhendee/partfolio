import { test } from 'node:test';
import assert from 'node:assert/strict';
import { merge, mergeText } from '../lib/merge.mjs';
import { check } from '../lib/partfolio.mjs';

const part = (id, extra) => ({ id, name: id.toUpperCase(), qty: 1, prices: {}, ...extra });
const project = (parts, extra) => ({ name: 'P', shops: ['a', 'b'], sections: [{ name: 'S', parts }], ...extra });

test('edits to different fields on two devices both survive', () => {
  const base = project([part('x'), part('y')]);
  const mine = project([part('x', { qty: 3 }), part('y')]);
  const theirs = project([part('x', { prices: { a: { price: 5 } } }), part('y', { name: 'Why' })]);
  assert.deepEqual(merge(base, mine, theirs), project([part('x', { qty: 3, prices: { a: { price: 5 } } }), part('y', { name: 'Why' })]));
});

test('when both change the same field, the newer edit wins', () => {
  const base = project([part('x')]);
  const mine = project([part('x', { qty: 3 })]);
  const theirs = project([part('x', { qty: 7 })]);
  assert.equal(merge(base, mine, theirs, 'mine').sections[0].parts[0].qty, 3);
  assert.equal(merge(base, mine, theirs, 'theirs').sections[0].parts[0].qty, 7);
});

test('parts added on each side are both kept, near where they were added', () => {
  const base = project([part('x'), part('z')]);
  const mine = project([part('x'), part('m'), part('z')]);
  const theirs = project([part('x'), part('z'), part('t')]);
  assert.deepEqual(merge(base, mine, theirs).sections[0].parts.map((p) => p.id), ['x', 'm', 'z', 't']);
});

test('a part removed on one side goes, unless the other side changed it', () => {
  const base = project([part('x'), part('y')]);
  assert.deepEqual(merge(base, project([part('x')]), project([part('x', { qty: 2 }), part('y')])).sections[0].parts.map((p) => p.id), ['x']);
  assert.deepEqual(merge(base, project([part('x')]), project([part('x'), part('y', { qty: 2 })])).sections[0].parts.map((p) => p.id), ['x', 'y']);
});

test('a moved part and an edit to it on the other side both hold', () => {
  const base = project([part('x'), part('y')]);
  const mine = project([part('y'), part('x')]);
  const theirs = project([part('x', { qty: 4 }), part('y')]);
  const merged = merge(base, mine, theirs).sections[0].parts;
  assert.deepEqual(merged.map((p) => [p.id, p.qty]), [['y', 1], ['x', 4]]);
});

test('shops added and removed on each side combine', () => {
  const merged = merge(project([]), project([], { shops: ['a', 'b', 'c'] }), project([], { shops: ['b', 'd'] }));
  assert.deepEqual(merged.shops, ['b', 'c', 'd']);
});

test('orders recorded on two devices are both kept', () => {
  const base = { o1: { shop: 'a' } };
  assert.deepEqual(merge(base, { ...base, o2: { shop: 'b' } }, { ...base, o3: { shop: 'c' } }), { o1: { shop: 'a' }, o2: { shop: 'b' }, o3: { shop: 'c' } });
});

test('a merged project is still a valid project', () => {
  const base = project([part('x')]);
  const text = mergeText('t/p/project.json', JSON.stringify(base), JSON.stringify(project([part('x'), part('m')])), JSON.stringify(project([part('x'), part('t')])));
  const shops = { a: { name: 'A', tax: 0 }, b: { name: 'B', tax: 0 } };
  assert.deepEqual(check('project', JSON.parse(text), { shops, settings: {} }), []);
  assert.ok(text.endsWith('}\n'), 'written the way the app writes files');
});

test('text merges when both sides only added to the end, and gives up otherwise', () => {
  const base = '# Journal\n';
  assert.equal(mergeText('j.md', base, `${base}\n## mine\n`, `${base}\n## theirs\n`), '# Journal\n## theirs\n\n## mine\n');
  assert.equal(mergeText('j.md', base, 'rewritten\n', `${base}more\n`), null);
  assert.equal(mergeText('p.json', '{}', '{', '{"a":1}'), null, 'a file that is not JSON can not be merged');
});
