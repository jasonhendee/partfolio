// The Partfolio model: file kinds, validation and the buy plan. Pure functions with no file access,
// shared by the CLI, the server and the browser app.

export const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export const ID = /^[a-z0-9][a-z0-9-]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const slug = (name) =>
  String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export function newId(taken = []) {
  const used = new Set(taken);
  for (;;) {
    const id = Math.random().toString(36).slice(2, 6);
    if (id.length === 4 && /[a-z]/.test(id[0]) && !used.has(id)) return id;
  }
}

export const allParts = (project) => project.sections.flatMap((s) => s.parts);

// A project's own columns, such as Part Name Code for Toyota parts. Each part keeps its values in
// part.fields by column id. `at` is the column's zero-based place in the table, counting Description
// as 0 and all the shop columns together as one place; see columnOrder.
export const COLUMN_TYPES = { text: 'Text', number: 'Number', date: 'Date', link: 'Link', check: 'Yes/No' };
export const BUILT_IN_COLUMNS = { name: 'Description', partNumber: 'Part Number', qty: 'Qty', shops: 'Shops', best: 'Best', spent: 'Spent', expected: 'Expected By' };

// A web address as typed, with https:// added when it has none. Links may only be http or https,
// so a stored link can never run script in the page.
export const webUrl = (text) => {
  const t = String(text ?? '').trim();
  return !t || /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
};
export const isWebUrl = (s) => typeof s === 'string' && /^https?:\/\/\S+$/i.test(s);

// Whether a value fits a column of this type. A Yes/No column stores only true; no is no value.
export function fieldFits(type, value) {
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'date') return typeof value === 'string' && DATE.test(value);
  if (type === 'check') return value === true;
  if (type === 'link') return isWebUrl(value);
  return typeof value === 'string' && value.trim() !== '';
}

// The table's columns in order: built-in keys, with 'shops' standing for every shop column, and
// 'col:<id>' for each custom column placed at its index. Description always stays first.
export function columnOrder(project) {
  const order = Object.keys(BUILT_IN_COLUMNS);
  const custom = (project.columns ?? []).map((c, i) => ({ c, i })).sort((a, b) => a.c.at - b.c.at || a.i - b.i);
  for (const { c } of custom) order.splice(Math.min(Math.max(1, c.at), order.length), 0, `col:${c.id}`);
  return order;
}

// Map of part id to the order that bought it.
export function orderedParts(project) {
  const map = new Map();
  for (const order of project.orders ?? []) for (const item of order.items) map.set(item.part, order);
  return map;
}

const isIntl = (shop) => shop?.international === true;

// Sales tax rate at a domestic shop. Unknown counts as the home rate.
export function taxRate(settings, shop) {
  if (typeof shop?.tax === 'number') return shop.tax;
  return settings.homeTaxRate ?? 0;
}

// How many of a shop's listings cover a row's quantity. A listing is one unit, or a set of `pack`
// units sold together, such as a pair of shocks; its price, duties and taxes are for the whole set.
export const listings = (qty, price) => Math.ceil(qty / (price?.pack ?? 1));

// What one listing costs once it arrives: price with sales tax at a domestic shop, or price plus
// its duties and taxes at an international one.
export function landedUnit(settings, shop, price) {
  if (isIntl(shop)) return price.price + (price.duties ?? 0) + (price.taxes ?? 0);
  return price.price * (1 + taxRate(settings, shop));
}

// What an order of these parts at one shop should cost before shipping, from their current prices:
// { subtotal, tax, fees }, where tax is sales tax or an international shop's item taxes and fees are its duties.
export function orderEstimate(settings, shops, shopId, parts) {
  const shop = shops[shopId];
  const sum = (f) => round(parts.reduce((s, part) => s + f(part.prices?.[shopId] ?? {}) * listings(part.qty, part.prices?.[shopId]), 0));
  const subtotal = sum((p) => p.price ?? 0);
  if (isIntl(shop)) return { subtotal, tax: sum((p) => p.taxes ?? 0), fees: sum((p) => p.duties ?? 0) };
  return { subtotal, tax: round(subtotal * taxRate(settings, shop)), fees: 0 };
}

// Each row's cheapest shop, each shop column's total, and what is left to buy.
// best: { [partId]: { shop, unit, amount } }, where unit is the row's cost per part, sets included
// shops: { [shopId]: { parts, subtotal, tax, fees, shipping, total } } for shops with a pick. tax is
// sales tax or an international shop's per-item taxes; fees are its duties.
export function plan(settings, shops, project) {
  const warnings = [];
  const columns = project.shops.filter((id) => {
    if (!shops[id]) warnings.push(`Shop "${id}" is not in shops.json.`);
    return Boolean(shops[id]);
  });
  const ordered = orderedParts(project);
  const best = {};
  const unpriced = [];
  const picks = Object.fromEntries(columns.map((id) => [id, []]));
  for (const part of allParts(project)) {
    if (!(part.qty > 0) || ordered.has(part.id)) continue;
    let pick = null;
    for (const id of columns) {
      const price = part.prices?.[id];
      if (typeof price?.price !== 'number') continue;
      const amount = landedUnit(settings, shops[id], price) * listings(part.qty, price);
      if (!pick || amount < pick.amount) pick = { shop: id, amount, price };
    }
    if (!pick) {
      unpriced.push(part);
      continue;
    }
    best[part.id] = { shop: pick.shop, unit: round(pick.amount / part.qty), amount: round(pick.amount) };
    picks[pick.shop].push({ part, price: pick.price, amount: best[part.id].amount });
  }
  if (unpriced.length) warnings.push(`No price yet for ${unpriced.map((p) => p.name).join(', ')}. Not counted in the total.`);

  const totals = {};
  for (const id of columns) {
    const lines = picks[id];
    if (!lines.length) continue;
    const shop = shops[id];
    if (!isIntl(shop) && shop.tax == null) warnings.push(`${shop.name}: tax rate unknown, estimated at the home rate.`);
    const items = round(lines.reduce((s, l) => s + l.amount, 0));
    const subtotal = round(lines.reduce((s, l) => s + l.price.price * listings(l.part.qty, l.price), 0));
    const fees = isIntl(shop) ? round(lines.reduce((s, l) => s + (l.price.duties ?? 0) * listings(l.part.qty, l.price), 0)) : 0;
    const shipping = project.shipping?.[id] ?? 0;
    totals[id] = { parts: lines.map((l) => l.part.id), subtotal, tax: round(items - subtotal - fees), fees, shipping, total: round(items + shipping) };
  }

  return {
    best,
    shops: totals,
    unpriced: unpriced.map((p) => p.id),
    remaining: round(Object.values(totals).reduce((s, t) => s + t.total, 0)),
    spent: round((project.orders ?? []).reduce((s, o) => s + (o.total ?? 0), 0)),
    warnings,
  };
}

// Validation. Each checker returns a list of { level, file, field, message }.

const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const isMoney = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isRate = (v) => typeof v === 'number' && v >= 0 && v <= 1;

function reporter(file) {
  const issues = [];
  return {
    issues,
    error: (field, message) => issues.push({ level: 'error', file, field, message }),
    warn: (field, message) => issues.push({ level: 'warning', file, field, message }),
  };
}

const CHECKS = {
  settings(data, r) {
    if (!isObj(data)) return r.error('', 'must be an object');
    if (typeof data.currency !== 'string' || !/^[A-Z]{3}$/.test(data.currency)) r.error('currency', 'must be a 3-letter currency code such as "USD"');
    if (data.homeTaxRate === undefined) r.warn('homeTaxRate', 'not set, so "home" tax counts as 0');
    else if (!isRate(data.homeTaxRate)) r.error('homeTaxRate', 'must be a number from 0 to 1, such as 0.091');
  },
  shops(data, r) {
    if (!isObj(data)) return r.error('', 'must be an object of shops by id');
    for (const [id, v] of Object.entries(data)) {
      const f = (k) => (k ? `${id}.${k}` : id);
      if (!ID.test(id)) r.error(f(), 'shop id must be lowercase letters, digits and dashes');
      if (!isObj(v)) {
        r.error(f(), 'must be an object');
        continue;
      }
      if (typeof v.name !== 'string' || !v.name.trim()) r.error(f('name'), 'is required');
      for (const k of ['international', 'archived']) if (v[k] !== undefined && typeof v[k] !== 'boolean') r.error(f(k), 'must be true or false');
      if (v.international === true) {
        if (v.tax !== undefined) r.error(f('tax'), 'an international shop has no sales tax; put duties and taxes on its prices');
      } else if (v.tax === undefined) r.warn(f('tax'), 'tax rate unknown; the home rate is used');
      else if (v.tax !== 'home' && !isRate(v.tax)) r.error(f('tax'), 'must be "home" or a number from 0 to 1');
      if (v.notes !== undefined && typeof v.notes !== 'string') r.error(f('notes'), 'must be text');
      if (v.url !== undefined && !isWebUrl(v.url)) r.error(f('url'), 'must be a web address starting with https://');
    }
  },
  group(data, r) {
    if (!isObj(data)) return r.error('', 'must be an object');
    if (typeof data.name !== 'string' || !data.name.trim()) r.error('name', 'is required');
    if (data.notes !== undefined && typeof data.notes !== 'string') r.error('notes', 'must be text');
  },
  project(data, r, { shops = {} } = {}) {
    if (!isObj(data)) return r.error('', 'must be an object');
    if (typeof data.name !== 'string' || !data.name.trim()) r.error('name', 'is required');
    const projectShops = Array.isArray(data.shops) ? data.shops : [];
    if (!Array.isArray(data.shops)) r.error('shops', 'must be a list of shop ids');
    projectShops.forEach((v, i) => {
      if (!shops[v]) r.error(`shops[${i}]`, `"${v}" is not in shops.json`);
      if (projectShops.indexOf(v) !== i) r.error(`shops[${i}]`, `"${v}" is listed twice`);
    });
    if (data.added !== undefined && !(typeof data.added === 'string' && DATE.test(data.added))) r.error('added', 'must be a date like 2026-12-10');
    if (data.shipping !== undefined) {
      if (!isObj(data.shipping)) r.error('shipping', 'must be an object of amounts by shop id');
      else
        for (const [v, amount] of Object.entries(data.shipping)) {
          if (!projectShops.includes(v)) r.error(`shipping.${v}`, `"${v}" is not one of this project's shops`);
          if (!isMoney(amount)) r.error(`shipping.${v}`, 'must be a number of 0 or more');
        }
    }
    const columns = new Map();
    if (data.columns !== undefined) {
      if (!Array.isArray(data.columns)) r.error('columns', 'must be a list');
      else
        data.columns.forEach((c, ci) => {
          const f = `columns[${ci}]`;
          if (!isObj(c)) return r.error(f, 'must be an object');
          if (typeof c.id !== 'string' || !ID.test(c.id)) r.error(`${f}.id`, 'must be lowercase letters, digits and dashes');
          else if (columns.has(c.id)) r.error(`${f}.id`, `"${c.id}" is used by another column`);
          if (typeof c.name !== 'string' || !c.name.trim()) r.error(`${f}.name`, 'is required');
          if (!Object.hasOwn(COLUMN_TYPES, c.type)) r.error(`${f}.type`, `must be one of ${Object.keys(COLUMN_TYPES).join(', ')}`);
          if (!Number.isInteger(c.at) || c.at < 1) r.error(`${f}.at`, 'must be a whole number of 1 or more; Description is always 0');
          if (typeof c.id === 'string') columns.set(c.id, c);
        });
    }
    if (!Array.isArray(data.sections)) return r.error('sections', 'must be a list');
    const ids = new Set();
    data.sections.forEach((s, si) => {
      const sf = `sections[${si}]`;
      if (!isObj(s)) return r.error(sf, 'must be an object');
      if (typeof s.name !== 'string' || !s.name.trim()) r.error(`${sf}.name`, 'is required');
      if (!Array.isArray(s.parts)) return r.error(`${sf}.parts`, 'must be a list');
      s.parts.forEach((p, pi) => {
        const pf = `${sf}.parts[${pi}]`;
        if (!isObj(p)) return r.error(pf, 'must be an object');
        if (typeof p.id !== 'string' || !ID.test(p.id)) r.error(`${pf}.id`, 'must be lowercase letters, digits and dashes');
        else if (ids.has(p.id)) r.error(`${pf}.id`, `"${p.id}" is used by another part`);
        ids.add(p.id);
        if (typeof p.name !== 'string' || !p.name.trim()) r.error(`${pf}.name`, 'is required');
        if (!Number.isInteger(p.qty) || p.qty < 0) r.error(`${pf}.qty`, 'must be a whole number of 0 or more');
        for (const k of ['partNumber', 'notes']) if (p[k] !== undefined && typeof p[k] !== 'string') r.error(`${pf}.${k}`, 'must be text');
        if (p.nameCode !== undefined) r.error(`${pf}.nameCode`, 'Part Name Code is a custom column now: add it to columns and move the value into fields');
        if (p.fields !== undefined) {
          if (!isObj(p.fields)) r.error(`${pf}.fields`, 'must be an object by column id');
          else
            for (const [id, value] of Object.entries(p.fields)) {
              const c = columns.get(id);
              if (!c) r.error(`${pf}.fields.${id}`, `"${id}" is not one of this project's columns`);
              else if (!fieldFits(c.type, value)) r.error(`${pf}.fields.${id}`, `does not fit a ${COLUMN_TYPES[c.type] ?? c.type} column`);
            }
        }
        if (p.expected !== undefined && !DATE.test(p.expected)) r.error(`${pf}.expected`, 'must be a date like 2026-12-10');
        if (p.prices === undefined) return;
        if (!isObj(p.prices)) return r.error(`${pf}.prices`, 'must be an object by shop id');
        for (const [v, price] of Object.entries(p.prices)) {
          const f = `${pf}.prices.${v}`;
          if (!shops[v]) r.error(f, `"${v}" is not in shops.json`);
          else if (!projectShops.includes(v)) r.warn(f, `"${v}" is not one of this project's shops, so this price is ignored`);
          if (!isObj(price) || !isMoney(price.price)) r.error(`${f}.price`, 'must be a number of 0 or more');
          else {
            for (const k of ['duties', 'taxes']) if (price[k] !== undefined && !isMoney(price[k])) r.error(`${f}.${k}`, 'must be a number of 0 or more');
            if (price.pack !== undefined && !(Number.isInteger(price.pack) && price.pack >= 2)) r.error(`${f}.pack`, 'must be a whole number of 2 or more');
            if (price.url !== undefined && !isWebUrl(price.url)) r.error(`${f}.url`, 'must be a web address starting with https://');
            // Warnings, not errors, so switching a shop between domestic and international never locks a project.
            const intl = shops[v]?.international === true;
            if (shops[v] && !intl) for (const k of ['duties', 'taxes']) if (price[k] !== undefined) r.warn(`${f}.${k}`, `${shops[v].name} is domestic, so ${k} are ignored`);
          }
        }
      });
    });
    if (data.orders !== undefined) {
      if (!Array.isArray(data.orders)) return r.error('orders', 'must be a list');
      const orderIds = new Set();
      data.orders.forEach((o, oi) => {
        const f = `orders[${oi}]`;
        if (!isObj(o)) return r.error(f, 'must be an object');
        if (typeof o.id !== 'string' || !o.id) r.error(`${f}.id`, 'is required');
        else if (orderIds.has(o.id)) r.error(`${f}.id`, `"${o.id}" is used by another order`);
        orderIds.add(o.id);
        if (!shops[o.shop]) r.error(`${f}.shop`, `"${o.shop}" is not in shops.json`);
        if (typeof o.date !== 'string' || !DATE.test(o.date)) r.error(`${f}.date`, 'must be a date like 2026-12-10');
        for (const k of ['order', 'tracking']) if (o[k] !== undefined && typeof o[k] !== 'string') r.error(`${f}.${k}`, 'must be text');
        for (const k of ['shipping', 'tax', 'fees', 'total']) if (o[k] !== undefined && !isMoney(o[k])) r.error(`${f}.${k}`, 'must be a number of 0 or more');
        if (!Array.isArray(o.items)) return r.error(`${f}.items`, 'must be a list');
        o.items.forEach((item, ii) => {
          const itf = `${f}.items[${ii}]`;
          if (!isObj(item)) return r.error(itf, 'must be an object');
          if (!ids.has(item.part)) r.warn(`${itf}.part`, `"${item.part}" is not a part in this project`);
          if (!Number.isInteger(item.qty) || item.qty < 1) r.error(`${itf}.qty`, 'must be a whole number of 1 or more');
          if (item.pack !== undefined && !(Number.isInteger(item.pack) && item.pack >= 2)) r.error(`${itf}.pack`, 'must be a whole number of 2 or more');
          if (!isMoney(item.price)) r.error(`${itf}.price`, 'must be a number of 0 or more');
        });
      });
    }
  },
};

// Checks one parsed file. `shops` is needed to check a project.
export function check(kind, data, { file = kind, shops } = {}) {
  const r = reporter(file);
  CHECKS[kind](data, r, { shops });
  return r.issues;
}

export function parseJson(text, file) {
  try {
    return { data: JSON.parse(text), issues: [] };
  } catch (e) {
    return { data: null, issues: [{ level: 'error', file, field: '', message: `is not valid JSON: ${e.message}` }] };
  }
}
