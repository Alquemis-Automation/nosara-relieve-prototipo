// Servidor estático mínimo para el prototipo (con gzip, como lo haría un hosting real).
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const puerto = +(process.env.PORT || process.argv[2] || 4317);
const tipos = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.md': 'text/plain; charset=utf-8' };
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(raiz, p);
  if (!f.startsWith(raiz) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('no existe'); }
  const ext = path.extname(f); let cuerpo = fs.readFileSync(f);
  const cab = { 'Content-Type': tipos[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
  if (/\.(html|js|mjs|css|md)$/.test(ext) && /gzip/.test(req.headers['accept-encoding'] || '')) { cuerpo = zlib.gzipSync(cuerpo); cab['Content-Encoding'] = 'gzip'; }
  cab['Content-Length'] = cuerpo.length; res.writeHead(200, cab); res.end(cuerpo);
}).listen(puerto, '0.0.0.0', () => console.log('relieve en http://localhost:' + puerto));
