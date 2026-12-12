// Keeps a dev command's addresses pinned at the top of the terminal while its logs scroll below.
//
//   node tools/pin.mjs "<title>" <label>... -- <command>
//
// Each label starts as "starting…" and fills in when the command prints its address: Local from
// Vite's "Local:" line, Phone from the dev tunnel's "Connect via browser:" line. Without a terminal
// (piped output, CI) it prints the header once and passes the logs through.
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const FINDERS = {
  Local: /Local:\s+(https?:\/\/\S+)/,
  Phone: /Connect via browser:(?:.*,)?\s*(https:\/\/[^\s,]+)/,
};
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const out = process.stdout;

export function pin(title, labels, known = {}) {
  const values = Object.fromEntries(labels.map((l) => [l, known[l] ?? 'starting…']));
  const width = Math.max(...labels.map((l) => l.length));
  const height = labels.length + 3;
  const live = out.isTTY && process.env.TERM !== 'dumb' && out.rows > height + 2;

  function render() {
    if (!live) return;
    const lines = [`  \x1b[1;34m⬢ Partfolio\x1b[0m  \x1b[1m${title}\x1b[0m`, ''];
    for (const l of labels) {
      const v = values[l];
      const color = /^https?:/.test(v) ? 36 : v.startsWith('starting') ? 33 : 0;
      lines.push(`  \x1b[2m${l.padEnd(width)}\x1b[0m  \x1b[${color}m${v}\x1b[0m`);
    }
    lines.push(`\x1b[2m  ─── logs ${'─'.repeat(Math.max(0, out.columns - 11))}\x1b[0m`);
    // Save the cursor, draw the header outside the scroll region, then scroll only below it.
    out.write(`\x1b7\x1b[r\x1b[H${lines.map((s) => `\x1b[2K${s}`).join('\n')}\n\x1b[${height + 1};${out.rows}r\x1b8`);
  }

  if (live) {
    out.write('\x1b[2J');
    render();
    out.write(`\x1b[${out.rows};1H`);
    out.on('resize', render);
  } else {
    out.write(`Partfolio: ${title}\n${labels.map((l) => `${l.padEnd(width)}  ${values[l] === 'starting…' ? '(printed below)' : values[l]}`).join('\n')}\n\n`);
  }

  return {
    // Passes one chunk of the command's output through, filling in any address it names.
    write(chunk) {
      const text = chunk.toString();
      out.write(text);
      let found = false;
      for (const l of labels) {
        const m = FINDERS[l] && text.replace(ANSI, '').match(FINDERS[l]);
        if (m && values[l] !== m[1]) { values[l] = m[1]; found = true; }
      }
      if (found) render();
    },
    stop() {
      if (live) out.write(`\x1b[r\x1b[${out.rows};1H\n`);
    },
  };
}

// Runs a command under a pinned header and exits with its code.
export function run(title, labels, command, args, options = {}, known = {}) {
  const header = pin(title, labels, known);
  const child = spawn(command, args, {
    ...options,
    stdio: ['inherit', 'pipe', 'pipe'],
    env: { ...process.env, ...(out.isTTY ? { FORCE_COLOR: '1' } : {}) },
  });
  child.stdout.on('data', header.write);
  child.stderr.on('data', header.write);
  // Ctrl+C reaches the command too, since it shares the terminal; wait for it to finish.
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {});
  child.on('exit', (code, signal) => {
    header.stop();
    process.exit(code ?? (signal ? 1 : 0));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const split = argv.indexOf('--');
  if (split < 1 || split === argv.length - 1) {
    console.error('Usage: node tools/pin.mjs "<title>" <label>... -- <command>');
    process.exit(2);
  }
  const [title, ...labels] = argv.slice(0, split);
  run(title, labels, argv.slice(split + 1).join(' '), [], { shell: true });
}
