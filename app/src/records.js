// Loading all your data, and adding a shop, for the pages that need them.
import { slug, webUrl } from '../../lib/partfolio.mjs';
import * as api from './api.js';
import { parseTax, pct } from './format.js';

export async function loadAll() {
  const [settings, shops, groups] = await Promise.all([api.load('settings'), api.load('shops'), api.load('list')]);
  const projects = await Promise.all(groups.flatMap((g) => g.projects.map(async (p) => ({ group: g, id: p.id, project: await api.load(`projects/${g.id}/${p.id}`) }))));
  return { settings, shops, groups, projects: projects.filter((p) => p.project) };
}

// How a shop is taxed, as one choice. "unset" is an old shop with no tax saved, counted at the home rate.
export function taxKind(shop) {
  if (shop.international) return 'international';
  if (shop.tax === 'home') return 'home';
  if (shop.tax === 0) return 'none';
  if (typeof shop.tax === 'number') return 'own';
  return 'unset';
}

export const taxKinds = (settings) => [
  ['home', `Home rate (${pct(settings.homeTaxRate ?? 0)})`],
  ['own', 'Its own rate'],
  ['none', 'No tax'],
  ['international', 'International'],
];

// The shop's tax fields for a choice, and for "own", the rate typed, such as 8%.
export function taxFields(kind, rateText) {
  if (kind === 'international') return { international: true };
  if (kind === 'none') return { tax: 0 };
  if (kind !== 'own') return { tax: 'home' };
  const rate = parseTax(rateText);
  if (typeof rate !== 'number' || rate <= 0) throw new Error("Enter the shop's rate, such as 8%.");
  return { tax: rate };
}

// Sets a shop's tax from a choice, dropping whatever the old choice saved.
export function setTax(shop, kind, rateText) {
  delete shop.international;
  delete shop.tax;
  Object.assign(shop, taxFields(kind, rateText));
}

export const shopFields = (settings, shop = {}) => [
  { name: 'name', label: 'Name', value: shop.name, required: true },
  { name: 'tax', label: 'Tax', type: 'select', value: taxKind(shop) === 'unset' ? 'home' : taxKind(shop), options: taxKinds(settings) },
  { name: 'rate', label: 'Its rate, such as 8%', value: typeof shop.tax === 'number' && shop.tax > 0 ? pct(shop.tax) : '', showIf: (v) => v.tax === 'own' },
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
  await api.edit('shops', (all) => {
    all[id] = JSON.parse(JSON.stringify(shop));
  });
  return id;
}
