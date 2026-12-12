// Number formats and the parsers for what the owner types into tax and money fields.
import { round } from '../../lib/partfolio.mjs';

export const num = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n, currency = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
// Groups and projects sort by name, with numbers in order (Mower 2 before Mower 10).
export const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
export const pct = (r) => `${+(r * 100).toFixed(3)}%`;
export const day = (date) => (date ? new Date(`${date}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
export const when = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
export const today = () => new Date().toLocaleDateString('en-CA');
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// A word's plural, by the common English rules: Battery, Batteries; Box, Boxes; Part, Parts.
const pluralOf = (word) => (/[^aeiou]y$/i.test(word) ? `${word.slice(0, -1)}ies` : /(s|x|z|ch|sh)$/i.test(word) ? `${word}es` : `${word}s`);

// What a project calls its rows (`term`), Part when it says nothing: as a title (Part, Parts), in a
// sentence (part, parts, a part, A part), and counted (3 parts).
export function termOf(project) {
  const one = project?.term?.trim() || 'Part';
  const many = pluralOf(one);
  const word = one.toLowerCase();
  const an = /^[aeiou]/i.test(one) ? 'an' : 'a';
  return { one, many, word, words: many.toLowerCase(), a: `${an} ${word}`, A: `${an === 'an' ? 'An' : 'A'} ${word}`, count: (n) => `${n} ${n === 1 ? word : many.toLowerCase()}` };
}

// Whole days from one YYYY-MM-DD date to another.
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00Z`) - Date.parse(`${from}T00:00Z`)) / 86400000);
// How long ago a price was seen, in words: "today", "3 weeks ago".
export function ago(date, now = today()) {
  const d = Math.max(0, daysBetween(date, now));
  if (d === 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.floor(d / 7)} weeks ago`;
  if (d < 365) return `${Math.floor(d / 30)} months ago`;
  return d < 730 ? 'over a year ago' : `${Math.floor(d / 365)} years ago`;
}
// A price not seen within `days` is worth checking before ordering; 0 days means never.
export const isStale = (seen, days, now = today()) => Boolean(seen) && days > 0 && daysBetween(seen, now) > days;

export function taxLabel(shop, settings) {
  const tax = shop.tax === 'home' ? `home tax ${pct(settings.homeTaxRate ?? 0)}` : typeof shop.tax === 'number' && shop.tax > 0 ? `tax ${pct(shop.tax)}` : shop.tax === 0 || shop.international ? 'no tax' : 'tax not set, home rate used';
  if (!shop.international) return tax;
  return ['international', shop.duty ? `duty ${pct(shop.duty)}` : '', tax === 'no tax' ? '' : tax].filter(Boolean).join(' · ');
}

export const taxText = (tax) => (tax === 'home' ? 'home' : typeof tax === 'number' ? pct(tax) : '');

// "home", "8%", "0.08" or "8" to a shop tax value; blank means unknown.
export function parseTax(text) {
  const t = String(text).trim().toLowerCase();
  if (!t) return undefined;
  if (t === 'home') return 'home';
  const n = Number.parseFloat(t);
  if (!Number.isFinite(n) || n < 0) throw new Error(`"${text}" is not a tax rate. Use home, a percent like 8%, or leave it blank.`);
  return +(t.endsWith('%') || n > 1 ? n / 100 : n).toFixed(5);
}

export function parseMoney(text) {
  const t = String(text ?? '').trim().replace(/[$,]/g, '');
  if (!t) return undefined;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) throw new Error(`"${text}" is not an amount.`);
  return round(n);
}
