// Backs up the garage folder to GitHub when it is a git repo: commits every change, then pushes.
// The app shows a Back up button while status() reports changes that are not on GitHub yet.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function createBackup(dir) {
  // Never wait on a password prompt the owner can't see; fail and say so instead.
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND ?? 'ssh -o BatchMode=yes' };
  const git = (...args) =>
    new Promise((ok, bad) =>
      execFile('git', ['-C', dir, ...args], { env, timeout: 60_000 }, (error, stdout, stderr) =>
        error ? bad(Object.assign(error, { detail: String(stderr || stdout).trim() })) : ok(String(stdout).trim()),
      ),
    );
  const quiet = (...args) => git(...args).catch(() => null);

  async function status() {
    if (!existsSync(join(dir, '.git'))) return { repo: false };
    const changed = (await git('status', '--porcelain')).split('\n').filter(Boolean).length;
    const remote = Boolean(await quiet('remote', 'get-url', 'origin'));
    const upstream = Boolean(await quiet('rev-parse', '--abbrev-ref', '@{u}'));
    const ahead = !remote ? 0 : Number((await quiet('rev-list', '--count', upstream ? '@{u}..HEAD' : 'HEAD')) ?? 0);
    return { repo: true, remote, changed, ahead };
  }

  async function push() {
    const upstream = Boolean(await quiet('rev-parse', '--abbrev-ref', '@{u}'));
    if (!upstream) return git('push', '-u', 'origin', 'HEAD');
    try {
      await git('push');
    } catch {
      // GitHub has commits this computer lacks, such as an agent's edit made elsewhere.
      try {
        await git('pull', '--rebase');
      } catch (e) {
        await quiet('rebase', '--abort');
        throw new Error(`GitHub has changes that clash with these. Nothing was lost; ask Claude to merge them. (${e.detail})`);
      }
      await git('push');
    }
  }

  let running = Promise.resolve();
  // Commits and pushes everything. Resolves with the new status; rejects with a message for the owner.
  function run() {
    const job = running.then(async () => {
      const before = await status();
      if (!before.repo) throw new Error('This garage folder is not a git repo, so there is nothing to back up to.');
      if (before.changed) {
        await git('add', '-A');
        const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
        await git('commit', '-q', '-m', `Garage backup ${stamp}`);
      }
      if (before.remote) await push();
      return status();
    });
    running = job.catch(() => {});
    return job.catch((e) => {
      throw new Error(e.detail && !e.message.startsWith('GitHub') ? `Backup failed: ${e.detail}` : e.message);
    });
  }

  return { status, run };
}
