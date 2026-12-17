// The page's only link to storage: the JSON API in lib/api.mjs. The local app asks its server; the
// web app answers it here, over the browser's copy of the GitHub repo (github.js). Records are cached
// with the version they were read at. An edit is a function that changes the record in place, or returns a new record when
// there is none yet. If the record changed elsewhere since it was read, the server refuses, and the
// edit is applied again to the fresh copy.

import { respond } from '../../lib/api.mjs';
import { connection, createCopy } from './github.js';
import { SAMPLE } from './sample.js';

// True in the web app, which keeps your data in your own GitHub repo instead of on a local server.
export const HOSTED = import.meta.env.VITE_HOSTED === '1';

const records = new Map();
let copy;

// Opens this browser's copy of the repo and brings in what changed on GitHub. Web app only.
export async function open() {
  copy = createCopy(connection(), SAMPLE);
  try {
    await copy.pull();
  } catch (e) {
    return e;
  }
  return null;
}

// Fills an empty repo with the two files every data folder starts with, and backs them up.
export async function setUp() {
  if (copy.records.exists()) return;
  copy.records.init();
  await copy.push();
}

// A newer web app was published since this page loaded.
async function newerBuild() {
  const res = await fetch(`${import.meta.env.BASE_URL}build.json`, { cache: 'no-store' }).catch(() => null);
  const json = res?.ok ? await res.json() : null;
  return Boolean(json && json.build !== import.meta.env.VITE_BUILD);
}

// Deletes a record read earlier. Refused if it changed on disk since.
export async function remove(path) {
  const record = records.get(path) ?? (await load(path), records.get(path));
  const { status, json } = await call('DELETE', path, { version: record.version });
  if (status !== 200) throw status === 409 ? new Error('It changed on disk since you opened it. Look again, then delete.') : problem(json);
  records.delete(path);
  saved();
}

// Tells the page a file changed, so the Back up button can look again.
const saved = () => window.dispatchEvent(new Event('partfolio:saved'));

// True when Partfolio was updated after it started, so it needs a restart.
export async function appStale() {
  const { status, json } = await call('GET', 'app');
  return status === 200 ? json.stale : status === 404;
}

// What is not on GitHub yet, and backing it up. See lib/backup.mjs.
export async function backupStatus() {
  const { status, json } = await call('GET', 'backup');
  return status === 200 ? json : { repo: false };
}

// `keep` settles files changed both here and on GitHub: 'mine' or 'github'. Web app only.
export async function backup(keep) {
  const { status, json } = await call('POST', 'backup', keep && { keep });
  if (status !== 200) throw Object.assign(new Error(json.error), { clash: json.clash });
  return json;
}

// Every edit the owner made in this window, for Cmd+Z and Cmd+Shift+Z. Each step holds the whole
// record before and after, so undo puts the file back exactly.
const undone = [];
const done = [];

async function call(method, path, body) {
  if (HOSTED) {
    const backup = {
      status: () => copy.status(),
      run: () => copy.push(body?.keep),
    };
    const [status, json] = await respond({ records: copy.records, backup, stale: newerBuild }, method, path, body).catch((e) => [500, { error: e.message, clash: e.paths }]);
    return { status, json: structuredClone(json) };
  }
  const res = await fetch(`/api/${path}`, {
    method,
    headers: { 'X-Partfolio': '1', 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

const problem = (json) => new Error(json.errors ? json.errors.map((e) => `${e.file} ${e.field}: ${e.message}`).join('\n') : json.error);

export async function load(path) {
  const { status, json } = await call('GET', path);
  if (status !== 200) throw problem(json);
  if (path !== 'list') records.set(path, json);
  return path === 'list' ? json : json.data;
}

export async function edit(path, change) {
  let record = records.get(path) ?? { data: null, version: null };
  for (let attempt = 0; attempt < 3; attempt++) {
    const draft = structuredClone(record.data);
    const created = change(draft);
    const next = record.data == null ? created : draft;
    const { status, json } = await call('PUT', path, { data: next, version: record.version });
    if (status === 200) {
      records.set(path, { data: next, version: json.version });
      saved();
      if (record.data != null) {
        done.push({ path, before: record.data, after: next });
        if (done.length > 100) done.shift();
        undone.length = 0;
      }
      return next;
    }
    if (status !== 409) throw problem(json);
    record = json;
    records.set(path, record);
  }
  throw new Error('The file keeps changing on disk. Try again.');
}

// Puts a record back to `to`, but only while it still holds `from`: never over a change made elsewhere.
async function swap(path, from, to) {
  const record = records.get(path);
  if (JSON.stringify(record?.data) === JSON.stringify(from)) {
    const { status, json } = await call('PUT', path, { data: to, version: record.version });
    if (status === 200) {
      records.set(path, { data: to, version: json.version });
      return saved();
    }
    if (status !== 409) throw problem(json);
  }
  await refresh();
  throw new Error('That file changed since, so this step can no longer be undone.');
}

// Undoes or redoes the latest step. False when there is nothing to do.
export async function undo() {
  const step = done.pop();
  if (!step) return false;
  await swap(step.path, step.after, step.before);
  undone.push(step);
  return true;
}

export async function redo() {
  const step = undone.pop();
  if (!step) return false;
  await swap(step.path, step.before, step.after);
  done.push(step);
  return true;
}

// Re-reads every cached record. True when any changed on disk, or on GitHub in the web app.
export async function refresh() {
  if (HOSTED) await copy.pull().catch(() => {});
  let changed = false;
  for (const [path, record] of records) {
    const { status, json } = await call('GET', path);
    if (status === 200 && json.version !== record.version) {
      records.set(path, json);
      changed = true;
    }
  }
  return changed;
}
