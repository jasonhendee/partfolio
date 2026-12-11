// Local server for the browser app: the built app in app/dist and a JSON API over a store.
//
// Only this computer can connect (127.0.0.1). API requests must carry the X-Partfolio header, which a
// page from another site can't send without a CORS preflight this server never approves, and must
// name this server's own host, which blocks DNS rebinding.
//
//   GET /api/list                      groups and their projects
//   GET /api/settings | /api/shops | /api/groups/<group> | /api/projects/<group>/<project>
//                                      { data, version }
//   PUT the same with { data, version }   200 { version } | 409 { data, version } | 422 { errors }
//   DELETE /api/projects/<group>/<project> with { version }   200 | 409 { data, version }
//   GET /api/app                       { stale }: true when the server's own code changed since it started
//   GET /api/backup                    { repo, remote, changed, ahead }: what is not on GitHub yet
//   POST /api/backup                   commits and pushes; 200 with the new status | 500 { error }
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { Conflict, Invalid } from './store.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const MAX_BODY = 5 * 1024 * 1024;
const ROUTES = { settings: 'settings', shops: 'shops', groups: 'group', projects: 'project' };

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
    const [route, ...ids] = url.pathname.slice('/api/'.length).split('/').map(decodeURIComponent);
    if (route === 'list' && req.method === 'GET') return send(200, store.list());
    if (route === 'app' && req.method === 'GET') return send(200, { stale: codeHash(appRoot) !== started });
    if (route === 'backup' && backup) {
      if (req.method === 'GET') return send(200, await backup.status());
      if (req.method !== 'POST') return send(405, { error: 'Method not allowed' });
      try {
        return send(200, await backup.run());
      } catch (e) {
        return send(500, { error: e.message });
      }
    }
    const kind = ROUTES[route];
    if (!kind) return send(404, { error: 'Not found' });
    try {
      if (req.method === 'GET') return send(200, store.read(kind, ...ids));
      if (req.method !== 'PUT' && req.method !== 'DELETE') return send(405, { error: 'Method not allowed' });
      const body = JSON.parse(await readBody(req));
      if (req.method === 'DELETE') return send(200, (store.remove(kind, ids, body.version ?? null), {}));
      return send(200, store.write(kind, ids, body.data, body.version ?? null));
    } catch (e) {
      if (e instanceof Conflict) return send(409, e.current);
      if (e instanceof Invalid) return send(422, { errors: e.errors });
      if (e instanceof RangeError) return send(400, { error: e.message });
      throw e;
    }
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
