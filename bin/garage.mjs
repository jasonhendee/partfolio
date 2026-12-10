#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { allParts, plan } from '../lib/garage.mjs';
import { appRoot, createStore, resolveDataDir } from '../lib/store.mjs';
import { startServer } from '../lib/server.mjs';

const USAGE = `Usage: garage [command] [--data DIR]

  ui [--port 4141] [--no-open]   open the app in your browser (the default)
  plan <thing>/<project> [--json]   the buy plan: which vendor gets which parts, with totals
  validate                       check every file; exits 1 on errors
  list                           things and their projects
  init [--tax 0.091]             create an empty garage folder

The data folder is ./data next to the app, or GARAGE_DATA, or --data DIR.`;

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
  if (!store.exists()) fail(`No garage at ${store.dir}. Run: node bin/garage.mjs init`);
  return store.loadAll();
}

const money = (n, currency) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);

const commands = {
  ui() {
    if (!store.exists()) {
      store.init();
      console.log(`Created a new garage at ${store.dir}`);
    }
    const port = Number(flags.port ?? 4141);
    startServer({
      appRoot,
      store,
      port,
      onListening() {
        const url = `http://localhost:${port}/`;
        console.log(`Garage is running at ${url} (data: ${store.dir}). Keep this window open; press Ctrl+C to stop.`);
        if (flags['no-open']) return;
        const [cmd, ...rest] = process.platform === 'darwin' ? ['open'] : process.platform === 'win32' ? ['cmd', '/c', 'start', ''] : ['xdg-open'];
        execFile(cmd, [...rest, url], () => {});
      },
    });
  },

  plan() {
    if (!ref) fail('Usage: garage plan <thing>/<project> [--json]');
    const loaded = loadOrFail();
    const [thingId, projectId] = ref.split('/');
    const project = loaded.things.find((t) => t.id === thingId)?.projects.find((p) => p.id === projectId)?.project;
    if (!project) fail(`No project "${ref}". Run: node bin/garage.mjs list`);
    const errors = loaded.issues.filter((i) => i.level === 'error');
    if (errors.length) fail(`Fix these first (node bin/garage.mjs validate):\n${errors.map((e) => `  ${e.file} ${e.field}: ${e.message}`).join('\n')}`);
    const result = plan(loaded.garage, loaded.vendors, project);
    if (flags.json) return console.log(JSON.stringify(result, null, 2));

    const $ = (n) => money(n, loaded.garage.currency);
    const parts = Object.fromEntries(allParts(project).map((p) => [p.id, p]));
    const pad = (s, n) => String(s).padStart(n);
    console.log(`${project.name}\n`);
    for (const cart of result.carts) {
      const note = { used: ' (amounts from your cart)', stale: ' (cart totals stale, estimated)' }[cart.cartOverride] ?? '';
      console.log(`${loaded.vendors[cart.vendor].name}${note}`);
      for (const item of cart.items) {
        const p = parts[item.part];
        const fees = item.fees ? ` +${$(item.fees)} fees` : '';
        console.log(`  ${item.qty} x ${p.name}${p.partNumber ? ` (${p.partNumber})` : ''} @ ${$(item.price)}${fees}`);
      }
      for (const [label, key] of [['Items', 'subtotal'], ['Tax', 'tax'], ['Fees', 'fees'], ['Shipping', 'shipping'], ['Total', 'total']]) {
        console.log(`  ${label.padEnd(10)}${pad($(cart[key]), 12)}`);
      }
      console.log('');
    }
    if (!result.carts.length) console.log('Nothing left to buy.\n');
    console.log(`Remaining ${pad($(result.remaining), 12)}`);
    console.log(`Spent     ${pad($(result.spent), 12)}`);
    console.log(`Together  ${pad($(result.remaining + result.spent), 12)}`);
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
    if (!store.exists()) fail(`No garage at ${store.dir}. Run: node bin/garage.mjs init`);
    const things = store.list();
    if (!things.length) console.log('Nothing here yet.');
    for (const t of things) {
      console.log(`${t.id}  ${t.name}`);
      for (const p of t.projects) console.log(`  ${t.id}/${p.id}  ${p.name}`);
    }
  },

  init() {
    const tax = flags.tax === undefined ? 0 : Number(flags.tax);
    if (!(tax >= 0 && tax <= 1)) fail('--tax must be a rate from 0 to 1, such as 0.091');
    const created = store.init({ tax });
    console.log(created.length ? `Created ${created.join(', ')} in ${store.dir}` : `A garage already exists at ${store.dir}`);
  },
};

if (flags.help || flags.h || !commands[command]) {
  console.log(USAGE);
  if (!flags.help && !flags.h) process.exitCode = 1;
} else commands[command]();
