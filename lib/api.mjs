// The app's JSON API over records and a backup, with no network code of its own. The local server
// (lib/server.mjs) answers it over HTTP; the web app answers it inside the browser (app/src/api.js).
//
//   GET /api/list                      groups and their projects, after moving any orders an older
//                                      Partfolio left in project files into orders.json
//   GET /api/settings | /api/shops | /api/orders | /api/groups/<group> | /api/projects/<group>/<project>
//                                      { data, version }
//   PUT the same with { data, version }   200 { version } | 409 { data, version } | 422 { errors }
//   DELETE /api/projects/<group>/<project> with { version }   200 | 409 { data, version }
//   GET /api/app                       { stale }: true when a newer Partfolio is available
//   GET /api/backup                    { repo, remote, changed, ahead, since? }: what is not on GitHub yet
//   POST /api/backup with { keep? }     backs up; 200 with the new status | 500 { error, clash? }
import { Conflict, Invalid } from './records.mjs';

const ROUTES = { settings: 'settings', shops: 'shops', orders: 'orders', groups: 'group', projects: 'project' };

// Answers one request. `path` is what follows /api/, such as "projects/tacoma/brakes".
export async function respond({ records, backup, stale }, method, path, body) {
  const [route, ...ids] = path.split('/').map(decodeURIComponent);
  if (route === 'list' && method === 'GET') {
    try {
      records.upgrade();
    } catch {
      // A file the upgrade can't write stays as it is; validate reports it.
    }
    return [200, records.list()];
  }
  if (route === 'app' && method === 'GET') return [200, { stale: await stale() }];
  if (route === 'backup' && backup) {
    if (method === 'GET') return [200, await backup.status()];
    if (method !== 'POST') return [405, { error: 'Method not allowed' }];
    try {
      return [200, await backup.run()];
    } catch (e) {
      return [500, { error: e.message, ...(e.paths && { clash: e.paths }) }];
    }
  }
  const kind = ROUTES[route];
  if (!kind) return [404, { error: 'Not found' }];
  try {
    if (method === 'GET') return [200, records.read(kind, ...ids)];
    if (method === 'DELETE') return [200, (records.remove(kind, ids, body?.version ?? null), {})];
    if (method === 'PUT') return [200, records.write(kind, ids, body?.data, body?.version ?? null)];
    return [405, { error: 'Method not allowed' }];
  } catch (e) {
    if (e instanceof Conflict) return [409, e.current];
    if (e instanceof Invalid) return [422, { errors: e.errors }];
    if (e instanceof RangeError) return [400, { error: e.message }];
    throw e;
  }
}
