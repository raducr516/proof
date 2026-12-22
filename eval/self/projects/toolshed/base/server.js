import { createServer } from 'node:http';
import { createApp } from './src/routes.js';

const port = Number(process.env.PORT ?? 3000);
const file = process.env.DATA_FILE ?? 'toolshed.json';

createServer(createApp(file)).listen(port, () => {
  console.log(`toolshed listening on ${port}`);
});
