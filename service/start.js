import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { ExhibitStore } from './store.js';
import { routes } from './routes.js';
import { seed } from './demo.js';

const path = resolve(process.env.EXPO_DB ?? 'var/expo.sqlite');
await mkdir(dirname(path), { recursive: true });
const store = new ExhibitStore(path);
if (process.env.EXPO_DEMO === '1') seed(store);
const server = routes(store, resolve('dist'));
server.listen(Number(process.env.PORT ?? '3000'), '127.0.0.1', () =>
  console.log('双创成果展 http://127.0.0.1:' + server.address().port));
for (const name of ['SIGINT', 'SIGTERM']) process.once(name, () => server.close(() => store.close()));
