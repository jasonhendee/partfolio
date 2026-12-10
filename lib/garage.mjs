// The garage model: file kinds, validation and the buy plan. Pure functions with no file access,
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

// Map of part id to the order that bought it.
export function orderedParts(project) {
  const map = new Map();
  for (const order of project.orders ?? []) for (const item of order.items) map.set(item.part, order);
  return map;
}

export function taxRate(garage, vendor) {
  if (typeof vendor?.tax === 'number') return vendor.tax;
  return garage.homeTaxRate ?? 0;
}

const priceAt = (part, vendorId) => {
  const p = part.prices?.[vendorId];
  return typeof p?.price === 'number' ? p : null;
};

const sameItems = (saved, lines) => {
  const keys = Object.keys(saved ?? {});
  return keys.length === lines.length && lines.every((l) => saved[l.part] === l.qty);
};

// The cheapest way to buy every plannable part from the project's vendors.
export function plan(garage, vendors, project) {
  const warnings = [];
  const vendorIds = project.vendors.filter((v) => {
    if (!vendors[v]) warnings.push(`Vendor "${v}" is not in vendors.json.`);
    return Boolean(vendors[v]);
  });
  const rate = Object.fromEntries(vendorIds.map((v) => [v, taxRate(garage, vendors[v])]));
  const landed = (part, v) => {
    const p = priceAt(part, v);
    return p ? p.price * (1 + rate[v]) + (p.fees ?? 0) : Infinity;
  };

  const ordered = orderedParts(project);
  const pinned = [];
  const free = [];
  const unpriced = [];
  for (const part of allParts(project)) {
    if (part.parked || ordered.has(part.id) || !(part.qty > 0)) continue;
    if (part.pin) {
      if (vendorIds.includes(part.pin) && priceAt(part, part.pin)) pinned.push(part);
      else {
        unpriced.push(part.id);
        warnings.push(`"${part.name}" is pinned to ${vendors[part.pin]?.name ?? part.pin}, which has no price for it.`);
      }
    } else if (vendorIds.some((v) => priceAt(part, v))) free.push(part);
    else unpriced.push(part.id);
  }
  if (unpriced.length) {
    const names = unpriced.map((id) => allParts(project).find((p) => p.id === id).name);
    warnings.push(`No price yet for ${names.join(', ')}. Not counted in the total.`);
  }

  function buildCart(v, parts) {
    const r = rate[v];
    const items = parts.map((part) => {
      const p = priceAt(part, v);
      const fees = p.fees ?? 0;
      return { part: part.id, qty: part.qty, price: p.price, fees, lineTotal: round(part.qty * (p.price * (1 + r) + fees)) };
    });
    const subtotal = round(items.reduce((s, i) => s + i.price * i.qty, 0));
    const vendor = vendors[v];
    let tax = round(r * subtotal);
    let fees = round(items.reduce((s, i) => s + i.fees * i.qty, 0));
    let shipping = vendor.freeShippingOver != null && subtotal >= vendor.freeShippingOver ? 0 : (vendor.shipping ?? 0);
    let cartOverride = null;
    const saved = project.carts?.[v];
    if (saved) {
      if (sameItems(saved.items, items)) {
        ({ shipping = 0, tax = 0, fees = 0 } = saved);
        cartOverride = 'used';
      } else cartOverride = 'stale';
    }
    return { vendor: v, items, subtotal, tax, fees, shipping, total: round(subtotal + tax + fees + shipping), cartOverride };
  }

  function evaluate(subset) {
    const byVendor = new Map(vendorIds.map((v) => [v, []]));
    for (const part of pinned) byVendor.get(part.pin).push(part);
    for (const part of free) {
      let best = null;
      for (const v of subset) if (landed(part, v) < (best ? landed(part, best) : Infinity)) best = v;
      if (!best) return null;
      byVendor.get(best).push(part);
    }
    const carts = [...byVendor].filter(([, parts]) => parts.length).map(([v, parts]) => buildCart(v, parts));
    return { carts, cents: Math.round(carts.reduce((s, c) => s + c.total, 0) * 100) };
  }

  const candidates = vendorIds.filter((v) => free.some((p) => priceAt(p, v)));
  let best = null;
  if (candidates.length > 12) {
    warnings.push(`${candidates.length} vendors have prices, too many to compare every combination. Each part goes to its cheapest vendor.`);
    best = evaluate(candidates);
  } else {
    const masks = free.length ? Array.from({ length: (1 << candidates.length) - 1 }, (_, i) => i + 1) : [0];
    for (const mask of masks) {
      const result = evaluate(candidates.filter((_, i) => mask & (1 << i)));
      if (result && (!best || result.cents < best.cents || (result.cents === best.cents && result.carts.length < best.carts.length))) best = result;
    }
  }

  for (const cart of best.carts) {
    const name = vendors[cart.vendor].name;
    if (vendors[cart.vendor].tax == null && cart.cartOverride !== 'used') warnings.push(`${name}: tax rate unknown, estimated at the home rate.`);
    if (cart.cartOverride === 'stale') warnings.push(`${name}: cart totals from ${project.carts[cart.vendor].asOf ?? 'earlier'} are stale because the cart changed. Using estimates.`);
  }

  const assignments = {};
  for (const cart of best.carts) for (const item of cart.items) assignments[item.part] = cart.vendor;
  return {
    carts: best.carts,
    assignments,
    unpriced,
    remaining: round(best.carts.reduce((s, c) => s + c.total, 0)),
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
  garage(data, r) {
    if (!isObj(data)) return r.error('', 'must be an object');
    if (typeof data.currency !== 'string' || !/^[A-Z]{3}$/.test(data.currency)) r.error('currency', 'must be a 3-letter currency code such as "USD"');
    if (data.homeTaxRate === undefined) r.warn('homeTaxRate', 'not set, so "home" tax counts as 0');
    else if (!isRate(data.homeTaxRate)) r.error('homeTaxRate', 'must be a number from 0 to 1, such as 0.091');
  },
  vendors(data, r) {
    if (!isObj(data)) return r.error('', 'must be an object of vendors by id');
    for (const [id, v] of Object.entries(data)) {
      const f = (k) => (k ? `${id}.${k}` : id);
      if (!ID.test(id)) r.error(f(), 'vendor id must be lowercase letters, digits and dashes');
      if (!isObj(v)) {
        r.error(f(), 'must be an object');
        continue;
      }
      if (typeof v.name !== 'string' || !v.name.trim()) r.error(f('name'), 'is required');
      if (v.tax === undefined) r.warn(f('tax'), 'tax rate unknown; the home rate is used');
      else if (v.tax !== 'home' && !isRate(v.tax)) r.error(f('tax'), 'must be "home" or a number from 0 to 1');
      for (const k of ['shipping', 'freeShippingOver']) if (v[k] !== undefined && v[k] !== null && !isMoney(v[k])) r.error(f(k), 'must be a number of 0 or more');
      for (const k of ['url', 'notes']) if (v[k] !== undefined && typeof v[k] !== 'string') r.error(f(k), 'must be text');
    }
  },
  subject(data, r) {
    if (!isObj(data)) return r.error('', 'must be an object');
    if (typeof data.name !== 'string' || !data.name.trim()) r.error('name', 'is required');
    if (data.notes !== undefined && typeof data.notes !== 'string') r.error('notes', 'must be text');
  },
  project(data, r, { vendors = {} } = {}) {
    if (!isObj(data)) return r.error('', 'must be an object');
    if (typeof data.name !== 'string' || !data.name.trim()) r.error('name', 'is required');
    const projectVendors = Array.isArray(data.vendors) ? data.vendors : [];
    if (!Array.isArray(data.vendors)) r.error('vendors', 'must be a list of vendor ids');
    projectVendors.forEach((v, i) => {
      if (!vendors[v]) r.error(`vendors[${i}]`, `"${v}" is not in vendors.json`);
      if (projectVendors.indexOf(v) !== i) r.error(`vendors[${i}]`, `"${v}" is listed twice`);
    });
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
        if (p.parked !== undefined && typeof p.parked !== 'boolean') r.error(`${pf}.parked`, 'must be true or false');
        if (p.pin != null && !projectVendors.includes(p.pin)) r.error(`${pf}.pin`, `"${p.pin}" is not one of this project's vendors`);
        if (p.prices === undefined) return;
        if (!isObj(p.prices)) return r.error(`${pf}.prices`, 'must be an object by vendor id');
        for (const [v, price] of Object.entries(p.prices)) {
          const f = `${pf}.prices.${v}`;
          if (!vendors[v]) r.error(f, `"${v}" is not in vendors.json`);
          else if (!projectVendors.includes(v)) r.warn(f, `"${v}" is not one of this project's vendors, so this price is ignored`);
          if (!isObj(price) || !isMoney(price.price)) r.error(`${f}.price`, 'must be a number of 0 or more');
          else {
            if (price.fees !== undefined && !isMoney(price.fees)) r.error(`${f}.fees`, 'must be a number of 0 or more');
            if (price.url !== undefined && typeof price.url !== 'string') r.error(`${f}.url`, 'must be text');
          }
        }
      });
    });
    if (data.carts !== undefined) {
      if (!isObj(data.carts)) r.error('carts', 'must be an object by vendor id');
      else
        for (const [v, cart] of Object.entries(data.carts)) {
          const f = `carts.${v}`;
          if (!projectVendors.includes(v)) r.error(f, `"${v}" is not one of this project's vendors`);
          if (!isObj(cart)) {
            r.error(f, 'must be an object');
            continue;
          }
          if (!isObj(cart.items)) r.error(`${f}.items`, 'must be an object of part id to quantity');
          else for (const [part, qty] of Object.entries(cart.items)) if (!Number.isInteger(qty) || qty < 1) r.error(`${f}.items.${part}`, 'must be a whole number of 1 or more');
          for (const k of ['shipping', 'tax', 'fees']) if (cart[k] !== undefined && !isMoney(cart[k])) r.error(`${f}.${k}`, 'must be a number of 0 or more');
          if (cart.asOf !== undefined && !DATE.test(cart.asOf)) r.error(`${f}.asOf`, 'must be a date like 2026-12-10');
        }
    }
    if (data.orders !== undefined) {
      if (!Array.isArray(data.orders)) return r.error('orders', 'must be a list');
      const orderIds = new Set();
      data.orders.forEach((o, oi) => {
        const f = `orders[${oi}]`;
        if (!isObj(o)) return r.error(f, 'must be an object');
        if (typeof o.id !== 'string' || !o.id) r.error(`${f}.id`, 'is required');
        else if (orderIds.has(o.id)) r.error(`${f}.id`, `"${o.id}" is used by another order`);
        orderIds.add(o.id);
        if (!vendors[o.vendor]) r.error(`${f}.vendor`, `"${o.vendor}" is not in vendors.json`);
        if (typeof o.date !== 'string' || !DATE.test(o.date)) r.error(`${f}.date`, 'must be a date like 2026-12-10');
        if (o.order !== undefined && typeof o.order !== 'string') r.error(`${f}.order`, 'must be text');
        for (const k of ['shipping', 'tax', 'fees', 'total']) if (o[k] !== undefined && !isMoney(o[k])) r.error(`${f}.${k}`, 'must be a number of 0 or more');
        if (!Array.isArray(o.items)) return r.error(`${f}.items`, 'must be a list');
        o.items.forEach((item, ii) => {
          const itf = `${f}.items[${ii}]`;
          if (!isObj(item)) return r.error(itf, 'must be an object');
          if (!ids.has(item.part)) r.warn(`${itf}.part`, `"${item.part}" is not a part in this project`);
          if (!Number.isInteger(item.qty) || item.qty < 1) r.error(`${itf}.qty`, 'must be a whole number of 1 or more');
          if (!isMoney(item.price)) r.error(`${itf}.price`, 'must be a number of 0 or more');
        });
      });
    }
  },
};

// Checks one parsed file. `vendors` is needed to check a project.
export function check(kind, data, { file = kind, vendors } = {}) {
  const r = reporter(file);
  CHECKS[kind](data, r, { vendors });
  return r.issues;
}

export function parseJson(text, file) {
  try {
    return { data: JSON.parse(text), issues: [] };
  } catch (e) {
    return { data: null, issues: [{ level: 'error', file, field: '', message: `is not valid JSON: ${e.message}` }] };
  }
}
