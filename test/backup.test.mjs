import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBackup } from '../lib/backup.mjs';

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com'];

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'partfolio-backup-'));
  const remote = join(root, 'remote.git');
  const data = join(root, 'data');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  execFileSync('git', ['clone', '-q', remote, data]);
  for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.com']]) git(data, 'config', k, v);
  writeFileSync(join(data, 'settings.json'), '{}\n');
  git(data, 'add', '-A');
  git(data, 'commit', '-q', '-m', 'start');
  git(data, 'push', '-q', '-u', 'origin', 'main');
  return { root, remote, data };
}

test('backup commits and pushes every change, then reports nothing pending', async () => {
  const { remote, data } = setup();
  const backup = createBackup(data);
  assert.deepEqual(await backup.status(), { repo: true, remote: true, changed: 0, ahead: 0 });
  writeFileSync(join(data, 'shops.json'), '{"a":{"name":"A"}}\n');
  writeFileSync(join(data, 'settings.json'), '{"currency":"USD"}\n');
  assert.deepEqual(await backup.status(), { repo: true, remote: true, changed: 2, ahead: 0 });
  assert.deepEqual(await backup.run(), { repo: true, remote: true, changed: 0, ahead: 0 });
  assert.equal(git(remote, 'show', 'main:shops.json'), '{"a":{"name":"A"}}');
});

test('backup first takes in changes made elsewhere that do not clash', async () => {
  const { root, data } = setup();
  const other = join(root, 'other');
  execFileSync('git', ['clone', '-q', join(root, 'remote.git'), other]);
  writeFileSync(join(other, 'notes.md'), 'from elsewhere\n');
  git(other, 'add', '-A');
  execFileSync('git', ['-C', other, ...identity, 'commit', '-q', '-m', 'elsewhere']);
  git(other, 'push', '-q');
  writeFileSync(join(data, 'shops.json'), '{}\n');
  assert.deepEqual(await createBackup(data).run(), { repo: true, remote: true, changed: 0, ahead: 0 });
  assert.equal(git(data, 'show', 'HEAD:notes.md'), 'from elsewhere');
});

test('a clash with GitHub is reported and nothing is lost', async () => {
  const { root, data } = setup();
  const other = join(root, 'other');
  execFileSync('git', ['clone', '-q', join(root, 'remote.git'), other]);
  writeFileSync(join(other, 'settings.json'), '{"from":"elsewhere"}\n');
  git(other, 'add', '-A');
  execFileSync('git', ['-C', other, ...identity, 'commit', '-q', '-m', 'elsewhere']);
  git(other, 'push', '-q');
  writeFileSync(join(data, 'settings.json'), '{"from":"here"}\n');
  await assert.rejects(createBackup(data).run(), /clash/);
  assert.equal(git(data, 'show', 'HEAD:settings.json'), '{"from":"here"}', 'the local change stays committed');
  assert.equal((await createBackup(data).status()).ahead, 1);
});

test('a folder that is not a git repo has no backup', async () => {
  assert.deepEqual(await createBackup(mkdtempSync(join(tmpdir(), 'partfolio-plain-'))).status(), { repo: false });
});
