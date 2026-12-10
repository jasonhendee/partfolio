import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const run = (cmd, args, input) => {
  try {
    return { code: 0, out: execFileSync(cmd, args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] }) };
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
