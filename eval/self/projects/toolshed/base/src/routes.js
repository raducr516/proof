import { load, save } from './store.js';
import { HttpError, readJson, sendJson } from './http.js';

function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, `${field} is required`);
  }
  return value.trim();
}

function findTool(data, id) {
  const tool = data.tools.find((candidate) => String(candidate.id) === id);
  if (!tool) throw new HttpError(404, 'tool not found');
  return tool;
}

async function handle(request, file) {
  const { pathname } = new URL(request.url, 'http://localhost');
  const [root, id, action, ...rest] = pathname.split('/').slice(1);
  if (root !== 'tools' || rest.length > 0) throw new HttpError(404, 'not found');
  const route = `${request.method} ${id === undefined ? '/' : `/:id${action ? `/${action}` : ''}`}`;
  const body = request.method === 'POST' ? await readJson(request) : {};
  const data = load(file);

  switch (route) {
    case 'GET /':
      return [200, data.tools];
    case 'POST /': {
      const tool = { id: data.nextId, name: requireText(body.name, 'name'), loan: null };
      data.nextId += 1;
      data.tools.push(tool);
      save(file, data);
      return [201, tool];
    }
    case 'GET /:id':
      return [200, findTool(data, id)];
    case 'POST /:id/checkout': {
      const tool = findTool(data, id);
      const member = requireText(body.member, 'member');
      if (tool.loan) throw new HttpError(409, 'on loan');
      tool.loan = { member };
      save(file, data);
      return [200, tool];
    }
    case 'POST /:id/return': {
      const tool = findTool(data, id);
      if (!tool.loan) throw new HttpError(409, 'not on loan');
      tool.loan = null;
      save(file, data);
      return [200, tool];
    }
    default:
      throw new HttpError(404, 'not found');
  }
}

export function createApp(file) {
  return async (request, response) => {
    try {
      const [status, body] = await handle(request, file);
      sendJson(response, status, body);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      sendJson(response, error.status ?? 500, { error: error.status ? error.message : 'internal error' });
    }
  };
}
