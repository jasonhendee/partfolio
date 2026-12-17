// The web app's copy of your data: the files in your private GitHub repo, kept in this browser
// together with the changes that are not backed up yet. Back up puts those changes on GitHub as
// one commit. The key and the copy never leave this browser except to go to api.github.com.
import { mergeText } from '../../lib/merge.mjs';
import { createRecords } from '../../lib/records.mjs';

const AUTH = 'partfolio:auth';
const COPY = 'partfolio:copy';
const DEMO = 'partfolio:demo';

// { repo: 'owner/name', branch, token }, { demo: true } in the demo, or null before connecting.
export const connection = () => JSON.parse(localStorage.getItem(AUTH) ?? 'null');

// The files changed both here and on GitHub since the last back up.
export class Clash extends Error {
  constructor(paths) {
    super(`These changed on GitHub too: ${paths.join(', ')}`);
    this.paths = paths;
  }
}

async function github(auth, method, path, body, raw) {
  let res;
  try {
    res = await fetch(`https://api.github.com/repos/${auth.repo}${path}`, {
      method,
      cache: 'no-store',
      headers: {
        authorization: `Bearer ${auth.token}`,
        accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error("Can't reach GitHub. Check your connection, then try again."), { status: 0 });
  }
  if (res.ok) return raw ? res.text() : res.json();
  const message =
    res.status === 401
      ? "GitHub didn't accept your key. It may have expired or been deleted. Make a new one and connect again."
      : res.status === 403 || res.status === 404
        ? `Your key can't open ${auth.repo}. Check that the key includes that repo, with Contents set to Read and write.`
        : `GitHub said: ${(await res.json().catch(() => ({}))).message ?? res.status}`;
  throw Object.assign(new Error(message), { status: res.status });
}

const blank = (auth) => ({ repo: auth?.repo, head: null, tree: null, shas: {}, base: {}, local: {}, modified: {}, since: null, clash: [] });

// The demo's copy starts as the sample files, standing in for what GitHub would have.
function sample(files) {
  const now = new Date().toISOString();
  const paths = Object.keys(files);
  return { ...blank(null), shas: Object.fromEntries(paths.map((p) => [p, 'sample'])), base: { ...files }, modified: Object.fromEntries(paths.map((p) => [p, now])) };
}

const bytesToBase64 = (text) => {
  let binary = '';
  for (const b of new TextEncoder().encode(text)) binary += String.fromCharCode(b);
  return btoa(binary);
};
const urlPath = (p) => p.split('/').map(encodeURIComponent).join('/');

// `sampleFiles` holds the demo's files by path, for when this browser is in the demo.
export function createCopy(auth = connection(), sampleFiles = {}) {
  const key = auth?.demo ? DEMO : COPY;
  const stored = JSON.parse(localStorage.getItem(key) ?? 'null');
  let copy = auth?.demo ? (stored ?? sample(sampleFiles)) : stored?.repo === auth?.repo ? stored : blank(auth);
  const persist = () => localStorage.setItem(key, JSON.stringify(copy));
  const now = () => new Date().toISOString();
  const pending = () => Object.keys(copy.local);
  const onGitHub = (p) => p in copy.shas;
  const exists = (p) => (p in copy.local ? copy.local[p] != null : onGitHub(p));
  const settle = () => {
    copy.clash = copy.clash.filter((p) => p in copy.local);
    copy.since = pending().length ? (copy.since ?? now()) : null;
    persist();
  };

  function change(p, text) {
    const remote = onGitHub(p) ? copy.base[p] : null;
    if (text === remote) delete copy.local[p];
    else copy.local[p] = text;
    if (text != null) copy.modified[p] = now();
    settle();
  }

  const records = createRecords({
    text: (p) => (p in copy.local ? copy.local[p] : (copy.base[p] ?? null)),
    save: change,
    drop(folder) {
      for (const p of new Set([...Object.keys(copy.shas), ...pending()])) if (p.startsWith(`${folder}/`) && exists(p)) change(p, null);
    },
    dirs(folder) {
      const prefix = folder ? `${folder}/` : '';
      const names = new Set();
      for (const p of new Set([...Object.keys(copy.shas), ...pending()])) {
        const rest = p.slice(prefix.length);
        if (p.startsWith(prefix) && rest.includes('/') && exists(p)) names.add(rest.slice(0, rest.indexOf('/')));
      }
      return [...names];
    },
    modified: (p) => copy.modified[p] ?? new Date(0).toISOString(),
  });

  async function remoteHead() {
    try {
      return (await github(auth, 'GET', `/git/ref/heads/${auth.branch}`)).object.sha;
    } catch (e) {
      if (e.status === 404 || e.status === 409) return null;
      throw e;
    }
  }

  // Brings in what changed on GitHub, such as edits from another device or an agent. A file changed
  // both there and here is merged field by field, the newer edit winning where both changed the same
  // field; one that can't be merged keeps this browser's version and is listed in copy.clash. True
  // when anything came in.
  async function pull() {
    const head = await remoteHead();
    if (head === copy.head) return false;
    const first = copy.head == null;
    const commit = head && (await github(auth, 'GET', `/git/commits/${head}`));
    const listing = commit ? (await github(auth, 'GET', `/git/trees/${commit.tree.sha}?recursive=1`)).tree : [];
    const shas = Object.fromEntries(listing.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
    const clash = new Set(copy.clash);
    for (const [p, sha] of Object.entries(shas)) {
      if (copy.shas[p] === sha) continue;
      // What this browser last had from GitHub, and when it changed the file itself, for merging.
      const old = copy.base[p];
      const editedHere = copy.modified[p] ?? '';
      const text = p.endsWith('.json') ? await github(auth, 'GET', `/git/blobs/${sha}`, null, true) : undefined;
      if (text !== undefined) copy.base[p] = text;
      copy.modified[p] = commit.committer.date;
      if (first && p.endsWith('/project.json')) {
        const [last] = await github(auth, 'GET', `/commits?path=${encodeURIComponent(p)}&sha=${head}&per_page=1`);
        if (last) copy.modified[p] = last.commit.committer.date;
      }
      if (p in copy.local) {
        const merged = text === undefined ? null : mergeText(p, old, copy.local[p], text, editedHere > commit.committer.date ? 'mine' : 'theirs');
        if (merged == null) clash.add(p);
        else if (merged === text) delete copy.local[p];
        else copy.local[p] = merged;
      }
    }
    for (const p of Object.keys(copy.shas)) {
      if (p in shas) continue;
      delete copy.base[p];
      if (copy.local[p] === null) delete copy.local[p];
      else if (p in copy.local) clash.add(p);
    }
    Object.assign(copy, { head, tree: commit?.tree.sha ?? null, shas, clash: [...clash] });
    settle();
    return true;
  }

  function status() {
    return { repo: true, remote: true, changed: pending().length, ahead: 0, since: copy.since, clash: copy.clash };
  }

  // Puts every change on GitHub as one commit. When a file changed there too, it stops with Clash
  // unless `keep` says whose version wins: 'mine' or 'github'.
  async function push(keep) {
    await pull();
    if (copy.clash.length) {
      if (!keep) throw new Clash(copy.clash);
      if (keep === 'github') for (const p of copy.clash) delete copy.local[p];
      copy.clash = [];
      settle();
    }
    const paths = pending();
    if (!paths.length) return status();
    const message = `Partfolio backup ${now().slice(0, 16).replace('T', ' ')}`;
    let { head, tree } = copy;
    const rest = [...paths];
    if (!head) {
      // An empty repo has no commit to build on, so the first file goes in on its own.
      const p = rest.splice(rest.findIndex((x) => copy.local[x] != null), 1)[0];
      const made = await github(auth, 'PUT', `/contents/${urlPath(p)}`, { message, content: bytesToBase64(copy.local[p]), branch: auth.branch });
      ({ sha: head, tree: { sha: tree } } = made.commit);
    }
    if (rest.length) {
      const entries = rest.map((p) => ({ path: p, mode: '100644', type: 'blob', ...(copy.local[p] == null ? { sha: null } : { content: copy.local[p] }) }));
      const made = await github(auth, 'POST', '/git/trees', { base_tree: tree, tree: entries });
      const commit = await github(auth, 'POST', '/git/commits', { message, tree: made.sha, parents: [head] });
      try {
        await github(auth, 'PATCH', `/git/refs/heads/${auth.branch}`, { sha: commit.sha, force: false });
      } catch (e) {
        if (e.status !== 422) throw e;
        return push(keep);
      }
    }
    for (const p of paths) {
      if (copy.local[p] == null) delete copy.base[p];
      else copy.base[p] = copy.local[p];
    }
    const kept = { ...copy.local };
    copy.local = {};
    try {
      await pull();
    } catch (e) {
      copy.local = kept;
      settle();
      throw e;
    }
    return status();
  }

  // The demo has no GitHub behind it: nothing comes in, and there is nowhere to back up to.
  if (auth?.demo) return { records, pull: async () => false, push: async () => ({ repo: false }), status: () => ({ repo: false }), pending: () => 0 };
  return { records, pull, push, status, pending: () => pending().length };
}

// Opens the demo in this browser, from the sample, with no GitHub account.
export function startDemo() {
  localStorage.removeItem(DEMO);
  localStorage.setItem(AUTH, JSON.stringify({ demo: true }));
}

// Puts the demo back to the sample.
export const resetDemo = () => localStorage.removeItem(DEMO);

// Checks the repo and key, then remembers them in this browser. Refuses a public repo.
export async function connect(repo, token) {
  const auth = { repo, token, branch: 'main' };
  const info = await github(auth, 'GET', '');
  if (!info.private) throw new Error(`${repo} is public, so anyone could read your data. Make it private on GitHub first.`);
  if (!info.permissions?.push) throw new Error(`Your key can read ${repo} but not change it. Set Contents to Read and write.`);
  auth.branch = info.default_branch ?? 'main';
  localStorage.setItem(AUTH, JSON.stringify(auth));
  return auth;
}

// Forgets the key and this browser's copy, changes that are not backed up included.
export function disconnect() {
  localStorage.removeItem(AUTH);
  localStorage.removeItem(COPY);
  localStorage.removeItem(DEMO);
}
