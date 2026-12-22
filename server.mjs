import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};
const port = Number(process.env.PORT ?? 4173);

createServer(async (request, response) => {
  const path = request.url.split('?')[0];
  if (path === '/poke-route') {
    response.writeHead(308, { Location: './poke-route/' }).end();
    return;
  }
  const localPath = path.replace(/^\/poke-route\//u, '/');
  const file = localPath === '/' ? 'index.html' : localPath.slice(1);
  if (!/^[a-z0-9-]+\.[a-z0-9]+$/u.test(file) || !types[extname(file)]) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(new URL('./public/' + file, import.meta.url));
    response.writeHead(200, { 'Content-Type': types[extname(file)], 'Cache-Control': 'no-cache' });
    response.end(body);
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
}).listen(port, '127.0.0.1', () => console.log('포케루트 http://localhost:' + port));
