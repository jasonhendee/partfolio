// The project grid: parts down, vendors across, the buy plan highlighted and totalled underneath.
import { allParts, newId, orderedParts, plan, round } from '../lib/garage.mjs';
import * as api from './api.js';
import { act, createVendor, render, vendorFields } from './main.js';
import { formDialog, h, money, num, parseMoney, popover, taxLabel, today } from './ui.js';

const PIN = '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path fill="currentColor" d="M10 1l5 5-2 1-3 3 .5 3.5L9 15l-3-3-4 4-1-1 4-4-3-3 1.5-1.5L7 7l3-3z"/></svg>';
const LINK = '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" d="M9 2h5v5M14 2L7 9M12 10v4H2V4h4"/></svg>';
const icon = (svg, cls) => {
  const s = h('span', { class: `icon ${cls}` });
  s.innerHTML = svg;
  return s;
};

export async function renderGrid(thingId, projectId) {
  const path = `projects/${thingId}/${projectId}`;
  const [garage, vendors, project, thing] = await Promise.all([api.load('garage'), api.load('vendors'), api.load(path), api.load(`things/${thingId}`)]);
  if (!project) throw new Error('This project does not exist.');
  const edit = (change) => act(() => api.edit(path, change));
  const result = plan(garage, vendors, project);
  const ordered = orderedParts(project);
  const cartOf = Object.fromEntries(result.carts.map((c) => [c.vendor, c]));
  const columns = project.vendors.filter((v) => vendors[v]);
  const currency = garage.currency;
  const findPart = (p, id) => allParts(p).find((x) => x.id === id);

  // Spreadsheet keys: arrows move between rows in the same column, Enter commits and moves down.
  function onKey(e) {
    const el = e.target;
    const col = el.dataset?.col;
    if (!col) return;
    const move = (dir) => {
      const same = [...document.querySelectorAll(`[data-col="${col}"]`)];
      same[same.indexOf(el) + dir]?.focus();
    };
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter' && el.tagName === 'INPUT' && !el.closest('.add-row')) {
      e.preventDefault();
      el.blur();
      move(1);
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && el.tagName === 'BUTTON') {
      const cells = [...el.closest('tr').querySelectorAll('[data-col]')];
      cells[cells.indexOf(el) + (e.key === 'ArrowRight' ? 1 : -1)]?.focus();
    }
  }

  const partInput = (part, key, label, cls) =>
    h('input', {
      class: `cell ${cls ?? ''}`,
      value: part[key] ?? '',
      'aria-label': `${label} of ${part.name}`,
      title: key === 'name' && part.notes ? part.notes : null,
      dataset: { col: key, key: `${part.id}:${key}` },
      onchange: (e) =>
        edit((p) => {
          const target = findPart(p, part.id);
          const raw = e.target.value.trim();
          if (key === 'qty') {
            if (!/^\d+$/.test(raw)) throw new Error('Quantity must be a whole number.');
            target.qty = Number(raw);
          } else if (key === 'name' && !raw) throw new Error('A part needs a name.');
          else if (raw) target[key] = raw;
          else delete target[key];
        }),
    });

  function editPrice(part, vendorId, anchor) {
    const current = part.prices?.[vendorId] ?? {};
    const field = (name, label, value, attrs = {}) => h('label', { class: 'field' }, h('span', null, label), h('input', { name, value: value ?? '', ...attrs }));
    const form = h(
      'form',
      { class: 'price-form', 'aria-label': `Price of ${part.name} at ${vendors[vendorId].name}` },
      field('price', 'Unit price', current.price, { inputmode: 'decimal', autofocus: true }),
      field('fees', 'Fees per unit (duties, import)', current.fees, { inputmode: 'decimal' }),
      field('url', 'Link', current.url, { type: 'url', placeholder: 'https://' }),
      h('div', { class: 'actions' }, h('button', { type: 'button', onclick: () => save(true) }, 'Clear'), h('button', { class: 'primary', type: 'submit' }, 'Save')),
    );
    const save = (clear) => {
      const f = form.elements;
      close();
      anchor.focus();
      edit((p) => {
        const target = findPart(p, part.id);
        target.prices ??= {};
        const price = clear ? undefined : parseMoney(f.price.value);
        if (price === undefined) return void delete target.prices[vendorId];
        const fees = parseMoney(f.fees.value);
        const url = f.url.value.trim();
        target.prices[vendorId] = { price, ...(fees ? { fees } : {}), ...(url ? { url } : {}) };
      });
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      save(false);
    });
    const close = popover(anchor, form);
    form.elements.price.select();
  }

  function rowMenu(part, anchor) {
    const item = (label, fn) => h('button', { type: 'button', role: 'menuitem', onclick: () => (close(), fn()) }, label);
    const change = (fn) => edit((p) => fn(findPart(p, part.id), p));
    const menu = h(
      'div',
      { class: 'menu', role: 'menu' },
      item(part.parked ? 'Unpark (count it)' : 'Park (keep, but leave out of the plan)', () => change((t) => (t.parked ? delete t.parked : (t.parked = true)))),
      h('div', { class: 'menu-label' }, 'Pin to'),
      columns.map((v) => item(`${part.pin === v ? '✓ ' : ''}${vendors[v].name}`, () => change((t) => (t.pin = v)))),
      part.pin ? item('Unpin (cheapest wins)', () => change((t) => delete t.pin)) : null,
      h('hr'),
      item('Delete part', () => {
        if (confirm(`Delete "${part.name}"?`)) change((t, p) => p.sections.forEach((s) => (s.parts = s.parts.filter((x) => x.id !== t.id))));
      }),
    );
    const close = popover(anchor, menu);
    menu.querySelector('button').focus();
  }

  function priceCell(part, v) {
    const price = part.prices?.[v];
    const order = ordered.get(part.id);
    const classes = ['price', result.assignments[part.id] === v && 'chosen', order?.vendor === v && 'bought', part.pin === v && 'pinned'].filter(Boolean).join(' ');
    return h(
      'td',
      { class: classes },
      h(
        'button',
        {
          class: 'cell num',
          dataset: { col: `v:${v}`, key: `${part.id}:v:${v}` },
          'aria-label': `${vendors[v].name} price of ${part.name}`,
          onclick: (e) => editPrice(part, v, e.currentTarget),
        },
        part.pin === v ? icon(PIN, 'pin') : null,
        price ? num(price.price) : '',
        price?.fees ? h('small', { class: 'fees' }, `+${num(price.fees)}`) : null,
      ),
      price?.url ? h('a', { class: 'link', href: price.url, target: '_blank', rel: 'noreferrer', title: 'Open listing', 'aria-label': 'Open listing' }, icon(LINK, '')) : null,
    );
  }

  function bestCell(part) {
    const order = ordered.get(part.id);
    if (order) {
      const item = order.items.find((i) => i.part === part.id);
      return h('td', { class: 'best' }, h('span', { class: 'tag ordered' }, 'ordered'), ` ${vendors[order.vendor]?.name ?? order.vendor} ${num(item.price)}`);
    }
    if (part.parked) return h('td', { class: 'best' }, h('span', { class: 'tag' }, 'parked'));
    if (result.unpriced.includes(part.id)) return h('td', { class: 'best' }, h('span', { class: 'tag warn' }, 'no price'));
    const line = cartOf[result.assignments[part.id]]?.items.find((i) => i.part === part.id);
    return h('td', { class: 'best num' }, line ? num(line.lineTotal) : '');
  }

  const partRow = (part) =>
    h(
      'tr',
      { class: ['part', part.parked && 'parked', ordered.has(part.id) && 'is-ordered'].filter(Boolean).join(' '), dataset: { part: part.id } },
      h('td', null, partInput(part, 'name', 'Name')),
      h('td', null, partInput(part, 'partNumber', 'Part number', 'mono')),
      h('td', null, partInput(part, 'qty', 'Quantity', 'num')),
      columns.map((v) => priceCell(part, v)),
      bestCell(part),
      h('td', null, h('button', { class: 'row-menu', 'aria-label': `Menu for ${part.name}`, onclick: (e) => rowMenu(part, e.currentTarget) }, '⋯')),
    );

  function addRow(section, si) {
    const inputs = {
      name: h('input', { class: 'cell', placeholder: 'Add a part', 'aria-label': `New part name in ${section.name}`, dataset: { key: `add:${si}:name` } }),
      partNumber: h('input', { class: 'cell mono', placeholder: 'Part #', 'aria-label': `New part number in ${section.name}`, dataset: { key: `add:${si}:pn` } }),
      qty: h('input', { class: 'cell num', value: '1', 'aria-label': `New part quantity in ${section.name}`, dataset: { key: `add:${si}:qty` } }),
    };
    const commit = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const name = inputs.name.value.trim();
      if (!name) return inputs.name.focus();
      const qty = /^\d+$/.test(inputs.qty.value.trim()) ? Number(inputs.qty.value.trim()) : 1;
      inputs.name.focus();
      edit((p) => {
        const part = { id: newId(allParts(p).map((x) => x.id)), name, qty, prices: {} };
        const pn = inputs.partNumber.value.trim();
        if (pn) part.partNumber = pn;
        p.sections[si].parts.push(part);
      });
    };
    return h('tr', { class: 'add-row', onkeydown: commit }, h('td', null, inputs.name), h('td', null, inputs.partNumber), h('td', null, inputs.qty), h('td', { colspan: columns.length + 2 }));
  }

  const sectionRows = (section, si) => [
    h(
      'tr',
      { class: 'section' },
      h(
        'th',
        { colspan: columns.length + 5 },
        h('input', {
          class: 'section-name',
          value: section.name,
          'aria-label': 'Section name',
          dataset: { key: `section:${si}` },
          onchange: (e) => e.target.value.trim() && edit((p) => void (p.sections[si].name = e.target.value.trim())),
        }),
        section.parts.length ? null : h('button', { class: 'quiet', onclick: () => edit((p) => void p.sections.splice(si, 1)) }, 'Remove section'),
      ),
    ),
    section.parts.map(partRow),
    addRow(section, si),
  ];

  async function addVendor() {
    const others = Object.entries(vendors).filter(([id]) => !project.vendors.includes(id));
    const values = await formDialog({
      title: 'Add a vendor column',
      submit: 'Add',
      fields: [
        { name: 'pick', label: 'Vendor', type: 'select', value: others[0]?.[0] ?? '', options: [...others.map(([id, v]) => [id, v.name]), ['', 'New vendor']] },
        ...vendorFields().map((f) => ({ ...f, required: false, showIf: (v) => v.pick === '' })),
      ],
    });
    if (!values) return;
    await act(async () => {
      if (values.pick === '' && !values.name.trim()) throw new Error('A new vendor needs a name.');
      const id = values.pick || (await createVendor(values));
      await api.edit(path, (p) => void p.vendors.push(id));
    });
  }

  const removeVendor = (v) => {
    const priced = allParts(project).filter((p) => p.prices?.[v]).length;
    if (!confirm(`Remove ${vendors[v].name} from this project${priced ? ` and its ${priced} price(s)` : ''}?`)) return;
    edit((p) => {
      p.vendors = p.vendors.filter((x) => x !== v);
      for (const part of allParts(p)) {
        if (part.prices) delete part.prices[v];
        if (part.pin === v) delete part.pin;
      }
      if (p.carts) delete p.carts[v];
    });
  };

  async function enterCart(v) {
    const cart = cartOf[v];
    const values = await formDialog({
      title: `Cart totals at ${vendors[v].name}`,
      submit: 'Save',
      fields: [
        { name: 'shipping', label: 'Shipping', value: cart.shipping, money: true },
        { name: 'tax', label: 'Tax', value: cart.tax, money: true },
        { name: 'fees', label: 'Fees and duties', value: cart.fees, money: true },
      ],
    });
    if (!values) return;
    await edit((p) => {
      p.carts ??= {};
      p.carts[v] = {
        items: Object.fromEntries(cart.items.map((i) => [i.part, i.qty])),
        shipping: parseMoney(values.shipping) ?? 0,
        tax: parseMoney(values.tax) ?? 0,
        fees: parseMoney(values.fees) ?? 0,
        asOf: today(),
      };
    });
  }

  async function markOrdered(v) {
    const cart = cartOf[v];
    const values = await formDialog({
      title: `Mark ordered at ${vendors[v].name}`,
      submit: 'Mark ordered',
      fields: [
        { name: 'order', label: 'Order number' },
        { name: 'date', label: 'Date', type: 'date', value: today(), required: true },
        { name: 'shipping', label: 'Shipping', value: cart.shipping, money: true },
        { name: 'tax', label: 'Tax', value: cart.tax, money: true },
        { name: 'fees', label: 'Fees and duties', value: cart.fees, money: true },
        { name: 'total', label: 'Total charged', value: cart.total, money: true },
      ],
      onInput(name, vals, inputs) {
        if (name === 'total') return;
        const sum = ['shipping', 'tax', 'fees'].reduce((s, k) => s + (Number(vals[k]) || 0), cart.subtotal);
        inputs.total.value = round(sum);
      },
    });
    if (!values) return;
    await edit((p) => {
      p.orders ??= [];
      const order = {
        id: newId(p.orders.map((o) => o.id)),
        vendor: v,
        date: values.date,
        order: values.order.trim() || undefined,
        items: cart.items.map((i) => ({ part: i.part, qty: i.qty, price: i.price })),
        shipping: parseMoney(values.shipping) ?? 0,
        tax: parseMoney(values.tax) ?? 0,
        fees: parseMoney(values.fees) ?? 0,
        total: parseMoney(values.total) ?? 0,
      };
      p.orders.push(JSON.parse(JSON.stringify(order)));
      if (p.carts) delete p.carts[v];
    });
  }

  const footRow = (label, key, cls = '') =>
    h(
      'tr',
      { class: cls },
      h('th', { colspan: 3 }, label),
      columns.map((v) => h('td', { class: 'num', dataset: { foot: `${v}:${key}` } }, cartOf[v] ? num(cartOf[v][key]) : '')),
      h('td', { class: 'num', dataset: { foot: `all:${key}` } }, num(round(result.carts.reduce((s, c) => s + c[key], 0)))),
      h('td'),
    );

  const cartNote = (v) => {
    const c = cartOf[v];
    if (c?.cartOverride === 'used') return h('span', { class: 'tag ok' }, 'from cart');
    if (c?.cartOverride === 'stale') return h('span', { class: 'tag warn' }, 'cart stale');
    return null;
  };

  const table = h(
    'table',
    { class: 'grid', onkeydown: onKey },
    h(
      'thead',
      null,
      h(
        'tr',
        null,
        h('th', { class: 'col-name' }, 'Part'),
        h('th', { class: 'col-pn' }, 'Part #'),
        h('th', { class: 'col-qty num' }, 'Qty'),
        columns.map((v) =>
          h(
            'th',
            { class: 'col-vendor num', dataset: { vendor: v } },
            h('div', { class: 'vendor-head' }, vendors[v].url ? h('a', { href: vendors[v].url, target: '_blank', rel: 'noreferrer' }, vendors[v].name) : vendors[v].name, h('button', { class: 'quiet x', title: `Remove ${vendors[v].name}`, 'aria-label': `Remove ${vendors[v].name}`, onclick: () => removeVendor(v) }, '×')),
            h('small', null, taxLabel(vendors[v], garage)),
          ),
        ),
        h('th', { class: 'col-best num' }, 'Best'),
        h('th', { class: 'col-menu' }),
      ),
    ),
    h('tbody', null, project.sections.map(sectionRows)),
    h(
      'tfoot',
      null,
      footRow('Items', 'subtotal'),
      footRow('Tax', 'tax'),
      footRow('Fees', 'fees'),
      footRow('Shipping', 'shipping'),
      footRow('Total', 'total', 'total'),
      h(
        'tr',
        { class: 'cart-actions' },
        h('th', { colspan: 3 }),
        columns.map((v) =>
          h('td', { dataset: { actions: v } }, cartOf[v] ? h('div', null, cartNote(v), h('button', { class: 'small', onclick: () => enterCart(v) }, 'Cart totals'), h('button', { class: 'small', onclick: () => markOrdered(v) }, 'Mark ordered')) : null),
        ),
        h('td', { colspan: 2 }),
      ),
    ),
  );

  return h(
    'div',
    { class: 'project' },
    h('div', { class: 'crumbs' }, h('a', { href: '#/' }, thing?.name ?? thingId), ' / '),
    h(
      'div',
      { class: 'title-row' },
      h('h1', null, project.name),
      h(
        'div',
        { class: 'summary', dataset: { summary: '' } },
        h('span', null, 'Remaining ', h('strong', { dataset: { remaining: '' } }, money(result.remaining, currency))),
        h('span', null, 'Spent ', h('strong', { dataset: { spent: '' } }, money(result.spent, currency))),
        h('span', null, 'Together ', h('strong', null, money(round(result.remaining + result.spent), currency))),
      ),
    ),
    h(
      'div',
      { class: 'toolbar' },
      h('button', { onclick: addVendor }, 'Add vendor'),
      h('button', {
        onclick: () =>
          act(async () => {
            const v = await formDialog({ title: 'New section', submit: 'Add', fields: [{ name: 'name', label: 'Name, such as Brakes or Engine', required: true }] });
            if (v?.name.trim()) await api.edit(path, (p) => void p.sections.push({ name: v.name.trim(), parts: [] }));
          }),
      }, 'Add section'),
    ),
    h('div', { class: 'grid-wrap' }, table),
    result.warnings.length ? h('ul', { class: 'warnings' }, result.warnings.map((w) => h('li', null, w))) : null,
    columns.length ? null : h('p', { class: 'muted' }, 'Add a vendor to start entering prices.'),
  );
}

