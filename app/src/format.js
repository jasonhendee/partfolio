// Number formats and the parsers for what the owner types into tax and money fields.
import pluralize from 'pluralize';
import { round } from '../../lib/partfolio.mjs';

export const num = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n, currency = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
// Groups and projects sort by name, with numbers in order (Mower 2 before Mower 10).
export const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });
export const pct = (r) => `${+(r * 100).toFixed(3)}%`;
// A YYYY-MM-DD date as "Dec 16, 2026".
export const fullDay = (date) => (date ? new Date(`${date}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const RELATIVE = { '-1': 'yesterday', 0: 'today', 1: 'tomorrow' };
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
// A date for reading in a sentence: "yesterday", "today" or "tomorrow" when it is one of those, else
// as fullDay. Day is the same for a label that starts with it, and onDay for after a verb ("checked in
// today", "checked in on Dec 12, 2026").
export const day = (date, now = today()) => (date && RELATIVE[daysBetween(now, date)]) || fullDay(date);
export const Day = (date, now) => capital(day(date, now));
export const onDay = (date, now = today()) => (RELATIVE[daysBetween(now, date)] ?? `on ${fullDay(date)}`);
// Two days as a span, sharing what they share: "Dec 12 – 13, 2026", "Dec 30, 2026 – Jan 2, 2027". One day when they're the same.
export function dayRange(from, to) {
  if (!to || from === to) return day(from);
  const [fy, fm] = from.split('-');
  const [ty, tm] = to.split('-');
  const md = (date) => new Date(`${date}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  if (fy !== ty) return `${day(from)} – ${day(to)}`;
  return `${md(from)} – ${fm === tm ? Number(to.slice(8)) : md(to)}, ${fy}`;
}
// A moment as "Dec 16, 2026, 9:52 AM", or "today at 9:52 AM" (When: "Today at 9:52 AM") near today.
export function when(iso) {
  if (!iso) return '';
  const at = new Date(iso);
  const rel = RELATIVE[daysBetween(today(), at.toLocaleDateString('en-CA'))];
  return rel ? `${rel} at ${at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : at.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}
export const When = (iso) => capital(when(iso));
export const today = () => new Date().toLocaleDateString('en-CA');
export const plural = (n, word) => pluralize(word, n, true);

// A word in every form the app needs, its plural from pluralize, irregular ones included (Person,
// People), in the word's own case: as a title (Part, Parts), in a sentence (part, parts, a part,
// A part), and counted (3 parts).
function wordForms(one) {
  const many = pluralize(one);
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
