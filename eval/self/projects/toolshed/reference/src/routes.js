import { load, save } from './store.js';
import { HttpError, readJson, sendJson } from './http.js';
import { isDate } from './dates.js';
import {
  STATUSES, bringBack, checkOut, joinWaiting, leaveWaiting, overdue, show, status, waitingFor,
} from './shed.js';

function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, `${field} is required`);
  }
  return value.trim();
}

function requireDate(value) {
  if (!isDate(value)) throw new HttpError(400, 'date must be YYYY-MM-DD');
  return value;
}

function requireDays(value = 14) {
  if (!Number.isInteger(value) || value < 1 || value > 30) {
    throw new HttpError(400, 'days must be a whole number from 1 to 30');
  }
  return value;
}

function findTool(data, id) {
  const tool = data.tools.find((candidate) => String(candidate.id) === id);
  if (!tool) throw new HttpError(404, 'tool not found');
  return tool;
}

function listTools(data, wanted) {
  if (wanted !== null && !STATUSES.includes(wanted)) throw new HttpError(400, 'unknown status');
  return data.tools.filter((tool) => wanted === null || status(tool) === wanted).map(show);
}

function decode(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    throw new HttpError(404, 'not waiting');
  }
}

async function handle(request, file) {
  const { pathname, searchParams } = new URL(request.url, 'http://localhost');
  const [root, id, action, person, ...rest] = pathname.split('/').slice(1);
  if (rest.length > 0) throw new HttpError(404, 'not found');
  const { method } = request;

  if (root === 'overdue' && id === undefined && method === 'GET') {
    return [200, overdue(load(file), requireDate(searchParams.get('date')))];
  }
  if (root !== 'tools') throw new HttpError(404, 'not found');

  const route = [method, id && ':id', action, person && ':member'].filter(Boolean).join(' ');
  const readBody = () => (method === 'POST' ? readJson(request) : {});

  if (id === undefined) {
    const body = await readBody();
    const data = load(file);
    if (route === 'GET') return [200, listTools(data, searchParams.get('status'))];
    if (route !== 'POST') throw new HttpError(404, 'not found');
    const tool = { id: data.nextId, name: requireText(body.name, 'name'), loan: null, waiting: [] };
    data.nextId += 1;
    data.tools.push(tool);
    save(file, data);
    return [201, show(tool)];
  }

  findTool(load(file), id);
  const body = await readBody();
  const data = load(file);
  const tool = findTool(data, id);

  switch (route) {
    case 'GET :id':
      return [200, show(tool)];
    case 'POST :id checkout': {
      const member = requireText(body.member, 'member');
      const date = requireDate(body.date);
      checkOut(data, tool, { member, date, days: requireDays(body.days) });
      save(file, data);
      return [200, show(tool)];
    }
    case 'POST :id return': {
      const lateDays = bringBack(tool, requireDate(body.date));
      save(file, data);
      return [200, { ...show(tool), lateDays }];
    }
    case 'GET :id holds':
      return [200, { waiting: waitingFor(tool) }];
    case 'POST :id holds': {
      const position = joinWaiting(tool, requireText(body.member, 'member'));
      save(file, data);
      return [201, { position }];
    }
    case 'DELETE :id holds :member':
      leaveWaiting(tool, decode(person));
      save(file, data);
      return [204];
    default:
      throw new HttpError(404, 'not found');
  }
}

export function createApp(file) {
  return async (request, response) => {
    try {
      const [code, body] = await handle(request, file);
      if (body === undefined) response.writeHead(code).end();
      else sendJson(response, code, body);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      sendJson(response, error.status ?? 500, { error: error.status ? error.message : 'internal error' });
    }
  };
}
