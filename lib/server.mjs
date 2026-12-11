// Local server for the browser app: the built app in app/dist and a JSON API over a store.
//
// Only this computer can connect (127.0.0.1). API requests must carry the X-Partfolio header, which a
// page from another site can't send without a CORS preflight this server never approves, and must
// name this server's own host, which blocks DNS rebinding.
//
// The API itself is lib/api.mjs.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { respond } from './api.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const MAX_BODY = 5 * 1024 * 1024;

// A fingerprint of the code this server runs, so the app can say when Partfolio needs a restart.
const codeHash = (appRoot) => {
  const hash = createHash('sha1');
  for (const dir of ['lib', 'bin']) for (const f of readdirSync(join(appRoot, dir)).sort()) hash.update(f).update(readFileSync(join(appRoot, dir, f)));
  return hash.digest('hex');
};

export function startServer({ appRoot, store, backup, port, onListening }) {
  const started = codeHash(appRoot);
  const dist = join(appRoot, 'app', 'dist');
  const allowedHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);

  const readBody = (req) =>
    new Promise((ok, bad) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) bad(new Error('Too large'));
        else chunks.push(c);
      });
      req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
      req.on('error', bad);
    });

  async function api(req, res, url) {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (!allowedHosts.has(req.headers.host) || req.headers['x-partfolio'] !== '1') return send(403, { error: 'Forbidden' });
    const body = req.method === 'PUT' || req.method === 'DELETE' ? JSON.parse(await readBody(req)) : undefined;
    const [status, json] = await respond({ records: store, backup, stale: () => codeHash(appRoot) !== started }, req.method, url.pathname.slice('/api/'.length), body);
    return send(status, json);
  }

  function staticFile(req, res, url) {
    const path = decodeURIComponent(url.pathname);
    const file = resolve(dist, `.${path.endsWith('/') ? `${path}index.html` : path}`);
    if (!file.startsWith(dist + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404);
      return res.end('Not found');
    }
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const handle = url.pathname.startsWith('/api/') ? api(req, res, url) : Promise.resolve(staticFile(req, res, url));
    handle.catch((e) => {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    });
  });
  server.listen(port, '127.0.0.1', onListening);
  return server;
}
