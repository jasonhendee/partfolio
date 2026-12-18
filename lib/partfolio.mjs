// The Partfolio model: file kinds, validation and the buy plan. Pure functions with no file access,
// shared by the CLI, the server and the browser app.

export const round = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export const ID = /^[a-z0-9][a-z0-9-]*$/;
// A project named from anywhere in the data folder, as "<group>/<project>".
export const PROJECT_REF = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;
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
// part.fields by column id. `at` is the column's zero-based place in the table, counting Name
// as 0 and all the shop columns together as one place; see columnOrder.
export const COLUMN_TYPES = { text: 'Text', number: 'Number', date: 'Date', link: 'Link', check: 'Yes/No' };
export const BUILT_IN_COLUMNS = { name: 'Name', partNumber: 'Part Number', qty: 'Qty', shops: 'Shops', spent: 'Spent', best: 'Remaining', expected: 'Expected By' };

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
// 'col:<id>' for each custom column placed at its index. Name always stays first.
export function columnOrder(project) {
  const order = Object.keys(BUILT_IN_COLUMNS);
  const custom = (project.columns ?? []).map((c, i) => ({ c, i })).sort((a, b) => a.c.at - b.c.at || a.i - b.i);
  for (const { c } of custom) order.splice(Math.min(Math.max(1, c.at), order.length), 0, `col:${c.id}`);
  return order;
}

// Orders live in orders.json, by id, and each item names the project its part is in as
// "<group>/<project>", so one order can cover parts in several projects. A project sees only the
// orders with its parts: their own items, and `spent`, its share of the order. That is its items'
// cost plus the order's shipping, tax and fees shared out by item cost; an order that is all this
// project's is simply its total. `shared` says the order also covers other projects.
export function projectOrders(orders, ref) {
  return Object.entries(orders ?? {}).flatMap(([id, order]) => {
    const items = order.items ?? [];
    const own = items.filter((i) => i.project === ref);
    if (!own.length) return [];
    const cost = (list) => list.reduce((s, i) => s + i.qty * i.price, 0);
    const all = cost(items);
    const total = order.total ?? 0;
    const shared = own.length < items.length;
    // The part of the order's shipping, tax and fees this project takes.
    const share = !shared ? 1 : all > 0 ? cost(own) / all : own.length / items.length;
    const spent = !shared ? total : round(cost(own) + (total - all) * share);
    return [{ ...order, id, items: own, spent, share, shared }];
  });
}

// Map of part id to the order that bought it, from a project's orders (projectOrders).
export function orderedParts(orders) {
  const map = new Map();
  for (const order of orders ?? []) for (const item of order.items) map.set(item.part, order);
  return map;
}

// When an ordered part should arrive: the date on its line in the order. A part not ordered has none.
export const expectedOn = (order, partId) => order?.items.find((i) => i.part === partId)?.expected;
export const expectedBy = (part, ordered) => expectedOn(ordered.get(part.id), part.id);

// The day a listing should arrive if ordered on `date`, from the days the shop says it takes.
export function arrivesBy(price, date) {
  if (!Number.isInteger(price?.days) || !DATE.test(date ?? '')) return undefined;
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + price.days);
  return d.toISOString().slice(0, 10);
}

// Older files kept Expected By dates on parts and on whole orders, and received dates on whole orders.
// Both live on order items now: an item keeps its own date, else takes its part's Expected By, else
// its order's. A part's date goes when the part isn't ordered. Changes `orders` and the projects in
// place; `projects` maps "<group>/<project>" to a project. Gives the refs of the projects changed, and
// whether the orders changed.
export function moveDates(orders, projects) {
  let ordersChanged = false;
  const partsOf = (project) => (Array.isArray(project?.sections) ? project.sections : []).flatMap((s) => (Array.isArray(s?.parts) ? s.parts : []));
  const partOf = (ref, id) => partsOf(projects.get(ref)).find((p) => p?.id === id);
  for (const order of Object.values(orders ?? {})) {
    if (!isObj(order)) continue;
    for (const item of Array.isArray(order.items) ? order.items : []) {
      if (!isObj(item)) continue;
      const date = item.expected ?? partOf(item.project, item.part)?.expected ?? order.expected;
      const received = item.received ?? order.received;
      if (date !== item.expected || received !== item.received) ordersChanged = true;
      if (date !== undefined) item.expected = date;
      if (received !== undefined) item.received = received;
    }
    for (const k of ['expected', 'received'])
      if (order[k] !== undefined) {
        delete order[k];
        ordersChanged = true;
      }
  }
  const changed = [];
  for (const [ref, project] of projects)
    for (const part of partsOf(project))
      if (part?.expected !== undefined) {
        delete part.expected;
        if (!changed.includes(ref)) changed.push(ref);
      }
  return { projects: changed, orders: ordersChanged };
}

// The day an ordered part arrived: the date on its line in the order.
export const receivedOn = (order, partId) => order?.items.find((i) => i.part === partId)?.received;

// Where an ordered part stands, given today as YYYY-MM-DD: { state: 'received', date } once it is
// here; 'late' when the day it was expected has passed; otherwise 'ordered', with that day if any.
export function delivery(part, ordered, today) {
  const order = ordered.get(part.id);
  if (!order) return null;
  const received = receivedOn(order, part.id);
  if (received) return { state: 'received', date: received };
  const expected = expectedBy(part, ordered);
  return { state: expected && expected < today ? 'late' : 'ordered', date: expected };
}

// Where a whole order stands: 'received' with the last day once every item is here, 'partly' with
// how many of how many came, otherwise 'late' or 'ordered' as for a part.
// Its date is the last one its parts still on their way are expected; it is late when any of them is.
export function orderDelivery(order, today) {
  const dates = order.items.map((i) => i.received).filter(Boolean);
  const due = order.items.filter((i) => !i.received).map((i) => i.expected).filter(Boolean).sort();
  if (dates.length && dates.length === order.items.length) return { state: 'received', date: dates.sort().at(-1) };
  const expected = due.at(-1);
  const late = Boolean(due.length && due[0] < today);
  if (dates.length) return { state: 'partly', count: dates.length, of: order.items.length, date: expected, late };
  return { state: late ? 'late' : 'ordered', date: expected };
}

// Ordered parts due by today and not yet here, across every order: each with its order's id and
// whether it is late. Each order's parts stay together, orders with a late part first, then by shop.
export function arrivals(orders, today) {
  const due = [];
  for (const [id, order] of Object.entries(orders ?? {}))
    for (const item of order.items ?? [])
      if (!item.received && item.expected && item.expected <= today) due.push({ id, order, item, late: item.expected < today });
  const late = new Set(due.filter((d) => d.late).map((d) => d.id));
  return due.sort((a, b) => late.has(b.id) - late.has(a.id) || a.order.shop.localeCompare(b.order.shop) || a.id.localeCompare(b.id));
}

// Ordered parts not here yet and not due until after today, or with no date: each with its order's
// id. Each order's parts stay together, by the first day they should come (undated last), then by shop.
export function onTheWay(orders, today) {
  const coming = [];
  for (const [id, order] of Object.entries(orders ?? {}))
    for (const item of order.items ?? []) if (!item.received && !(item.expected && item.expected <= today)) coming.push({ id, order, item, late: false });
  const first = {};
  for (const { id, item } of coming) first[id] = [first[id], item.expected ?? '\uffff'].filter(Boolean).sort()[0];
  return coming.sort((a, b) => first[a.id].localeCompare(first[b.id]) || a.order.shop.localeCompare(b.order.shop) || a.id.localeCompare(b.id));
}

// Records that some of an order's parts, given as { project, part }, came on `date`.
export function checkIn(order, parts, date) {
  const next = structuredClone(order);
  for (const item of next.items) if (parts.some((p) => p.project === item.project && p.part === item.part)) item.received = date;
  return next;
}

const isIntl = (shop) => shop?.international === true;

// Kinds of row, such as Part and Service, from settings. Part always exists and is the kind of a
// row that names none. Each kind says whether it is taxed; a shop may say otherwise.
export const PART = { id: 'part', name: 'Part', taxed: true };
export function kindsOf(settings) {
  const list = Array.isArray(settings?.kinds) ? settings.kinds.filter((k) => k && typeof k.id === 'string') : [];
  return list.some((k) => k.id === PART.id) ? list : [PART, ...list];
}
export const kindOf = (part) => part?.kind ?? PART.id;
// The kind new rows start as.
// Days after which a price counts as old and worth checking before ordering; 0 turns the mark off.
// A shop's own number wins over the app's, so a fast-changing shop can go stale sooner.
export const STALE_DAYS = 90;
export const staleDays = (settings, shop) => shop?.staleDays ?? settings?.staleDays ?? STALE_DAYS;

// Minutes without an edit before the app backs up on its own; 0 means only when the owner clicks Back up.
export const BACKUP_AFTER = 2;
export const backupAfter = (settings) => settings?.backupAfter ?? BACKUP_AFTER;
export const defaultKind = (settings) => (kindsOf(settings).some((k) => k.id === settings?.defaultKind) ? settings.defaultKind : PART.id);
// Whether a shop sells this kind. A shop that lists nothing sells every kind.
export const offers = (shop, kind) => !Array.isArray(shop?.offers) || shop.offers.includes(kind);
// Whether a row of this kind pays tax at this shop: the shop's own word, else the kind's.
export function isTaxed(settings, shop, kind = PART.id) {
  if (typeof shop?.taxed?.[kind] === 'boolean') return shop.taxed[kind];
  return kindsOf(settings).find((k) => k.id === kind)?.taxed !== false;
}
// Whether this shop charges tax on shipping: its own word, else the app's. Off unless set.
export const shipsTaxed = (settings, shop) => (typeof shop?.taxShipping === 'boolean' ? shop.taxShipping : settings?.taxShipping === true);

// A shop's tax rate. A domestic shop with none set counts at the home rate; an international one
// with none set charges none at the shop, as its prices may carry their own taxes.
export function taxRate(settings, shop) {
  if (typeof shop?.tax === 'number') return shop.tax;
  if (shop?.tax === undefined && isIntl(shop)) return 0;
  return settings.homeTaxRate ?? 0;
}

// An international listing's duties and taxes: as entered from the cart, else estimated from the
// shop's duty and tax rates. `estimated` says which parts came from the rates.
export function importCharges(settings, shop, price, kind = PART.id) {
  const rate = isTaxed(settings, shop, kind) ? taxRate(settings, shop) : 0;
  const duties = typeof price.duties === 'number' ? price.duties : round(price.price * (shop?.duty ?? 0));
  const taxes = typeof price.taxes === 'number' ? price.taxes : round(price.price * rate);
  const estimated = (typeof price.duties !== 'number' && duties > 0) || (typeof price.taxes !== 'number' && taxes > 0);
  return { duties, taxes, estimated };
}

// How many of a shop's listings cover a row's quantity. A listing is one unit, or a set of `pack`
// units sold together, such as a pair of shocks; its price, duties and taxes are for the whole set.
export const listings = (qty, price) => Math.ceil(qty / (price?.pack ?? 1));

// What one listing of a row of this kind costs once it arrives: price with sales tax at a domestic
// shop (none if the shop doesn't tax this kind), or price plus its duties and taxes at an international one.
export function landedUnit(settings, shop, price, kind = PART.id) {
  if (isIntl(shop)) {
    const { duties, taxes } = importCharges(settings, shop, price, kind);
    return price.price + duties + taxes;
  }
  return price.price * (1 + (isTaxed(settings, shop, kind) ? taxRate(settings, shop) : 0));
}

// What an order of these parts at one shop should cost, from their current prices: { subtotal, tax, fees },
// where tax is sales tax or an international shop's item taxes, plus tax on `shipping` where the shop
// charges it, and fees are an international shop's duties.
export function orderEstimate(settings, shops, shopId, parts, shipping = 0) {
  const shop = shops[shopId];
  const sum = (f) => round(parts.reduce((s, part) => (part.prices?.[shopId] ? s + f(part.prices[shopId], kindOf(part)) * listings(part.qty, part.prices[shopId]) : s), 0));
  const subtotal = sum((p) => p.price ?? 0);
  const shippingTax = shipsTaxed(settings, shop) ? round(shipping * taxRate(settings, shop)) : 0;
  if (isIntl(shop)) return { subtotal, tax: round(sum((p, kind) => importCharges(settings, shop, p, kind).taxes) + shippingTax), fees: sum((p, kind) => importCharges(settings, shop, p, kind).duties) };
  return { subtotal, tax: round(sum((p, kind) => (isTaxed(settings, shop, kind) ? p.price * taxRate(settings, shop) : 0)) + shippingTax), fees: 0 };
}

// Each row's cheapest shop, each shop column's total, and what is left to buy.
// best: { [partId]: { shop, unit, amount } }, where unit is the row's cost per part, sets included
// shops: { [shopId]: { parts, subtotal, tax, fees, shipping, total } } for shops with a pick. tax is
// sales tax or an international shop's per-item taxes, with any tax on shipping; fees are its duties.
// ordered: { [shopId]: { orders, subtotal, tax, fees, shipping, total } } for shops with orders: what
// this project's orders there came to, with an order that covers other projects counted by its share.
// sections: one { amount, remaining } per section, in order: remaining is its rows' best amounts,
// before shipping, and amount adds what its ordered rows cost at their order prices.
// warnings: one sentence each. missing lists what they are about: { shops, prices, taxRates }, the
// shop ids not in shops.json, the part ids with no price and the shop ids with no tax rate.
export function plan(settings, shops, project, orders = []) {
  const warnings = [];
  const missing = { shops: [], prices: [], taxRates: [] };
  const columns = project.shops.filter((id) => {
    if (!shops[id]) {
      warnings.push(`Shop "${id}" is not in shops.json.`);
      missing.shops.push(id);
    }
    return Boolean(shops[id]);
  });
  const ordered = orderedParts(orders);
  const best = {};
  const unpriced = [];
  const picks = Object.fromEntries(columns.map((id) => [id, []]));
  for (const part of allParts(project)) {
    if (!(part.qty > 0) || ordered.has(part.id)) continue;
    let pick = null;
    let pinned = null;
    for (const id of columns) {
      const price = part.prices?.[id];
      if (typeof price?.price !== 'number') continue;
      const amount = landedUnit(settings, shops[id], price, kindOf(part)) * listings(part.qty, price);
      if (!pick || amount < pick.amount) pick = { shop: id, amount, price };
      if (part.pin === id) pinned = { shop: id, amount, price };
    }
    if (!pick) {
      unpriced.push(part);
      continue;
    }
    // A part pinned to a shop that has its price is bought there, even when another shop is cheaper.
    const cheapest = pick;
    if (pinned) pick = pinned;
    best[part.id] = { shop: pick.shop, unit: round(pick.amount / part.qty), amount: round(pick.amount) };
    if (pinned) best[part.id].pinned = true;
    if (pinned && cheapest.shop !== pinned.shop && cheapest.amount < pinned.amount) best[part.id].cheapest = { shop: cheapest.shop, amount: round(cheapest.amount) };
    picks[pick.shop].push({ part, price: pick.price, amount: best[part.id].amount });
  }
  if (unpriced.length) warnings.push(`No price yet for ${unpriced.map((p) => p.name).join(', ')}. Not counted in the total.`);
  missing.prices = unpriced.map((p) => p.id);

  const totals = {};
  for (const id of columns) {
    const lines = picks[id];
    if (!lines.length) continue;
    const shop = shops[id];
    if (!isIntl(shop) && shop.tax == null) {
      warnings.push(`${shop.name}: tax rate unknown, estimated at the home rate.`);
      missing.taxRates.push(id);
    }
    const items = round(lines.reduce((s, l) => s + l.amount, 0));
    const subtotal = round(lines.reduce((s, l) => s + l.price.price * listings(l.part.qty, l.price), 0));
    const fees = isIntl(shop) ? round(lines.reduce((s, l) => s + importCharges(settings, shop, l.price, kindOf(l.part)).duties * listings(l.part.qty, l.price), 0)) : 0;
    const shipping = project.shipping?.[id] ?? 0;
    // Tax on shipping counts with the rest of the tax, where the shop charges it.
    const shippingTax = shipsTaxed(settings, shop) ? round(shipping * taxRate(settings, shop)) : 0;
    totals[id] = { parts: lines.map((l) => l.part.id), subtotal, tax: round(items - subtotal - fees + shippingTax), fees, shipping, total: round(items + shipping + shippingTax) };
  }

  const paid = {};
  for (const order of orders) for (const item of order.items) paid[item.part] = (paid[item.part] ?? 0) + item.qty * item.price;
  const sections = project.sections.map((section) => ({
    amount: round(section.parts.reduce((s, part) => s + (best[part.id]?.amount ?? paid[part.id] ?? 0), 0)),
    remaining: round(section.parts.reduce((s, part) => s + (best[part.id]?.amount ?? 0), 0)),
  }));

  const byShop = {};
  for (const order of orders) {
    const t = (byShop[order.shop] ??= { orders: 0, subtotal: 0, tax: 0, fees: 0, shipping: 0, total: 0 });
    const share = order.share ?? 1;
    t.orders += 1;
    t.subtotal = round(t.subtotal + order.items.reduce((s, i) => s + i.qty * i.price, 0));
    for (const k of ['tax', 'fees', 'shipping']) t[k] = round(t[k] + (order[k] ?? 0) * share);
    t.total = round(t.total + (order.spent ?? order.total ?? 0));
  }

  return {
    best,
    shops: totals,
    ordered: byShop,
    sections,
    unpriced: unpriced.map((p) => p.id),
    remaining: round(Object.values(totals).reduce((s, t) => s + t.total, 0)),
    spent: round(orders.reduce((s, o) => s + (o.spent ?? o.total ?? 0), 0)),
    warnings,
    missing,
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

// What the rows and the sections are called (`term`, `sectionTerm`), in settings or a project: each a word of up to 30 characters.
function checkTerms(data, r) {
  for (const [key, example] of [['term', 'Item'], ['sectionTerm', 'Room']])
    if (data[key] !== undefined && !(typeof data[key] === 'string' && data[key].trim() && data[key].length <= 30)) r.error(key, `must be a word of up to 30 characters, such as ${example}`);
}

const CHECKS = {
  settings(data, r) {
    if (!isObj(data)) return r.error('', 'must be an object');
    if (typeof data.currency !== 'string' || !/^[A-Z]{3}$/.test(data.currency)) r.error('currency', 'must be a 3-letter currency code such as "USD"');
    checkTerms(data, r);
    if (data.homeTaxRate === undefined) r.warn('homeTaxRate', 'not set, so "home" tax counts as 0');
    else if (!isRate(data.homeTaxRate)) r.error('homeTaxRate', 'must be a number from 0 to 1, such as 0.091');
    if (data.kinds !== undefined) {
      if (!Array.isArray(data.kinds)) r.error('kinds', 'must be a list');
      else {
        const seen = new Set();
        data.kinds.forEach((k, i) => {
          const f = `kinds[${i}]`;
          if (!isObj(k)) return r.error(f, 'must be an object');
          if (typeof k.id !== 'string' || !ID.test(k.id)) r.error(`${f}.id`, 'must be lowercase letters, digits and dashes');
          else if (seen.has(k.id)) r.error(`${f}.id`, `"${k.id}" is listed twice`);
          seen.add(k.id);
          if (typeof k.name !== 'string' || !k.name.trim()) r.error(`${f}.name`, 'is required');
          if (typeof k.taxed !== 'boolean') r.error(`${f}.taxed`, 'must be true or false');
        });
      }
    }
    if (data.defaultKind !== undefined && !kindsOf(data).some((k) => k.id === data.defaultKind)) r.error('defaultKind', `"${data.defaultKind}" is not one of the kinds`);
    if (data.taxShipping !== undefined && typeof data.taxShipping !== 'boolean') r.error('taxShipping', 'must be true or false');
    if (data.staleDays !== undefined && !(Number.isInteger(data.staleDays) && data.staleDays >= 0)) r.error('staleDays', 'must be a whole number of days, or 0 for off');
    if (data.backupAfter !== undefined && !(Number.isInteger(data.backupAfter) && data.backupAfter >= 0)) r.error('backupAfter', 'must be a whole number of minutes, or 0 for off');
  },
  shops(data, r, { settings } = {}) {
    if (!isObj(data)) return r.error('', 'must be an object of shops by id');
    const kinds = new Set(kindsOf(settings).map((k) => k.id));
    for (const [id, v] of Object.entries(data)) {
      const f = (k) => (k ? `${id}.${k}` : id);
      if (!ID.test(id)) r.error(f(), 'shop id must be lowercase letters, digits and dashes');
      if (!isObj(v)) {
        r.error(f(), 'must be an object');
        continue;
      }
      if (typeof v.name !== 'string' || !v.name.trim()) r.error(f('name'), 'is required');
      for (const k of ['international', 'archived', 'taxShipping']) if (v[k] !== undefined && typeof v[k] !== 'boolean') r.error(f(k), 'must be true or false');
      if (v.staleDays !== undefined && !(Number.isInteger(v.staleDays) && v.staleDays >= 0)) r.error(f('staleDays'), 'must be a whole number of days, or 0 for never');
      if (v.tax === undefined) {
        if (v.international !== true) r.warn(f('tax'), 'tax rate unknown; the home rate is used');
      } else if (v.tax !== 'home' && !isRate(v.tax)) r.error(f('tax'), 'must be "home" or a number from 0 to 1');
      if (v.duty !== undefined) {
        if (!isRate(v.duty)) r.error(f('duty'), 'must be a number from 0 to 1, such as 0.15');
        else if (v.international !== true) r.warn(f('duty'), 'only an international shop charges duty, so this is ignored');
      }
      if (v.taxed !== undefined) {
        if (!isObj(v.taxed)) r.error(f('taxed'), 'must be an object of true or false by kind');
        else
          for (const [k, taxed] of Object.entries(v.taxed)) {
            if (!kinds.has(k)) r.error(f(`taxed.${k}`), `"${k}" is not one of the kinds in settings.json`);
            if (typeof taxed !== 'boolean') r.error(f(`taxed.${k}`), 'must be true or false');
          }
      }
      if (v.offers !== undefined) {
        if (!Array.isArray(v.offers) || !v.offers.length) r.error(f('offers'), 'must be a list of at least one kind');
        else v.offers.forEach((k, i) => kinds.has(k) || r.error(f(`offers[${i}]`), `"${k}" is not one of the kinds in settings.json`));
      }
      if (v.notes !== undefined && typeof v.notes !== 'string') r.error(f('notes'), 'must be text');
      if (v.url !== undefined && !isWebUrl(v.url)) r.error(f('url'), 'must be a web address starting with https://');
    }
  },
  group(data, r) {
    if (!isObj(data)) return r.error('', 'must be an object');
    if (typeof data.name !== 'string' || !data.name.trim()) r.error('name', 'is required');
    if (data.notes !== undefined && typeof data.notes !== 'string') r.error('notes', 'must be text');
  },
  project(data, r, { shops = {}, settings } = {}) {
    if (!isObj(data)) return r.error('', 'must be an object');
    const kinds = new Set(kindsOf(settings).map((k) => k.id));
    if (typeof data.name !== 'string' || !data.name.trim()) r.error('name', 'is required');
    const projectShops = Array.isArray(data.shops) ? data.shops : [];
    if (!Array.isArray(data.shops)) r.error('shops', 'must be a list of shop ids');
    projectShops.forEach((v, i) => {
      if (!shops[v]) r.error(`shops[${i}]`, `"${v}" is not in shops.json`);
      if (projectShops.indexOf(v) !== i) r.error(`shops[${i}]`, `"${v}" is listed twice`);
    });
    if (data.added !== undefined && !(typeof data.added === 'string' && DATE.test(data.added))) r.error('added', 'must be a date like 2026-12-10');
    checkTerms(data, r);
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
          if (!Number.isInteger(c.at) || c.at < 1) r.error(`${f}.at`, 'must be a whole number of 1 or more; Name is always 0');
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
        if (p.kind !== undefined && !kinds.has(p.kind)) r.error(`${pf}.kind`, `"${p.kind}" is not one of the kinds in settings.json`);
        for (const k of ['partNumber', 'notes']) if (p[k] !== undefined && typeof p[k] !== 'string') r.error(`${pf}.${k}`, 'must be text');
        if (p.pin !== undefined) {
          if (typeof p.pin !== 'string') r.error(`${pf}.pin`, 'must be a shop id');
          else if (!data.shops?.includes?.(p.pin)) r.warn(`${pf}.pin`, `"${p.pin}" is not one of this project's shops, so the part goes to its cheapest shop`);
          else if (typeof p.prices?.[p.pin]?.price !== 'number') r.warn(`${pf}.pin`, `has no price at "${p.pin}", so the part goes to its cheapest shop`);
        }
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
        // Expected By dates live on order items now; opening the app moves a part's there, or drops it.
        if (p.expected !== undefined) r.warn(`${pf}.expected`, 'is from an older Partfolio: Expected By dates belong on the order; opening the app moves it');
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
            if (price.days !== undefined && !(Number.isInteger(price.days) && price.days >= 0)) r.error(`${f}.days`, 'must be a whole number of days, 0 or more');
            if (price.url !== undefined && !isWebUrl(price.url)) r.error(`${f}.url`, 'must be a web address starting with https://');
            if (price.seen !== undefined && !DATE.test(price.seen)) r.error(`${f}.seen`, 'must be a date like 2026-12-10');
            // Warnings, not errors, so switching a shop between domestic and international never locks a project.
            const intl = shops[v]?.international === true;
            if (shops[v] && !intl) for (const k of ['duties', 'taxes']) if (price[k] !== undefined) r.warn(`${f}.${k}`, `${shops[v].name} is domestic, so ${k} are ignored`);
          }
        }
      });
    });
    // Orders moved to orders.json; the app moves any left here when it opens.
    if (data.orders !== undefined) r.warn('orders', 'are from an older Partfolio and belong in orders.json; opening the app moves them');
  },
  // `projects`, when given, maps "<group>/<project>" to the set of its part ids, to check what items point at.
  orders(data, r, { shops = {}, projects } = {}) {
    if (!isObj(data)) return r.error('', 'must be an object of orders by id');
    for (const [id, o] of Object.entries(data)) {
      const f = (k) => (k ? `${id}.${k}` : id);
      if (!ID.test(id)) r.error(f(), 'id must be lowercase letters, digits and dashes');
      if (!isObj(o)) {
        r.error(f(), 'must be an object');
        continue;
      }
      if (!shops[o.shop]) r.error(f('shop'), `"${o.shop}" is not in shops.json`);
      if (typeof o.date !== 'string' || !DATE.test(o.date)) r.error(f('date'), 'must be a date like 2026-12-10');
      for (const k of ['expected', 'received']) if (o[k] !== undefined) r.warn(f(k), "is from an older Partfolio: each item has its own date now; opening the app moves it");
      for (const k of ['order', 'tracking']) if (o[k] !== undefined && typeof o[k] !== 'string') r.error(f(k), 'must be text');
      if (o.created !== undefined && !(typeof o.created === 'string' && !Number.isNaN(Date.parse(o.created)))) r.error(f('created'), 'must be a time like 2026-12-10T15:04:05Z');
      for (const k of ['shipping', 'tax', 'fees', 'total']) if (o[k] !== undefined && !isMoney(o[k])) r.error(f(k), 'must be a number of 0 or more');
      if (!Array.isArray(o.items)) {
        r.error(f('items'), 'must be a list');
        continue;
      }
      if (!o.items.length) r.warn(f('items'), 'has no parts, so no project shows this order');
      o.items.forEach((item, ii) => {
        const itf = f(`items[${ii}]`);
        if (!isObj(item)) return r.error(itf, 'must be an object');
        if (typeof item.project !== 'string' || !PROJECT_REF.test(item.project)) r.error(`${itf}.project`, 'must name a project as "<group>/<project>"');
        else if (projects && !projects.has(item.project)) r.warn(`${itf}.project`, `"${item.project}" is not a project`);
        else if (projects && !projects.get(item.project).has(item.part)) r.warn(`${itf}.part`, `"${item.part}" is not a part in ${item.project}`);
        if (typeof item.part !== 'string' || !item.part) r.error(`${itf}.part`, 'is required');
        if (!Number.isInteger(item.qty) || item.qty < 1) r.error(`${itf}.qty`, 'must be a whole number of 1 or more');
        if (item.pack !== undefined && !(Number.isInteger(item.pack) && item.pack >= 2)) r.error(`${itf}.pack`, 'must be a whole number of 2 or more');
        if (!isMoney(item.price)) r.error(`${itf}.price`, 'must be a number of 0 or more');
        for (const k of ['expected', 'received']) if (item[k] !== undefined && (typeof item[k] !== 'string' || !DATE.test(item[k]))) r.error(`${itf}.${k}`, 'must be a date like 2026-12-18');
      });
    }
  },
};

// Checks one parsed file. A project needs `shops`; shops and projects need `settings` for the kinds of row.
export function check(kind, data, { file = kind, shops, settings, projects } = {}) {
  const r = reporter(file);
  CHECKS[kind](data, r, { shops, settings, projects });
  return r.issues;
}

export function parseJson(text, file) {
  try {
    return { data: JSON.parse(text), issues: [] };
  } catch (e) {
    return { data: null, issues: [{ level: 'error', file, field: '', message: `is not valid JSON: ${e.message}` }] };
  }
}
