// Small DOM helpers: element builder, number formats, dialogs and popovers.
import { round } from '../lib/garage.mjs';

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false || k === 'value') continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  if (props?.value != null) {
    if (tag === 'input') el.defaultValue = String(props.value);
    el.value = props.value;
  }
  return el;
}

export const num = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n, currency = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
export const pct = (r) => `${+(r * 100).toFixed(3)}%`;
export const today = () => new Date().toLocaleDateString('en-CA');

export function taxLabel(vendor, garage) {
  if (vendor.tax === 'home') return `home tax ${pct(garage.homeTaxRate ?? 0)}`;
  if (vendor.tax === 0) return 'no tax';
  if (typeof vendor.tax === 'number') return `tax ${pct(vendor.tax)}`;
  return 'tax unknown';
}

export const taxText = (tax) => (tax === 'home' ? 'home' : typeof tax === 'number' ? pct(tax) : '');

// "home", "8%", "0.08" or "8" to a vendor tax value; blank means unknown.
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

export function notify(message) {
  const el = h('div', { class: 'toast', role: 'alert' }, message);
  document.body.append(el);
  setTimeout(() => el.remove(), 6000);
}

// A modal form. fields: [{ name, label, type, value, options: [[value, label]], showIf(values) }].
// Resolves with the values, or null when cancelled.
export function formDialog({ title, fields, submit = 'Save', onInput }) {
  return new Promise((resolve) => {
    const inputs = {};
    const rows = fields.map((f) => {
      const input =
        f.type === 'select'
          ? h('select', { name: f.name, value: f.value }, f.options.map(([v, label]) => h('option', { value: v }, label)))
          : f.type === 'textarea'
            ? h('textarea', { name: f.name, rows: 3, value: f.value ?? '' })
            : h('input', { name: f.name, type: f.type ?? 'text', value: f.value ?? '', placeholder: f.placeholder, inputmode: f.money ? 'decimal' : null, required: f.required });
      inputs[f.name] = input;
      return h('label', { class: 'field' }, h('span', null, f.label), input);
    });
    const values = () => Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
    const sync = () => fields.forEach((f, i) => f.showIf && (rows[i].hidden = !f.showIf(values())));
    const form = h(
      'form',
      { method: 'dialog' },
      h('h2', null, title),
      rows,
      h('div', { class: 'actions' }, h('button', { value: 'cancel', formnovalidate: true, type: 'submit' }, 'Cancel'), h('button', { class: 'primary', value: 'ok', type: 'submit' }, submit)),
    );
    form.addEventListener('input', (e) => {
      onInput?.(e.target.name, values(), inputs);
      sync();
    });
    const dialog = h('dialog', { class: 'form-dialog' }, form);
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'ok' ? values() : null);
    });
    document.body.append(dialog);
    sync();
    dialog.showModal();
  });
}

let openPopover = null;

export function closePopover() {
  openPopover?.close();
}

// Shows content in a small box under the anchor. Escape or a click outside closes it.
export function popover(anchor, content, { onClose } = {}) {
  closePopover();
  const el = h('div', { class: 'popover' }, content);
  document.body.append(el);
  const r = anchor.getBoundingClientRect();
  el.style.top = `${r.bottom + window.scrollY + 2}px`;
  el.style.left = `${Math.max(8, Math.min(r.left + window.scrollX, window.scrollX + document.documentElement.clientWidth - el.offsetWidth - 8))}px`;
  const outside = (e) => !el.contains(e.target) && !anchor.contains(e.target) && close();
  const key = (e) => e.key === 'Escape' && (close(), anchor.focus());
  function close() {
    el.remove();
    document.removeEventListener('mousedown', outside);
    document.removeEventListener('keydown', key);
    if (openPopover?.el === el) openPopover = null;
    onClose?.();
  }
  document.addEventListener('mousedown', outside);
  document.addEventListener('keydown', key);
  openPopover = { el, close };
  return close;
}
