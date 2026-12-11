#!/usr/bin/env node
// Keeps personal data out of the app repo, so it can be shared or made public at any time.
//
//   node tools/privacy-check.mjs --staged       files staged for commit (pre-commit hook)
//   node tools/privacy-check.mjs --message F    a commit message file (commit-msg hook)
//   node tools/privacy-check.mjs --all          every tracked file (CI, npm test)
//   node tools/privacy-check.mjs --push         commits about to be pushed (pre-push hook; reads git's stdin)
//
// It looks for two kinds of things:
//   1. Values taken from the owner's private data in data/ (group and project names,
//      local store names and street addresses). Only available where data/ exists.
//   2. Patterns that are never welcome in a public repo: email addresses, VINs, access tokens,
//      private keys, and anything under data/.
// Fictional values that must be allowed go in .privacy-allow, one per line.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const allowed = new Set(
  existsSync(join(root, '.privacy-allow'))
    ? readFileSync(join(root, '.privacy-allow'), 'utf8').split('\n').map((l) => l.trim().toLowerCase()).filter((l) => l && !l.startsWith('#'))
    : [],
);

const PATTERNS = [
  { what: 'an email address', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ok: (m) => /@users\.noreply\.github\.com$|@example\.(com|org)$/i.test(m) },
  { what: 'a VIN', re: /\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{17}\b/g },
  { what: 'a GitHub token', re: /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { what: 'an API key', re: /\b(sk-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16})\b/g },
  { what: 'a private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
];

const STREET = /\b\d{2,6}\s+(?:[NSEW]\.?\s+)?[A-Z][A-Za-z]+(?:\s[A-Z][A-Za-z]+)*\s(?:Rd|St|Ave|Blvd|Dr|Ln|Way|Pkwy|Hwy)\b/g;

// Private values from the owner's data, if it is here. PARTFOLIO_PRIVACY_DATA points elsewhere (tests).
function privateValues() {
  const dataDir = process.env.PARTFOLIO_PRIVACY_DATA ?? join(root, 'data');
  const values = new Map();
  const add = (value, what) => {
    const v = String(value ?? '').trim();
    if (v.length >= 5 && !/^\d{1,4}$/.test(v)) values.set(v.toLowerCase(), what);
  };
  const json = (p) => {
    try {
      return JSON.parse(readFileSync(p, 'utf8'));
    } catch {
      return null;
    }
  };
  const dirs = (p) => (existsSync(p) ? readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name) : []);
  if (!existsSync(join(dataDir, 'settings.json'))) return values;
  for (const v of Object.values(json(join(dataDir, 'shops.json')) ?? {})) {
    if (typeof v.tax === 'number' && v.tax > 0) add(v.name, 'a local store you use');
    for (const m of `${v.notes ?? ''}`.matchAll(STREET)) add(m[0], 'a street address');
  }
  for (const s of dirs(dataDir)) {
    const group = json(join(dataDir, s, 'group.json'));
    if (!group) continue;
    add(s.includes('-') ? s : '', 'one of your data folder names');
    add(group.name, 'one of your group names');
    for (const m of `${group.notes ?? ''}`.matchAll(STREET)) add(m[0], 'a street address');
    for (const p of dirs(join(dataDir, s))) {
      const project = json(join(dataDir, s, p, 'project.json'));
      if (project) add(project.name, 'one of your project names');
    }
  }
  return values;
}

function findings(text, where, values) {
  const out = [];
  const lower = text.toLowerCase();
  for (const [value, what] of values) {
    if (allowed.has(value)) continue;
    const i = lower.indexOf(value);
    if (i >= 0) out.push(`${where}: ${what} ("${text.slice(i, i + value.length)}")`);
  }
  for (const { what, re, ok } of PATTERNS) {
    for (const m of text.matchAll(re)) {
      if (ok?.(m[0]) || allowed.has(m[0].toLowerCase())) continue;
      out.push(`${where}: ${what} ("${m[0]}")`);
    }
  }
  return out;
}

// Commits carry only the owner's name, so a co-author trailer is refused too.
const messageFindings = (text, where, values) => [
  ...findings(text, where, values),
  ...[...text.matchAll(/^co-authored-by:.*$/gim)].map((m) => `${where}: a co-author trailer ("${m[0].trim()}")`),
];

const mode = process.argv[2];
const values = privateValues();
let problems = [];

if (mode === '--message') {
  problems = messageFindings(readFileSync(process.argv[3], 'utf8').replace(/^#.*$/gm, ''), 'commit message', values);
} else if (mode === '--staged' || mode === '--all') {
  const files = mode === '--staged' ? git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean) : git('ls-files', '-z').split('\0').filter(Boolean);
  for (const f of files) {
    if (f === 'data' || f.startsWith('data/')) {
      problems.push(`${f}: files from your private data folder`);
      continue;
    }
    if (f === '.privacy-allow') continue;
    const text = mode === '--staged' ? git('show', `:${f}`) : existsSync(join(root, f)) && statSync(join(root, f)).isFile() ? readFileSync(join(root, f), 'utf8') : '';
    if (text.includes('\0')) continue;
    problems.push(...findings(text, f, values));
  }
  if (mode === '--staged') {
    const email = git('config', 'user.email').trim();
    if (!/@users\.noreply\.github\.com$/.test(email)) problems.push(`commit author email is ${email}. Use your GitHub no-reply address: git config user.email <id>+<login>@users.noreply.github.com`);
  }
} else if (mode === '--push') {
  const zero = /^0+$/;
  for (const line of readFileSync(0, 'utf8').split('\n').filter(Boolean)) {
    const [, localSha, , remoteSha] = line.split(' ');
    if (zero.test(localSha)) continue;
    const range = zero.test(remoteSha) ? [localSha, '--not', '--remotes'] : [`${remoteSha}..${localSha}`];
    for (const c of git('log', '--format=%H%x1f%ae%x1f%ce%x1f%B%x1e', ...range).split('\x1e').filter((x) => x.trim())) {
      const [sha, author, committer, message] = c.trim().split('\x1f');
      for (const email of new Set([author, committer])) {
        if (!/@users\.noreply\.github\.com$/.test(email)) problems.push(`commit ${sha.slice(0, 7)}: author or committer email ${email}`);
      }
      problems.push(...messageFindings(message, `commit ${sha.slice(0, 7)} message`, values));
    }
  }
  for (const f of git('ls-files', '-z').split('\0').filter(Boolean)) {
    if (f.startsWith('data/')) problems.push(`${f}: files from your private data folder`);
    else if (f !== '.privacy-allow' && existsSync(join(root, f)) && statSync(join(root, f)).isFile()) {
      const text = readFileSync(join(root, f), 'utf8');
      if (!text.includes('\0')) problems.push(...findings(text, f, values));
    }
  }
} else {
  console.error('Usage: privacy-check.mjs --staged | --all | --push | --message <file>');
  process.exit(2);
}

if (problems.length) {
  console.error('Blocked: these look like personal data, which belongs in data/, not in the app repo:\n');
  for (const p of [...new Set(problems)]) console.error(`  ${p}`);
  console.error('\nRemove them, or move them to data/. If one is fictional, add it to .privacy-allow.');
  process.exit(1);
}
if (mode === '--all') console.log(`Privacy check passed (${values.size ? `${values.size} private values from data/` : 'patterns only; no data/ here'}).`);
