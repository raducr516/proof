function send(res, status, body) {
  if (body === undefined) {
    res.writeHead(status);
    res.end();
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let text = '';
  for await (const chunk of req) text += chunk;
  return JSON.parse(text);
}

async function createTask(req, res, store) {
  let body;
  try {
    body = await readJson(req);
  } catch {
    return send(res, 400, { error: 'invalid JSON' });
  }
  if (typeof body?.title !== 'string' || !body.title.trim()) return send(res, 400, { error: 'title is required' });
  send(res, 201, store.add(body.title.trim()));
}

export function createHandler(store) {
  return async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const match = /^\/tasks\/(\d+)$/.exec(url.pathname);
    const id = match && Number(match[1]);

    if (url.pathname === '/tasks' && req.method === 'GET') return send(res, 200, store.all());
    if (url.pathname === '/tasks' && req.method === 'POST') return createTask(req, res, store);
    if (match && req.method === 'GET') {
      const task = store.get(id);
      return task ? send(res, 200, task) : send(res, 404, { error: 'not found' });
    }
    if (match && req.method === 'DELETE') {
      if (!store.get(id)) return send(res, 404, { error: 'not found' });
      store.remove(id);
      return send(res, 204);
    }
    send(res, 404, { error: 'not found' });
  };
}
