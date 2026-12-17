import http from 'node:http';
import { Store } from './src/store.js';
import { createHandler } from './src/app.js';

const port = Number(process.env.PORT ?? 3000);
const store = new Store(process.env.DATA_FILE ?? 'tasks.json');

http.createServer(createHandler(store)).listen(port, '127.0.0.1', () => {
  console.log(`tasks API on http://127.0.0.1:${port}`);
});
