// Checks the web app's GitHub sync (app/src/github.js) against the real GitHub API, playing two
// devices. It wipes the repo it is given, so use a throwaway private repo.
// Run: PARTFOLIO_SANDBOX=owner/repo GITHUB_TOKEN=$(gh auth token) node test/github-live.mjs
import assert from 'node:assert/strict';
import { Clash, connect, createCopy } from '../app/src/github.js';
const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const A = store(), B = store();
const as = (s) => (globalThis.localStorage = s);
const repo = process.env.PARTFOLIO_SANDBOX;
const token = process.env.GITHUB_TOKEN;
if (!repo || !token) throw new Error('Set PARTFOLIO_SANDBOX=owner/repo and GITHUB_TOKEN.');
const gh = (method, path, body) => fetch(`https://api.github.com/repos/${repo}${path}`, { method, headers: { authorization: `Bearer ${token}` }, body: body && JSON.stringify(body) }).then((r) => (r.ok ? r.json() : null));
// Starts from a repo holding only a readme, so every run sees the same thing. GitHub refuses an
// empty tree, so a brand-new empty repo is the only way to test the very first back up.
const head = await gh('GET', '/git/ref/heads/main');
if (head) {
  const only = await gh('POST', '/git/trees', { tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: 'Sandbox for test/github-live.mjs\n' }] });
  const commit = await gh('POST', '/git/commits', { message: 'Reset for github-live', tree: only.sha, parents: [] });
  await gh('PATCH', '/git/refs/heads/main', { sha: commit.sha, force: true });
}
const raw = async (p) => { const r = await fetch(`https://api.github.com/repos/${repo}/contents/${p}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github.raw+json' }, cache: 'no-store' }); return r.ok ? r.text() : null; };

as(A); await connect(repo, token); const a = createCopy();
await a.pull();
assert.equal(a.records.exists(), false, 'a new repo has no settings');
a.records.init({ tax: 0.05 });
assert.equal(a.status().changed, 2); assert.ok(a.status().since);
await a.push();
assert.equal(a.status().changed, 0); assert.equal(a.status().since, null);
assert.match(await raw('settings.json'), /"homeTaxRate": 0.05/, 'first back up reaches an empty repo');
assert.equal((await raw('shops.json')).trim(), '{}');
console.log(`ok: first back up into ${head ? 'a reset' : 'an empty'} repo`);

a.records.write('group', ['truck'], { name: 'Truck' }, null);
a.records.write('project', ['truck', 'brakes'], { name: 'Brakes', added: '2026-12-11', shops: [], sections: [], orders: [] }, null);
await a.push();
assert.match(await raw('truck/brakes/project.json'), /"Brakes"/);
console.log('ok: new group and project backed up');

as(B); await connect(repo, token); const b = createCopy();
await b.pull();
assert.deepEqual(b.records.list().map((g) => [g.id, g.projects.map((p) => p.id)]), [['truck', ['brakes']]], 'second device sees the project');
const pb = b.records.read('project', 'truck', 'brakes');
b.records.write('project', ['truck', 'brakes'], { ...pb.data, name: 'Brakes (B)', added: '2026-12-01' }, pb.version);
await b.push();
console.log('ok: second device edited and backed up');

as(A);
const pa = a.records.read('project', 'truck', 'brakes');
a.records.write('project', ['truck', 'brakes'], { ...pa.data, name: 'Brakes (A)', sections: [{ name: 'Front', parts: [] }] }, pa.version);
a.records.write('shops', [], { rockauto: { name: 'RockAuto', tax: 'home' } }, a.records.read('shops').version);
await a.push();
{
  const merged = JSON.parse(await raw('truck/brakes/project.json'));
  assert.equal(merged.name, 'Brakes (A)', 'where both changed the same field, the newer edit wins');
  assert.equal(merged.added, '2026-12-01', "the other device's edit to another field survives");
  assert.deepEqual(merged.sections, [{ name: 'Front', parts: [] }], 'and so does this one');
}
assert.match(await raw('shops.json'), /RockAuto/, 'the rest backs up too');
console.log('ok: a file changed on two devices merges');

// A project deleted on one device while edited on the other can't merge, so the owner picks.
as(B); await b.pull();
b.records.remove('project', ['truck', 'brakes'], b.records.read('project', 'truck', 'brakes').version);
await b.push();
as(A);
const p2 = a.records.read('project', 'truck', 'brakes');
a.records.write('project', ['truck', 'brakes'], { ...p2.data, name: 'Brakes (A2)' }, p2.version);
await assert.rejects(a.push(), (e) => e instanceof Clash && e.paths.join() === 'truck/brakes/project.json');
assert.equal(await raw('truck/brakes/project.json'), null, 'a clash pushes nothing');
await a.push('mine');
assert.match(await raw('truck/brakes/project.json'), /Brakes \(A2\)/, 'keep mine brings it back');
console.log('ok: clash detected; keep mine works');

await fetch(`https://api.github.com/repos/${repo}/contents/truck/brakes/journal.md`, { method: 'PUT', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ message: 'journal', content: btoa('## 2026-12-11: note\n') }) });
await a.pull();
const p3 = a.records.read('project', 'truck', 'brakes');
a.records.remove('project', ['truck', 'brakes'], p3.version);
assert.deepEqual(a.records.list()[0].projects, [], 'deleted locally');
await a.push();
assert.equal(await raw('truck/brakes/project.json'), null); assert.equal(await raw('truck/brakes/journal.md'), null, 'journal goes with the project');
console.log('ok: deleting a project removes its folder on GitHub');

const fresh = store(); as(fresh); await connect(repo, token); const c = createCopy(); await c.pull();
assert.deepEqual(c.records.list(), [{ id: 'truck', name: 'Truck', projects: [] }]);
console.log('ok: a fresh browser matches GitHub');
