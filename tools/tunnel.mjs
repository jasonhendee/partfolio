// Opens the web app's dev server (`npm run dev:web`) to a phone through a Microsoft dev tunnel, at
// an https URL that stays the same each time. Edits reload on the phone as they do on this computer.
// Run it alongside dev:web and stop it when done.
//
// Anyone with the URL can load the page while this runs, which is safe only because the web app
// holds no data on this computer: each browser keeps its own copy and talks to GitHub itself.
// So this refuses a tunnel that forwards any port but dev:web's. Never tunnel `npm start` or
// `npm run dev`, whose API reads and writes data/ for whoever asks.
//
// One-time setup, with your tunnel's id saved as PARTFOLIO_TUNNEL in .env (which git ignores):
//   devtunnel create --description "Partfolio web app"
//   devtunnel port create <id> -p 5173 --protocol http
//   devtunnel access create <id> -p 5173 --anonymous
import { execFileSync } from 'node:child_process';
import { run } from './pin.mjs';

const PORT = 5173;
const id = process.env.PARTFOLIO_TUNNEL;

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!id) fail('Set PARTFOLIO_TUNNEL in .env to your tunnel id. See tools/tunnel.mjs for the setup.');

let tunnel;
try {
  tunnel = JSON.parse(execFileSync('devtunnel', ['show', id, '--json'], { encoding: 'utf8' })).tunnel;
} catch (e) {
  fail(e.code === 'ENOENT'
    ? 'Install the Dev Tunnels CLI first: brew install --cask devtunnel'
    : `Could not read tunnel ${id}. Run devtunnel user login, or create it again (tunnels expire after 30 days unused).`);
}

const ports = (tunnel.ports ?? []).map((p) => p.portNumber);
if (ports.length !== 1 || ports[0] !== PORT) {
  fail(`Tunnel ${id} forwards port(s) ${ports.join(', ') || 'none'}. It must forward only ${PORT}, the web app's dev server.`);
}

// Keep npm run dev:web running in another terminal. Ctrl+C stops the tunnel.
run('Phone tunnel', ['Phone', 'Local'], 'devtunnel', ['host', id], {}, { Local: `http://localhost:${PORT}` });
