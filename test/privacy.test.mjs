import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = (cmd, args, input, env) => {
  try {
    return { code: 0, out: execFileSync(cmd, args, { encoding: 'utf8', input, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] }) };
  } catch (e) {
    return { code: e.status, out: `${e.stdout}${e.stderr}` };
  }
};

test('no private data in any tracked file', () => {
  const r = run('node', ['tools/privacy-check.mjs', '--all']);
  assert.equal(r.code, 0, r.out);
});

test('git hooks that block private data are installed in this copy', { skip: Boolean(process.env.CI) }, () => {
  const path = run('git', ['config', 'core.hooksPath']).out.trim();
  assert.equal(path, '.githooks', 'Run: git config core.hooksPath .githooks');
});

test('the agent guard refuses commands that skip the hooks', () => {
  const guard = (command) => run('node', ['tools/agent-guard.mjs'], JSON.stringify({ tool_input: { command } })).code;
  assert.equal(guard('git commit --no-verify -m x'), 2);
  assert.equal(guard('git add -A && git commit -nm x'), 2);
  assert.equal(guard('git push --no-verify'), 2);
  assert.equal(guard('git config core.hooksPath /dev/null'), 2);
  assert.equal(guard('git -c core.hooksPath=x commit -m y'), 2);
  assert.equal(guard('git config core.hooksPath .githooks'), 0);
  assert.equal(guard('git commit -m "Add next steps"'), 0);
  assert.equal(guard('npm test'), 0);
});

test('names from the data folder are blocked wherever they appear', () => {
  const data = mkdtempSync(join(tmpdir(), 'partfolio-privacy-'));
  writeFileSync(join(data, 'settings.json'), '{"currency":"USD","homeTaxRate":0.09}');
  writeFileSync(join(data, 'shops.json'), '{"valley-toyota":{"name":"Valley Toyota","tax":0.08}}');
  mkdirSync(join(data, 'tacoma', 'front-end-refresh'), { recursive: true });
  writeFileSync(join(data, 'tacoma', 'group.json'), '{"name":"2004 Toyota Tacoma"}');
  writeFileSync(join(data, 'tacoma', 'front-end-refresh', 'project.json'), '{"name":"Front end refresh"}');
  const r = run('node', ['tools/privacy-check.mjs', '--all'], undefined, { PARTFOLIO_PRIVACY_DATA: data });
  rmSync(data, { recursive: true });
  assert.equal(r.code, 1);
  assert.match(r.out, /example\/tacoma\/group\.json: one of your group names \("2004 Toyota Tacoma"\)/);
  assert.match(r.out, /example\/shops\.json: a local store you use \("Valley Toyota"\)/);
  assert.match(r.out, /example\/tacoma\/front-end-refresh\/project\.json: one of your project names \("Front end refresh"\)/);
});

test('commit messages with a co-author trailer are blocked', () => {
  const dir = mkdtempSync(join(tmpdir(), 'partfolio-message-'));
  const message = join(dir, 'MSG');
  const service = ['noreply', 'anthropic.com'].join('@');
  writeFileSync(message, `Add next steps\n\nCo-Authored-By: Someone <${service}>\n`);
  const r = run('node', ['tools/privacy-check.mjs', '--message', message]);
  writeFileSync(message, 'Add next steps\n');
  const clean = run('node', ['tools/privacy-check.mjs', '--message', message]);
  rmSync(dir, { recursive: true });
  assert.equal(r.code, 1);
  assert.match(r.out, /commit message: a co-author trailer \("Co-Authored-By: Someone <noreply@anthropic\.com>"\)/);
  assert.match(r.out, /commit message: an email address \("noreply@anthropic\.com"\)/);
  assert.equal(clean.code, 0, clean.out);
});
