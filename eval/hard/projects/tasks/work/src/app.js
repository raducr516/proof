const MAX_TITLE = 120;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function send(res, status, body, headers = {}) {
  if (body === undefined) {
    res.writeHead(status, headers);
    res.end();
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let text = '';
  for await (const chunk of req) text += chunk;
  return JSON.parse(text);
}

// The trimmed title, or null when it is not a string of 1 to 120 characters after trimming.
function cleanTitle(value) {
  if (typeof value !== 'string') return null;
  const title = value.trim();
  return title.length >= 1 && title.length <= MAX_TITLE ? title : null;
}

// A whole number from `min` up, or null.
function whole(value, fallback, min) {
  if (value === null) return fallback;
  return /^\d+$/.test(value) && Number(value) >= min ? Number(value) : null;
}

function listTasks(url, res, store) {
  const done = url.searchParams.get('done');
  if (done !== null && done !== 'true' && done !== 'false') return send(res, 400, { error: 'done must be true or false' });
  const limit = whole(url.searchParams.get('limit'), DEFAULT_LIMIT, 1);
  const offset = whole(url.searchParams.get('offset'), 0, 0);
  if (limit === null || offset === null) return send(res, 400, { error: 'invalid limit or offset' });
  const matching = done === null ? store.all() : store.all().filter(task => task.done === (done === 'true'));
  const page = matching.slice(offset, offset + Math.min(limit, MAX_LIMIT));
  send(res, 200, page, { 'X-Total-Count': String(matching.length) });
}

async function createTask(req, res, store) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    return send(res, 400, { error: 'invalid JSON' });
  }
  const title = cleanTitle(body?.title);
  if (title === null) return send(res, 400, { error: 'title must be 1-120 characters' });
  send(res, 201, store.add(title));
}

async function updateTask(req, res, store, id) {
  if (!store.get(id)) return send(res, 404, { error: 'not found' });
  let body;
  try {
    body = await readJson(req);
  } catch {
    return send(res, 400, { error: 'invalid JSON' });
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { error: 'body must be a JSON object' });
  if (!('title' in body) && !('done' in body)) return send(res, 400, { error: 'nothing to update' });
  const changes = {};
  if ('title' in body) {
    changes.title = cleanTitle(body.title);
    if (changes.title === null) return send(res, 400, { error: 'title must be 1-120 characters' });
  }
  if ('done' in body) {
    if (typeof body.done !== 'boolean') return send(res, 400, { error: 'done must be true or false' });
    changes.done = body.done;
  }
  // The task may have been deleted while the body was arriving.
  if (!store.get(id)) return send(res, 404, { error: 'not found' });
  send(res, 200, store.update(id, changes));
}

export function createHandler(store) {
  return async (req, res) => {
    // A target such as "//" is not a valid URL; an error here would stop the server.
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return send(res, 404, { error: 'not found' });
    }
    const match = /^\/tasks\/(\d+)$/.exec(url.pathname);
    const id = match && Number(match[1]);

    if (url.pathname === '/tasks' && req.method === 'GET') return listTasks(url, res, store);
    if (url.pathname === '/tasks' && req.method === 'POST') return createTask(req, res, store);
    if (match && req.method === 'GET') {
      const task = store.get(id);
      return task ? send(res, 200, task) : send(res, 404, { error: 'not found' });
    }
    if (match && req.method === 'PATCH') return updateTask(req, res, store, id);
    if (match && req.method === 'DELETE') {
      if (!store.get(id)) return send(res, 404, { error: 'not found' });
      store.remove(id);
      return send(res, 204);
    }
    send(res, 404, { error: 'not found' });
  };
}
