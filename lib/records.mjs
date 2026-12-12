// Your data as records over a folder of JSON files, with no file access of its own. The local app
// passes the disk (lib/store.mjs); the web app passes a copy kept in the browser (app/src/github.js).
//
// Records: settings, shops, orders, group (<group>/group.json), project (<group>/<project>/project.json).
// Reads return { data, version }. A write names the version it was based on and fails with
// Conflict if the record changed since, so two editors never clobber each other.
//
// `files` has five methods, with paths relative to the data folder:
//   text(path)      the file's text, or null when it is missing
//   save(path, text)
//   drop(folder)    deletes a folder and everything in it
//   dirs(folder)    the names of the folders directly inside it
//   modified(path)  when the file last changed, as an ISO string
import { ID, check, moveExpected, newId, parseJson } from './partfolio.mjs';

export class Conflict extends Error {
  constructor(current) {
    super('Changed since it was read');
    this.current = current;
  }
}

export class Invalid extends Error {
  constructor(errors) {
    super(errors.map((e) => `${e.field} ${e.message}`).join('; '));
    this.errors = errors;
  }
}

const PATHS = {
  settings: () => 'settings.json',
  shops: () => 'shops.json',
  orders: () => 'orders.json',
  group: (group) => `${group}/group.json`,
  project: (group, project) => `${group}/${project}/project.json`,
};

export const jsonText = (data) => `${JSON.stringify(data, null, 2)}\n`;

// A short fingerprint of a file's text. It only has to change when the text does.
export function versionOf(text) {
  if (text == null) return null;
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${(b >>> 0).toString(16).padStart(8, '0')}${(a >>> 0).toString(16).padStart(8, '0')}`;
}

const allPartIds = (project) => (project?.sections ?? []).flatMap((s) => (s.parts ?? []).map((p) => p.id));

// The orders in an older project.json, as orders.json entries [id, order] with each item naming the
// project. An order already in `orders` (moved before) is skipped; one whose id is taken gets a new id.
function legacyOrders(project, ref, orders) {
  if (!Array.isArray(project?.orders)) return [];
  const taken = new Set(Object.keys(orders));
  const out = [];
  for (const { id, ...order } of project.orders) {
    const next = { ...order, items: (order.items ?? []).map((item) => ({ project: ref, ...item })) };
    if (Object.values(orders).some((o) => JSON.stringify(o) === JSON.stringify(next))) continue;
    const key = typeof id === 'string' && ID.test(id) && !taken.has(id) ? id : newId(taken);
    taken.add(key);
    out.push([key, next]);
  }
  return out;
}

export function createRecords(files) {
  const pathOf = (kind, ids) => {
    if (!PATHS[kind] || ids.length !== PATHS[kind].length || !ids.every((id) => ID.test(id))) return null;
    return PATHS[kind](...ids);
  };
  const dirs = (folder) =>
    files
      .dirs(folder)
      .filter((name) => !name.startsWith('.') && ID.test(name))
      .sort();

  // Returns { data, version }, with null for both when the record does not exist.
  function read(kind, ...ids) {
    const rel = pathOf(kind, ids);
    if (!rel) throw new RangeError(`No ${kind} record named ${ids.join('/')}`);
    const text = files.text(rel);
    if (text == null) return { data: null, version: null };
    const parsed = parseJson(text, rel);
    if (parsed.issues.length) throw new Invalid(parsed.issues);
    return { data: parsed.data, version: versionOf(text) };
  }

  // Validates and writes a record. `version` is what the caller read (null to create).
  function write(kind, ids, data, version) {
    const rel = pathOf(kind, ids);
    if (!rel) throw new RangeError(`No ${kind} record named ${ids.join('/')}`);
    if (version !== versionOf(files.text(rel))) throw new Conflict(read(kind, ...ids));
    const shops = kind === 'project' || kind === 'orders' ? (read('shops').data ?? {}) : undefined;
    const settings = kind === 'project' || kind === 'shops' ? (read('settings').data ?? {}) : undefined;
    const errors = check(kind, data, { file: rel, shops, settings }).filter((i) => i.level === 'error');
    if (errors.length) throw new Invalid(errors);
    const text = jsonText(data);
    files.save(rel, text);
    return { version: versionOf(text) };
  }

  // Deletes a project's folder, journal included, if it has not changed since `version` was read.
  function remove(kind, ids, version) {
    const rel = kind === 'project' && pathOf(kind, ids);
    if (!rel) throw new RangeError(`Only a project can be deleted, not ${kind} ${ids.join('/')}`);
    const current = files.text(rel);
    if (current == null) return;
    if (version !== versionOf(current)) throw new Conflict(read(kind, ...ids));
    files.drop(rel.slice(0, rel.lastIndexOf('/')));
  }

  // Groups and their projects, by id and name, with when each project file last changed.
  function list() {
    return dirs('').flatMap((group) => {
      const t = files.text(PATHS.group(group));
      if (t == null) return [];
      const name = parseJson(t, '').data?.name ?? group;
      const projects = dirs(group).flatMap((project) => {
        const rel = PATHS.project(group, project);
        const p = files.text(rel);
        if (p == null) return [];
        return [{ id: project, name: parseJson(p, '').data?.name ?? project, modified: files.modified(rel) }];
      });
      return [{ id: group, name, projects }];
    });
  }

  // Every record, parsed and checked. Used by validate and plan.
  function loadAll() {
    const issues = [];
    const load = (kind, ids, extra) => {
      const rel = pathOf(kind, ids);
      const text = files.text(rel);
      if (text == null) {
        issues.push({ level: 'error', file: rel, field: '', message: 'is missing' });
        return null;
      }
      const parsed = parseJson(text, rel);
      issues.push(...parsed.issues);
      if (parsed.data != null) issues.push(...check(kind, parsed.data, { file: rel, ...extra }));
      return parsed.data;
    };
    const settings = load('settings', []) ?? { currency: 'USD' };
    const shops = load('shops', [], { settings }) ?? {};
    const groups = list().map((t) => ({
      id: t.id,
      group: load('group', [t.id]),
      projects: t.projects.map((p) => ({ id: p.id, project: load('project', [t.id, p.id], { shops, settings }) })).filter((p) => p.project),
    }));
    const found = groups.filter((t) => t.group);
    const projects = new Map(found.flatMap((t) => t.projects.map((p) => [`${t.id}/${p.id}`, new Set(allPartIds(p.project))])));
    // A data folder with no orders yet has no orders.json.
    const orders = files.text(PATHS.orders()) == null ? {} : (load('orders', [], { shops, projects }) ?? {});
    // Orders an older Partfolio left in a project count too, until the app moves them (upgrade).
    for (const t of found) for (const p of t.projects) for (const [id, order] of legacyOrders(p.project, `${t.id}/${p.id}`, orders)) orders[id] = order;
    // So do Expected By dates an older Partfolio kept on parts and whole orders.
    moveExpected(orders, new Map(found.flatMap((t) => t.projects.map((p) => [`${t.id}/${p.id}`, p.project]))));
    return { settings, shops, orders, groups: found, issues };
  }

  // Moves orders an older Partfolio kept in each project.json into orders.json. An order whose id is
  // taken by another gets a new one. Safe to run any number of times. Returns the projects upgraded.
  function upgrade() {
    const moved = [];
    for (const { id: group, projects } of list())
      for (const { id: project } of projects) {
        const current = read('project', group, project);
        if (!Array.isArray(current.data?.orders)) continue;
        const orders = read('orders');
        const all = orders.data ?? {};
        for (const [id, order] of legacyOrders(current.data, `${group}/${project}`, all)) all[id] = order;
        write('orders', [], all, orders.version);
        const { orders: _, ...rest } = current.data;
        write('project', [group, project], rest, current.version);
        moved.push(`${group}/${project}`);
      }
    // Expected By dates an older Partfolio kept on parts and whole orders move onto order items.
    const orders = read('orders');
    const projects = list().flatMap((t) => t.projects.map((p) => [`${t.id}/${p.id}`, read('project', t.id, p.id)]));
    const changed = moveExpected(orders.data ?? {}, new Map(projects.map(([ref, r]) => [ref, r.data])));
    if (changed.orders) write('orders', [], orders.data, orders.version);
    for (const [ref, r] of projects)
      if (changed.projects.includes(ref)) {
        write('project', ref.split('/'), r.data, r.version);
        if (!moved.includes(ref)) moved.push(ref);
      }
    return moved;
  }

  const exists = () => files.text('settings.json') != null;

  // Adds the two files every data folder starts with. Leaves existing records alone.
  function init({ tax = 0 } = {}) {
    const created = [];
    if (!exists()) {
      write('settings', [], { currency: 'USD', homeTaxRate: tax }, null);
      created.push('settings.json');
    }
    if (read('shops').data == null) {
      write('shops', [], {}, null);
      created.push('shops.json');
    }
    return created;
  }

  return { read, write, remove, list, loadAll, upgrade, exists, init };
}
