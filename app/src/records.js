// Loading all your data, and adding a shop, for the pages that need them.
import { slug, webUrl } from '../../lib/partfolio.mjs';
import * as api from './api.js';
import { parseTax, pct } from './format.js';

export async function loadAll() {
  // The list first: loading it moves any orders an older Partfolio left in project files.
  const groups = await api.load('list');
  const [settings, shops, orders] = await Promise.all([api.load('settings'), api.load('shops'), api.load('orders')]);
  const projects = await Promise.all(groups.flatMap((g) => g.projects.map(async (p) => ({ group: g, id: p.id, ref: `${g.id}/${p.id}`, project: await api.load(`projects/${g.id}/${p.id}`) }))));
  return { settings, shops, orders: orders ?? {}, groups, projects: projects.filter((p) => p.project) };
}

// How a shop is taxed, as one choice. "unset" is an old domestic shop with no tax saved, counted at
// the home rate. An international shop with none set charges none at the shop.
export function taxKind(shop) {
  if (shop.tax === 'home') return 'home';
  if (shop.tax === 0) return 'none';
  if (typeof shop.tax === 'number') return 'own';
  return shop.international ? 'none' : 'unset';
}

export const taxKinds = (settings) => [
  ['home', `Home rate (${pct(settings.homeTaxRate ?? 0)})`],
  ['own', 'Its own rate'],
  ['none', 'No tax'],
];

export const WHERE = [
  ['domestic', 'In my country'],
  ['international', 'International'],
];

// The shop's tax fields for a choice, and for "own", the rate typed, such as 8%.
export function taxFields(kind, rateText) {
  if (kind === 'none') return { tax: 0 };
  if (kind !== 'own') return { tax: 'home' };
  return { tax: rateOf(rateText, "Enter the shop's rate, such as 8%.") };
}

// A typed percent, such as 15%, as a rate from 0 to 1.
export function rateOf(text, message) {
  const rate = parseTax(text);
  if (typeof rate !== 'number' || rate <= 0 || rate > 1) throw new Error(message);
  return rate;
}

// Sets a shop's tax from a choice, dropping whatever the old choice saved.
export function setTax(shop, kind, rateText) {
  delete shop.tax;
  Object.assign(shop, taxFields(kind, rateText));
}

export const shopFields = (settings, shop = {}) => [
  { name: 'name', label: 'Name', value: shop.name, required: true },
  { name: 'where', label: 'Ships from', type: 'select', value: shop.international ? 'international' : 'domestic', options: WHERE },
  { name: 'tax', label: 'Tax', type: 'select', value: taxKind(shop) === 'unset' ? 'home' : taxKind(shop), options: taxKinds(settings) },
  { name: 'rate', label: 'Its rate, such as 8%', value: typeof shop.tax === 'number' && shop.tax > 0 ? pct(shop.tax) : '', showIf: (v) => v.tax === 'own' },
  { name: 'duty', label: 'Duty rate, such as 15%', value: shop.duty ? pct(shop.duty) : '', showIf: (v) => v.where === 'international' },
  { name: 'url', label: 'Website', type: 'url', placeholder: 'https://', value: shop.url },
];

// Shops by name, as the Shops page and the shop pickers list them.
export const byShopName = ([, a], [, b]) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

// Adds a shop from dialog values. Returns its id.
export async function createShop(values) {
  const shops = await api.load('shops');
  let id = slug(values.name) || 'shop';
  for (let n = 2; shops[id]; n++) id = `${slug(values.name)}-${n}`;
  const url = webUrl(values.url);
  const shop = { name: values.name.trim(), ...(url ? { url } : {}), ...taxFields(values.tax, values.rate) };
  if (values.where === 'international') {
    shop.international = true;
    if (String(values.duty ?? '').trim()) shop.duty = rateOf(values.duty, 'Enter the duty rate, such as 15%, or leave it blank.');
  }
  await api.edit('shops', (all) => {
    all[id] = JSON.parse(JSON.stringify(shop));
  });
  return id;
}
