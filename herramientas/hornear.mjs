// Hornea un mapa de altura (PNG gris de 16 bits, cuadrado) a la textura que consume el motor.
// Uso: node herramientas/hornear.mjs <entrada.png> [nombre=relieve] [--lado=2048] [--prof=60] [--q=90]
// Salidas en assets/: <nombre>.webp (R,G = normal x,y · B = altura) y <nombre>_respaldo.jpg (imagen fija sin WebGL).
// Requiere ffmpeg y cwebp en el PATH.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const op = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')));
const pos = args.filter(a => !a.startsWith('--'));
if (!pos[0]) { console.error('falta la entrada'); process.exit(1); }
const entrada = pos[0], nombre = pos[1] || 'relieve';
const N = +(op.lado || 2048), PROF = +(op.prof || 60) * (N / 2048), Q = +(op.q || 90);
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'hornear-'));

const crudo = execFileSync('ffmpeg', ['-v', 'error', '-i', entrada, '-vf', `scale=${N}:${N}:flags=lanczos,format=gray16le`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 30 });
const h = new Float32Array(N * N);
for (let i = 0; i < N * N; i++) h[i] = crudo.readUInt16LE(i * 2) / 65535;

const rgb = Buffer.alloc(N * N * 3);
const at = (x, y) => h[Math.min(N - 1, Math.max(0, y)) * N + Math.min(N - 1, Math.max(0, x))];
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  // Sobel
  const gx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)) / 8;
  const gy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)) / 8;
  let nx = -gx * PROF, ny = -gy * PROF; const l = Math.hypot(nx, ny, 1); nx /= l; ny /= l;
  const o = (y * N + x) * 3;
  rgb[o] = Math.round((nx * 0.5 + 0.5) * 255); rgb[o + 1] = Math.round((ny * 0.5 + 0.5) * 255); rgb[o + 2] = Math.round(h[y * N + x] * 255);
}
const png = path.join(tmp, 'n.png');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${N}x${N}`, '-i', '-', png], { input: rgb, maxBuffer: 1 << 30 });
const salida = path.join(raiz, 'assets', nombre + '.webp');
execFileSync('cwebp', ['-quiet', '-q', String(Q), '-m', '6', '-sharp_yuv', ...(op.sinperdida ? ['-lossless'] : []), png, '-o', salida]);

// Error real de la compresión (grados de desviación de la normal).
const dec = execFileSync('ffmpeg', ['-v', 'error', '-i', salida, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 30 });
let suma = 0, max = 0, cuenta = 0;
for (let i = 0; i < N * N; i += 7) {
  const a = [rgb[i * 3] / 127.5 - 1, rgb[i * 3 + 1] / 127.5 - 1], b = [dec[i * 3] / 127.5 - 1, dec[i * 3 + 1] / 127.5 - 1];
  const az = Math.sqrt(Math.max(0, 1 - a[0] ** 2 - a[1] ** 2)), bz = Math.sqrt(Math.max(0, 1 - b[0] ** 2 - b[1] ** 2));
  const d = Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + az * bz)) * 180 / Math.PI;
  suma += d; cuenta++; if (d > max) max = d;
}

// Imagen fija de respaldo: el mismo relieve ya iluminado (para navegadores sin WebGL).
const M = 1024, f = N / M, gris = Buffer.alloc(M * M * 3);
const L = [-0.55, -0.62, 0.56]; const base = [233, 228, 219];
for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
  const o = ((y * f | 0) * N + (x * f | 0)) * 3;
  const nx = rgb[o] / 127.5 - 1, ny = rgb[o + 1] / 127.5 - 1, nz = Math.sqrt(Math.max(0.01, 1 - nx * nx - ny * ny));
  const s = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]) / L[2];
  const k = Math.min(1.12, 0.45 + 0.55 * s);
  for (let c = 0; c < 3; c++) gris[(y * M + x) * 3 + c] = Math.max(0, Math.min(255, base[c] * k));
}
const resp = path.join(raiz, 'assets', nombre + '_respaldo.jpg');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${M}x${M}`, '-i', '-', '-q:v', '6', resp], { input: gris, maxBuffer: 1 << 30 });
fs.rmSync(tmp, { recursive: true });
const kb = p => (fs.statSync(p).size / 1024).toFixed(0) + ' KB';
console.log(`${nombre}.webp ${N}px q${Q}${op.sinperdida ? ' sin pérdida' : ''}: ${kb(salida)} · error de normal medio ${(suma / cuenta).toFixed(2)}°, máximo ${max.toFixed(1)}° · respaldo ${kb(resp)}`);
