#!/usr/bin/env node
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PART, kindOf, kindsOf, orderedParts, plan, projectOrders } from '../lib/partfolio.mjs';
import { appRoot, createStore, resolveDataDir } from '../lib/store.mjs';
import { createBackup } from '../lib/backup.mjs';
import { startServer } from '../lib/server.mjs';

const USAGE = `Usage: partfolio [command] [--data DIR]

  ui [--port 4141] [--no-open]   open the app in your browser (the default)
  plan <group>/<project> [--json]   each part's cheapest shop and each shop's total
  validate                       check every file; exits 1 on errors
  list                           groups and their projects
  init [--tax 0.091]             create an empty data folder

The data folder is ./data next to the app, or PARTFOLIO_DATA, or --data DIR.`;

const args = process.argv.slice(2);
const flags = {};
const positional = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--json' || a === '--no-open' || a === '--help' || a === '-h') flags[a.replace(/^-+/, '')] = true;
  else if (a.startsWith('--')) flags[a.slice(2)] = args[++i];
  else positional.push(a);
}
const [command = 'ui', ref] = positional;
const store = createStore(resolveDataDir(flags.data));

function fail(message) {
  console.error(message);
  process.exit(1);
}

function loadOrFail() {
  if (!store.exists()) fail(`No data at ${store.dir}. Run: node bin/partfolio.mjs init`);
  return store.loadAll();
}

// The browser app is built from its source into app/dist. Build it when that is missing or older
// than the source, such as after an update.
function ensureBuilt() {
  const newest = (p) => {
    if (!existsSync(p)) return 0;
    const s = statSync(p);
    return s.isDirectory() ? Math.max(0, ...readdirSync(p).map((n) => newest(join(p, n)))) : s.mtimeMs;
  };
  const built = newest(join(appRoot, 'app/dist/index.html'));
  const source = Math.max(...['app/src', 'app/index.html', 'lib', 'assets', 'vite.config.js', 'package-lock.json'].map((p) => newest(join(appRoot, p))));
  if (built >= source) return;
  const vite = join(appRoot, 'node_modules/vite/bin/vite.js');
  if (!existsSync(vite)) fail(`The app needs building first. In ${appRoot}, run: npm install, then npm run build`);
  console.log('Building the app...');
  execFileSync(process.execPath, [vite, 'build', '--logLevel', 'warn'], { cwd: appRoot, stdio: 'inherit' });
}

const money = (n, currency) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);

const commands = {
  ui() {
    if (!store.exists()) {
      store.init();
      console.log(`Created a new data folder at ${store.dir}`);
    }
    ensureBuilt();
    const port = Number(flags.port ?? 4141);
    startServer({
      appRoot,
      store,
      backup: createBackup(store.dir),
      port,
      onListening() {
        const url = `http://localhost:${port}/`;
        console.log(`Partfolio is running at ${url} (data: ${store.dir}). Keep this window open; press Ctrl+C to stop.`);
        if (flags['no-open']) return;
        const [cmd, ...rest] = process.platform === 'darwin' ? ['open'] : process.platform === 'win32' ? ['cmd', '/c', 'start', ''] : ['xdg-open'];
        execFile(cmd, [...rest, url], () => {});
      },
    });
  },

  plan() {
    if (!ref) fail('Usage: partfolio plan <group>/<project> [--json]');
    const loaded = loadOrFail();
    const [groupId, projectId] = ref.split('/');
    const project = loaded.groups.find((t) => t.id === groupId)?.projects.find((p) => p.id === projectId)?.project;
    if (!project) fail(`No project "${ref}". Run: node bin/partfolio.mjs list`);
    const errors = loaded.issues.filter((i) => i.level === 'error');
    if (errors.length) fail(`Fix these first (node bin/partfolio.mjs validate):\n${errors.map((e) => `  ${e.file} ${e.field}: ${e.message}`).join('\n')}`);
    const orders = projectOrders(loaded.orders, ref);
    const result = plan(loaded.settings, loaded.shops, project, orders);
    if (flags.json) return console.log(JSON.stringify(result, null, 2));

    const $ = (n) => money(n, loaded.settings.currency);
    const name = (id) => loaded.shops[id]?.name ?? id;
    const ordered = orderedParts(orders);
    // A row that isn't a part says what it is, such as [Service].
    const kindTag = (p) => (kindOf(p) === PART.id ? '' : ` [${kindsOf(loaded.settings).find((k) => k.id === kindOf(p))?.name ?? kindOf(p)}]`);
    const rows = [['Part', 'Qty', 'Best at', 'Each', 'Amount'], ...project.sections.flatMap((section, si) => [
      result.sections[si].amount ? [section.name, '', '', '', $(result.sections[si].amount)] : [section.name],
      ...section.parts.map((p) => {
        const best = result.best[p.id];
        const status = best ? [name(best.shop), $(best.unit), $(best.amount)] : [ordered.has(p.id) ? `ordered at ${name(ordered.get(p.id).shop)}` : p.qty > 0 ? 'no price' : 'not buying', '', ''];
        return [`  ${p.name}${kindTag(p)}${p.partNumber ? ` (${p.partNumber})` : ''}`, String(p.qty), ...status];
      }),
      [''],
    ])];
    rows.push(['Shop totals', '', '', 'Shipping', 'Total']);
    for (const [id, t] of Object.entries(result.shops)) rows.push([`  ${name(id)}`, '', '', $(t.shipping), $(t.total)]);
    if (!Object.keys(result.shops).length) rows.push(['  Nothing left to buy.']);
    if (Object.keys(result.ordered).length) {
      rows.push([''], ['Ordered', '', '', 'Shipping', 'Total']);
      for (const [id, t] of Object.entries(result.ordered)) rows.push([`  ${name(id)} (${t.orders === 1 ? '1 order' : `${t.orders} orders`})`, '', '', $(t.shipping), $(t.total)]);
    }
    rows.push([''], ['Remaining', '', '', '', $(result.remaining)], ['Spent', '', '', '', $(result.spent)]);
    const widths = [0, 1, 2, 3, 4].map((i) => Math.max(...rows.filter((r) => r.length > 1).map((r) => (r[i] ?? '').length)));
    console.log(`${project.name}\n`);
    for (const r of rows) console.log(r.length === 1 ? r[0] : [r[0].padEnd(widths[0]), r[1].padStart(Math.max(3, widths[1])), (r[2] ?? '').padEnd(widths[2]), (r[3] ?? '').padStart(widths[3]), (r[4] ?? '').padStart(widths[4])].join('  ').trimEnd());
    if (result.warnings.length) console.log(`\nWarnings:\n${result.warnings.map((w) => `  ${w}`).join('\n')}`);
  },

  validate() {
    const { issues } = loadOrFail();
    for (const i of issues) console.log(`${i.level === 'error' ? 'Error' : 'Warning'}: ${i.file}${i.field ? ` ${i.field}` : ''}: ${i.message}`);
    const errors = issues.filter((i) => i.level === 'error').length;
    console.log(errors ? `${errors} error(s).` : 'OK');
    if (errors) process.exitCode = 1;
  },

  list() {
    if (!store.exists()) fail(`No data at ${store.dir}. Run: node bin/partfolio.mjs init`);
    const groups = store.list();
    if (!groups.length) console.log('Nothing here yet.');
    for (const t of groups) {
      console.log(`${t.id}  ${t.name}`);
      for (const p of t.projects) console.log(`  ${t.id}/${p.id}  ${p.name}`);
    }
  },

  init() {
    const tax = flags.tax === undefined ? 0 : Number(flags.tax);
    if (!(tax >= 0 && tax <= 1)) fail('--tax must be a rate from 0 to 1, such as 0.091');
    const created = store.init({ tax });
    console.log(created.length ? `Created ${created.join(', ')} in ${store.dir}` : `Data already exists at ${store.dir}`);
  },
};

if (flags.help || flags.h || !commands[command]) {
  console.log(USAGE);
  if (!flags.help && !flags.h) process.exitCode = 1;
} else commands[command]();
