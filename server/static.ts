import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';

/** Static dist/ file server with SPA fallback and /health. */
export function createStaticServer(roomCount: () => number): Server {
  const root = join(process.cwd(), 'dist');
  const mime: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ktx2': 'image/ktx2',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
  };
  const http = createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    let path = decodeURIComponent(url.pathname);
    if (path === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'lootopia-game', rooms: roomCount() }));
      return;
    }
    if (path === '/') path = '/index.html';
    const safe = normalize(join(root, path));
    if (!safe.startsWith(root + sep) || !existsSync(safe) || statSync(safe).isDirectory()) {
      const index = join(root, 'index.html');
      if (existsSync(index)) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(readFileSync(index));
        return;
      }
      res.writeHead(503, { 'content-type': 'text/plain' });
      res.end('Run npm run build before starting the standalone game server.');
      return;
    }
    res.writeHead(200, {
      'content-type': mime[extname(safe)] ?? 'application/octet-stream',
      'cache-control': extname(safe) === '.html' ? 'no-cache' : 'public, max-age=86400',
    });
    res.end(readFileSync(safe));
  });
  return http;
}
