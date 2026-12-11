// Loading all your data, and adding a shop, for the pages that need them.
import { slug, webUrl } from '../../lib/partfolio.mjs';
import * as api from './api.js';
import { parseTax, taxText } from './format.js';

export async function loadAll() {
  const [settings, shops, groups] = await Promise.all([api.load('settings'), api.load('shops'), api.load('list')]);
  const projects = await Promise.all(groups.flatMap((g) => g.projects.map(async (p) => ({ group: g, id: p.id, project: await api.load(`projects/${g.id}/${p.id}`) }))));
  return { settings, shops, groups, projects: projects.filter((p) => p.project) };
}

export const shopFields = (shop = {}) => [
  { name: 'name', label: 'Name', value: shop.name, required: true },
  { name: 'kind', label: 'Where it ships from', type: 'select', value: shop.international ? 'international' : 'domestic', options: [['domestic', 'Domestic (charges sales tax)'], ['international', 'International (duties and taxes per item)']] },
  { name: 'tax', label: 'Sales tax: home, a rate like 8%, or blank if unknown', value: taxText(shop.tax), showIf: (v) => v.kind !== 'international' },
  { name: 'url', label: 'Website', type: 'url', placeholder: 'https://', value: shop.url },
];

// Shops by name, as the Shops page and the shop pickers list them.
export const byShopName = ([, a], [, b]) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

// Adds a shop from dialog values. Returns its id.
export async function createShop(values) {
  const shops = await api.load('shops');
  let id = slug(values.name) || 'shop';
  for (let n = 2; shops[id]; n++) id = `${slug(values.name)}-${n}`;
  const intl = values.kind === 'international';
  const url = webUrl(values.url);
  const shop = { name: values.name.trim(), ...(url ? { url } : {}), ...(intl ? { international: true } : { tax: parseTax(values.tax) }) };
  await api.edit('shops', (all) => {
    all[id] = JSON.parse(JSON.stringify(shop));
  });
  return id;
}
