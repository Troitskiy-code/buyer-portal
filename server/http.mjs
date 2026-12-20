import { createServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './api.mjs';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const types = new Map([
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

async function serveFile(req, res, path, root) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }
  const file = path === '/' ? 'index.html' : decodeURIComponent(path.slice(1));
  const type = types.get(extname(file));
  if (
    !type ||
    /[:\\\0]/.test(file) ||
    isAbsolute(file) ||
    file.split('/').some((part) => part.startsWith('.'))
  ) {
    res.writeHead(404);
    return res.end();
  }
  const rootPath = await realpath(root);
  const target = await realpath(resolve(rootPath, file));
  const rel = relative(rootPath, target);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    res.writeHead(404);
    return res.end();
  }
  const data = await readFile(target);
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': data.length,
    'Cache-Control': 'no-cache',
  });
  res.end(data);
}

export function createApp(store, root = dist) {
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (path === '/api' || path.startsWith('/api/')) return await handleApi(req, res, store);
      await serveFile(req, res, path, root);
    } catch (error) {
      if (error instanceof URIError || error.code === 'ERR_INVALID_URL') res.writeHead(400);
      else if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code)) res.writeHead(404);
      else {
        console.error('Ошибка выдачи файла', error);
        res.writeHead(500);
      }
      res.end();
    }
  });
}
