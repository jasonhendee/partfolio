// Merging a file changed in two places, such as on two devices, against the version both started
// from. Pure: no disk, no network. Edits to different fields both survive; when both sides changed
// the same field, `newer` ('mine' or 'theirs') says which edit wins.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const isObj = (v) => v != null && typeof v === 'object' && !Array.isArray(v);
const GONE = undefined;

// Lists of records match up by `id` (parts, columns, kinds), else by `name` (sections), when every
// entry on all three sides has a different one. Otherwise null.
function keyOf(lists) {
  for (const k of ['id', 'name']) {
    const ok = lists.every((list) => list.every((x) => isObj(x) && typeof x[k] === 'string') && new Set(list.map((x) => x[k])).size === list.length);
    if (ok) return k;
  }
  return null;
}

// A list keyed by `k`: entries keep the order of the newer side, entries added on the other side
// follow the entry they came after there, and an entry is gone when one side removed it and the
// other left it alone.
function mergeKeyed(base, mine, theirs, newer, k) {
  const by = (list) => new Map(list.map((x) => [x[k], x]));
  const [b, m, t] = [by(base), by(mine), by(theirs)];
  const [first, second] = newer === 'mine' ? [mine, theirs] : [theirs, mine];
  const merged = new Map();
  for (const key of new Set([...b.keys(), ...m.keys(), ...t.keys()])) {
    const value = merge(b.get(key), m.get(key), t.get(key), newer);
    if (value !== GONE) merged.set(key, value);
  }
  const order = first.map((x) => x[k]).filter((key) => merged.has(key));
  // Entries only the other side has go after the one before them there, or first.
  second.forEach((x, i) => {
    if (order.includes(x[k]) || !merged.has(x[k])) return;
    const before = second.slice(0, i).map((y) => y[k]).reverse().find((key) => order.includes(key));
    order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, x[k]);
  });
  for (const key of merged.keys()) if (!order.includes(key)) order.push(key);
  return order.map((key) => merged.get(key));
}

// A list of plain values, such as a project's shops: what each side added stays, what either removed goes.
function mergeValues(base, mine, theirs, newer) {
  const [first, second] = newer === 'mine' ? [mine, theirs] : [theirs, mine];
  const removed = (side) => base.filter((x) => !side.some((y) => same(x, y)));
  const gone = [...removed(mine), ...removed(theirs)];
  const out = first.filter((x) => !gone.some((y) => same(x, y)));
  for (const x of second) if (!out.some((y) => same(x, y)) && !gone.some((y) => same(x, y))) out.push(x);
  return out;
}

// Three-way merge of two JSON values against their common base. `undefined` means absent.
export function merge(base, mine, theirs, newer = 'mine') {
  if (same(mine, theirs)) return mine;
  if (same(mine, base)) return theirs;
  if (same(theirs, base)) return mine;
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {};
    const out = {};
    // Keys keep the newer side's order, then any the other side added.
    const [first, second] = newer === 'mine' ? [mine, theirs] : [theirs, mine];
    for (const key of new Set([...Object.keys(first), ...Object.keys(second), ...Object.keys(b)])) {
      const value = merge(b[key], mine[key], theirs[key], newer);
      if (value !== GONE) out[key] = value;
    }
    return out;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const b = Array.isArray(base) ? base : [];
    const k = keyOf([b, mine, theirs]);
    if (k) return mergeKeyed(b, mine, theirs, newer, k);
    if (b.length === mine.length && b.length === theirs.length) return mine.map((x, i) => merge(b[i], x, theirs[i], newer));
    if ([b, mine, theirs].every((list) => list.every((x) => !isObj(x) && !Array.isArray(x)))) return mergeValues(b, mine, theirs, newer);
  }
  // Both changed the same thing: one removed what the other changed keeps the change; otherwise the newer edit wins.
  if (mine === GONE) return theirs;
  if (theirs === GONE) return mine;
  return newer === 'mine' ? mine : theirs;
}

// Merges a file's text, or gives null when it can't. JSON merges field by field. Other text, such
// as a journal, merges when both sides only added to the end of it.
export function mergeText(path, base, mine, theirs, newer = 'mine') {
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  if (mine == null || theirs == null) return null;
  if (path.endsWith('.json')) {
    try {
      const parse = (text) => (text == null ? undefined : JSON.parse(text));
      return `${JSON.stringify(merge(parse(base), parse(mine), parse(theirs), newer), null, 2)}\n`;
    } catch {
      return null;
    }
  }
  const from = base ?? '';
  if (!mine.startsWith(from) || !theirs.startsWith(from)) return null;
  const added = (text) => text.slice(from.length).replace(/^\n+/, '');
  const [a, b] = newer === 'mine' ? [theirs, mine] : [mine, theirs];
  return `${from}${from && !from.endsWith('\n') ? '\n' : ''}${added(a).replace(/\n*$/, '\n')}\n${added(b)}`;
}
