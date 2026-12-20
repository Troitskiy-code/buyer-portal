import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const mime = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.avif', 'image/avif'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2'],
  ['.woff', 'font/woff'],
  ['.webmanifest', 'application/manifest+json'],
]);

// Карту ресурсов фиксируем при сборке. На сервере нет доступа к файловой системе.
const assets = {};
for (const entry of readdirSync(dist, { withFileTypes: true, recursive: true })) {
  if (!entry.isFile()) continue;
  const file = join(entry.parentPath, entry.name);
  const path = relative(dist, file).split(sep).join('/');
  const type = mime.get(extname(path));
  if (!type || path.split('/').some((part) => part.startsWith('.'))) continue;
  assets['/' + path] = { type, data: readFileSync(file, 'base64') };
}
if (!assets['/index.html']) throw new Error('Выполните npm run build перед сборкой Worker');
const pdf = readFileSync(join(root, 'data/invoice-demo.pdf'), 'base64');

await build({
  stdin: {
    resolveDir: root,
    contents: `
      import { createWorker } from './worker/handler.mjs';
      import order from './data/order.json';
      export default createWorker(order, ${JSON.stringify(pdf)}, ${JSON.stringify(assets)});
    `,
  },
  bundle: true,
  format: 'esm',
  target: 'es2022',
  charset: 'utf8',
  outfile: join(root, '.worker-dist/server/index.js'),
});
