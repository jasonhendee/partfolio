// Persistence for a garage kept as a folder of JSON files. Everything that touches the disk lives
// here, behind createStore(), so a hosted store with the same methods could replace it.
//
// Records: garage, vendors, thing (<thing>/subject.json), project (<thing>/<project>/project.json).
// Reads return { data, version }. A write names the version it was based on and fails with
// Conflict if the record changed since, so two editors never clobber each other.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ID, check, parseJson } from './garage.mjs';

export const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const resolveDataDir = (flag) => resolve(flag ?? process.env.GARAGE_DATA ?? join(appRoot, 'data'));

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
  garage: () => 'garage.json',
  vendors: () => 'vendors.json',
  thing: (thing) => `${thing}/subject.json`,
  project: (thing, project) => `${thing}/${project}/project.json`,
};
const CHECK_KIND = { garage: 'garage', vendors: 'vendors', thing: 'subject', project: 'project' };

const jsonText = (data) => `${JSON.stringify(data, null, 2)}\n`;
const versionOf = (text) => (text == null ? null : createHash('sha1').update(text).digest('hex').slice(0, 16));

export function createStore(dir) {
  const pathOf = (kind, ids) => {
    if (!PATHS[kind] || ids.length !== PATHS[kind].length || !ids.every((id) => ID.test(id))) return null;
    return PATHS[kind](...ids);
  };
  const readText = (rel) => (existsSync(join(dir, rel)) ? readFileSync(join(dir, rel), 'utf8') : null);
  const dirs = (rel) =>
    existsSync(join(dir, rel))
      ? readdirSync(join(dir, rel), { withFileTypes: true })
          .filter((d) => d.isDirectory() && !d.name.startsWith('.') && ID.test(d.name))
          .map((d) => d.name)
          .sort()
      : [];

  // Returns { data, version }, with null for both when the record does not exist.
  function read(kind, ...ids) {
    const rel = pathOf(kind, ids);
    if (!rel) throw new RangeError(`No ${kind} record named ${ids.join('/')}`);
    const text = readText(rel);
    if (text == null) return { data: null, version: null };
    const parsed = parseJson(text, rel);
    if (parsed.issues.length) throw new Invalid(parsed.issues);
    return { data: parsed.data, version: versionOf(text) };
  }

  // Validates and writes a record. `version` is what the caller read (null to create).
  function write(kind, ids, data, version) {
    const rel = pathOf(kind, ids);
    if (!rel) throw new RangeError(`No ${kind} record named ${ids.join('/')}`);
    const current = readText(rel);
    if (version !== versionOf(current)) throw new Conflict(read(kind, ...ids));
    const vendors = kind === 'project' ? (read('vendors').data ?? {}) : undefined;
    const errors = check(CHECK_KIND[kind], data, { file: rel, vendors }).filter((i) => i.level === 'error');
    if (errors.length) throw new Invalid(errors);
    const path = join(dir, rel);
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, jsonText(data));
    renameSync(tmp, path);
    return { version: versionOf(jsonText(data)) };
  }

  // Things and their projects, by id and name.
  function list() {
    return dirs('').flatMap((thing) => {
      const t = readText(PATHS.thing(thing));
      if (t == null) return [];
      const name = parseJson(t, '').data?.name ?? thing;
      const projects = dirs(thing).flatMap((project) => {
        const p = readText(PATHS.project(thing, project));
        return p == null ? [] : [{ id: project, name: parseJson(p, '').data?.name ?? project }];
      });
      return [{ id: thing, name, projects }];
    });
  }

  // Every record, parsed and checked. Used by validate and plan.
  function loadAll() {
    const issues = [];
    const load = (kind, ids, extra) => {
      const rel = pathOf(kind, ids);
      const text = readText(rel);
      if (text == null) {
        issues.push({ level: 'error', file: rel, field: '', message: 'is missing' });
        return null;
      }
      const parsed = parseJson(text, rel);
      issues.push(...parsed.issues);
      if (parsed.data != null) issues.push(...check(CHECK_KIND[kind], parsed.data, { file: rel, ...extra }));
      return parsed.data;
    };
    const garage = load('garage', []) ?? { currency: 'USD' };
    const vendors = load('vendors', []) ?? {};
    const things = list().map((t) => ({
      id: t.id,
      thing: load('thing', [t.id]),
      projects: t.projects.map((p) => ({ id: p.id, project: load('project', [t.id, p.id], { vendors }) })).filter((p) => p.project),
    }));
    return { garage, vendors, things: things.filter((t) => t.thing), issues };
  }

  const exists = () => existsSync(join(dir, 'garage.json'));

  // Creates an empty garage as its own git repo. Leaves existing records alone.
  function init({ tax = 0 } = {}) {
    const created = [];
    if (!exists()) {
      write('garage', [], { currency: 'USD', homeTaxRate: tax }, null);
      created.push('garage.json');
    }
    if (read('vendors').data == null) {
      write('vendors', [], {}, null);
      created.push('vendors.json');
    }
    if (!existsSync(join(dir, '.git'))) {
      try {
        execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
        created.push('a git repo');
      } catch {
        // Git is optional; the garage works without it.
      }
    }
    return created;
  }

  return { dir, read, write, list, loadAll, exists, init };
}
