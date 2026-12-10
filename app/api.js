// The page's only link to storage: the server's JSON API. Records are cached with the version they
// were read at. An edit is a function that changes the record in place, or returns a new record when
// there is none yet. If the record changed elsewhere since it was read, the server refuses, and the
// edit is applied again to the fresh copy.

const records = new Map();

async function call(method, path, body) {
  const res = await fetch(`/api/${path}`, {
    method,
    headers: { 'X-Garage': '1', 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

const problem = (json) => new Error(json.errors ? json.errors.map((e) => `${e.file} ${e.field}: ${e.message}`).join('\n') : json.error);

export async function load(path) {
  const { status, json } = await call('GET', path);
  if (status !== 200) throw problem(json);
  if (path !== 'list') records.set(path, json);
  return path === 'list' ? json : json.data;
}

export async function edit(path, change) {
  let record = records.get(path) ?? { data: null, version: null };
  for (let attempt = 0; attempt < 3; attempt++) {
    const draft = structuredClone(record.data);
    const created = change(draft);
    const next = record.data == null ? created : draft;
    const { status, json } = await call('PUT', path, { data: next, version: record.version });
    if (status === 200) {
      records.set(path, { data: next, version: json.version });
      return next;
    }
    if (status !== 409) throw problem(json);
    record = json;
    records.set(path, record);
  }
  throw new Error('The file keeps changing on disk. Try again.');
}

// Re-reads every cached record. True when any changed on disk.
export async function refresh() {
  let changed = false;
  for (const [path, record] of records) {
    const { status, json } = await call('GET', path);
    if (status === 200 && json.version !== record.version) {
      records.set(path, json);
      changed = true;
    }
  }
  return changed;
}
