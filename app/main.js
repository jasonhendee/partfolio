import { slug } from '../lib/garage.mjs';
import * as api from './api.js';
import { renderGrid } from './grid.js';
import { closePopover, formDialog, h, notify, parseMoney, parseTax, pct, taxText } from './ui.js';

const view = document.getElementById('view');

// Runs an edit and re-renders, showing any error instead of throwing.
export async function act(fn) {
  try {
    await fn();
  } catch (e) {
    notify(e.message);
  }
  await render();
}

export async function render() {
  closePopover();
  const active = document.activeElement;
  const focused = active?.dataset?.key;
  const typed = active?.tagName === 'INPUT' && active.value !== active.defaultValue ? active.value : null;
  const [route, ...ids] = location.hash.replace(/^#\/?/, '').split('/');
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('current', a.getAttribute('href') === `#/${route}`));
  try {
    const page = route === 'p' ? await renderGrid(ids[0], ids[1]) : route === 'vendors' ? await renderVendors() : await renderHome();
    view.replaceChildren(page);
  } catch (e) {
    view.replaceChildren(h('p', { class: 'error' }, e.message));
  }
  const again = focused && view.querySelector(`[data-key="${CSS.escape(focused)}"]`);
  if (!again) return;
  if (typed != null) again.value = typed;
  again.focus();
}

export const vendorFields = (vendor = {}) => [
  { name: 'name', label: 'Name', value: vendor.name, required: true },
  { name: 'tax', label: 'Sales tax: home, a rate like 8%, or blank if unknown', value: taxText(vendor.tax) },
  { name: 'shipping', label: 'Shipping per order', value: vendor.shipping, money: true },
  { name: 'freeShippingOver', label: 'Free shipping over', value: vendor.freeShippingOver, money: true },
];

// Adds a vendor from dialog values. Returns its id.
export async function createVendor(values) {
  const vendors = await api.load('vendors');
  let id = slug(values.name) || 'vendor';
  for (let n = 2; vendors[id]; n++) id = `${slug(values.name)}-${n}`;
  const vendor = { name: values.name.trim(), tax: parseTax(values.tax), shipping: parseMoney(values.shipping), freeShippingOver: parseMoney(values.freeShippingOver) };
  await api.edit('vendors', (all) => {
    all[id] = JSON.parse(JSON.stringify(vendor));
  });
  return id;
}

async function renderHome() {
  const things = await api.load('list');
  const newThing = () =>
    act(async () => {
      const v = await formDialog({ title: 'New thing', submit: 'Create', fields: [{ name: 'name', label: 'Name, such as "Pickup truck" or "Go-kart"', required: true }] });
      if (!v) return;
      const id = slug(v.name);
      if (!id || things.some((t) => t.id === id)) throw new Error(`Pick another name; "${v.name}" is taken or empty.`);
      await api.edit(`things/${id}`, () => ({ name: v.name.trim() }));
    });
  const newProject = (thing) =>
    act(async () => {
      const v = await formDialog({ title: `New project for ${thing.name}`, submit: 'Create', fields: [{ name: 'name', label: 'Name, such as "Front brakes"', required: true }] });
      if (!v) return;
      const id = slug(v.name);
      if (!id || thing.projects.some((p) => p.id === id)) throw new Error(`Pick another name; "${v.name}" is taken or empty.`);
      await api.edit(`projects/${thing.id}/${id}`, () => ({ name: v.name.trim(), vendors: [], sections: [{ name: 'Parts', parts: [] }] }));
      location.hash = `#/p/${thing.id}/${id}`;
    });
  return h(
    'div',
    { class: 'home' },
    h('div', { class: 'title-row' }, h('h1', null, 'Your garage'), h('button', { class: 'primary', onclick: newThing }, 'New thing')),
    things.length ? null : h('p', { class: 'muted' }, 'Add a thing with parts, such as a truck, a mower or a 3D printer. Then add a project to it.'),
    things.map((thing) =>
      h(
        'section',
        { class: 'card' },
        h('h2', null, thing.name),
        h('ul', null, thing.projects.map((p) => h('li', null, h('a', { href: `#/p/${thing.id}/${p.id}` }, p.name)))),
        h('button', { onclick: () => newProject(thing) }, 'New project'),
      ),
    ),
  );
}

async function renderVendors() {
  const [garage, vendors] = await Promise.all([api.load('garage'), api.load('vendors')]);
  const save = (id, key, parse) => (e) =>
    act(() =>
      api.edit('vendors', (all) => {
        const value = parse(e.target.value);
        if (value === undefined || value === '') delete all[id][key];
        else all[id][key] = value;
      }),
    );
  const text = (s) => s.trim();
  const cell = (id, key, value, parse, cls) => h('td', null, h('input', { class: cls, value: value ?? '', 'aria-label': `${vendors[id].name} ${key}`, onchange: save(id, key, parse) }));
  const add = () =>
    act(async () => {
      const v = await formDialog({ title: 'New vendor', submit: 'Add', fields: vendorFields() });
      if (v) await createVendor(v);
    });
  return h(
    'div',
    { class: 'vendors-page' },
    h('div', { class: 'title-row' }, h('h1', null, 'Vendors'), h('button', { class: 'primary', onclick: add }, 'New vendor')),
    h(
      'label',
      { class: 'inline-field' },
      'Home sales tax rate (where orders are delivered) ',
      h('input', {
        class: 'num',
        value: pct(garage.homeTaxRate ?? 0),
        'aria-label': 'Home tax rate',
        onchange: (e) =>
          act(() =>
            api.edit('garage', (g) => {
              const r = parseTax(e.target.value);
              if (typeof r !== 'number') throw new Error('Enter a rate such as 9.1%.');
              g.homeTaxRate = r;
            }),
          ),
      }),
    ),
    h(
      'table',
      { class: 'sheet' },
      h('thead', null, h('tr', null, ['Name', 'Website', 'Tax', 'Shipping', 'Free over', 'Notes'].map((t) => h('th', null, t)))),
      h(
        'tbody',
        null,
        Object.entries(vendors).map(([id, v]) =>
          h(
            'tr',
            { dataset: { vendor: id } },
            cell(id, 'name', v.name, text),
            cell(id, 'url', v.url, text),
            cell(id, 'tax', taxText(v.tax), parseTax, 'num'),
            cell(id, 'shipping', v.shipping, parseMoney, 'num'),
            cell(id, 'freeShippingOver', v.freeShippingOver, parseMoney, 'num'),
            cell(id, 'notes', v.notes, text),
          ),
        ),
      ),
    ),
    h('p', { class: 'muted' }, 'Tax: "home" for stores that charge your home rate (most online stores), a rate such as 8% for local pickup, 0% for none. Blank means unknown; plans then estimate at the home rate.'),
  );
}

window.addEventListener('hashchange', render);
window.addEventListener('focus', async () => {
  if (document.querySelector('dialog[open]')) return;
  if (await api.refresh()) render();
});
render();
