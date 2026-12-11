// Your data kept as a folder of JSON files on this computer: lib/records.mjs over the disk.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRecords } from './records.mjs';

export { Conflict, Invalid } from './records.mjs';

export const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const resolveDataDir = (flag) => resolve(flag ?? process.env.PARTFOLIO_DATA ?? join(appRoot, 'data'));

export function createStore(dir) {
  const records = createRecords({
    text: (rel) => (existsSync(join(dir, rel)) ? readFileSync(join(dir, rel), 'utf8') : null),
    save(rel, text) {
      const path = join(dir, rel);
      mkdirSync(dirname(path), { recursive: true });
      const tmp = `${path}.${process.pid}.tmp`;
      writeFileSync(tmp, text);
      renameSync(tmp, path);
    },
    drop: (rel) => rmSync(join(dir, rel), { recursive: true, force: true }),
    dirs: (rel) =>
      existsSync(join(dir, rel))
        ? readdirSync(join(dir, rel), { withFileTypes: true })
            .filter((d) => d.isDirectory())
            .map((d) => d.name)
        : [],
    modified: (rel) => statSync(join(dir, rel)).mtime.toISOString(),
  });

  // Also makes the folder its own git repo, so the Back up button can push it.
  function init(options) {
    const created = records.init(options);
    if (!existsSync(join(dir, '.git'))) {
      try {
        execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
        created.push('a git repo');
      } catch {
        // Git is optional; Partfolio works without it.
      }
    }
    return created;
  }

  return { ...records, dir, init };
}
