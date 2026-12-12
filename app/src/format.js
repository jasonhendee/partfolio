// Number formats and the parsers for what the owner types into tax and money fields.
import { round } from '../../lib/partfolio.mjs';

export const num = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n, currency = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
// Groups and projects sort by name, with numbers in order (Mower 2 before Mower 10).
export const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
export const pct = (r) => `${+(r * 100).toFixed(3)}%`;
export const day = (date) => (date ? new Date(`${date}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
// Two days as a span, sharing what they share: "Dec 12 – 13, 2026", "Dec 30, 2026 – Jan 2, 2027". One day when they're the same.
export function dayRange(from, to) {
  if (!to || from === to) return day(from);
  const [fy, fm] = from.split('-');
  const [ty, tm] = to.split('-');
  const md = (date) => new Date(`${date}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  if (fy !== ty) return `${day(from)} – ${day(to)}`;
  return `${md(from)} – ${fm === tm ? Number(to.slice(8)) : md(to)}, ${fy}`;
}
export const when = (iso) => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
export const today = () => new Date().toLocaleDateString('en-CA');
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// A word's plural, by the common English rules: Battery, Batteries; Box, Boxes; Part, Parts.
const pluralOf = (word) =>
  /[^aeiou]y$/i.test(word) ? `${word.slice(0, -1)}ies` : /lf$/i.test(word) ? `${word.slice(0, -1)}ves` : /[klw]ife$/i.test(word) ? `${word.slice(0, -2)}ves` : /(s|x|z|ch|sh)$/i.test(word) ? `${word}es` : `${word}s`;

// A word in every form the app needs: as a title (Part, Parts), in a sentence (part, parts, a part,
// A part), and counted (3 parts).
function wordForms(one) {
  const many = pluralOf(one);
  const word = one.toLowerCase();
  const an = /^[aeiou]/i.test(one) ? 'an' : 'a';
  return { one, many, word, words: many.toLowerCase(), a: `${an} ${word}`, A: `${an === 'an' ? 'An' : 'A'} ${word}`, count: (n) => `${n} ${n === 1 ? word : many.toLowerCase()}` };
}

// What a project calls its rows (`term`), else what the settings call them, else Part.
export const termOf = (project, settings) => wordForms(project?.term?.trim() || settings?.term?.trim() || 'Part');
// What a project calls the groups its rows sit in (`sectionTerm`), else the settings' word, else Section.
export const sectionTermOf = (project, settings) => wordForms(project?.sectionTerm?.trim() || settings?.sectionTerm?.trim() || 'Section');

// A test for parts matching every word typed, in the name, part number, a custom field or the name
// of the section the part sits in. Dashes and spaces are ignored, so 4851060121 finds 48510-60121.
// Null when nothing is typed.
const squash = (text) => String(text ?? '').toLowerCase().replace(/[\s-]/g, '');
export function partMatcher(query) {
  const words = query.split(/\s+/).map(squash).filter(Boolean);
  if (!words.length) return null;
  return (part, section) => {
    const fields = [part.name, part.partNumber, section, ...Object.values(part.fields ?? {}).filter((v) => v !== true)].map(squash);
    return words.every((w) => fields.some((f) => f.includes(w)));
  };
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
