// Paso 2 del método: un dibujo de línea en 2D se vuelve relieve.
// Rellena las formas cerradas, les da un perfil redondeado, graba las líneas interiores (venas) como surcos
// y saca una malla que empacar.mjs comprime para el motor.
// Uso: node herramientas/dibujo_a_malla.mjs <dibujo.png> <salida_sin_extension> [--paso=3] [--alto=0.011] [--radio=9] [--vista=archivo.png]
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const args = process.argv.slice(2), pos0 = args.filter(a => !a.startsWith('--'));
const op = (n, d) => { const a = args.find(a => a.startsWith('--' + n + '=')); return a ? a.split('=')[1] : d; };
const [entrada, salida] = pos0, PASO = +op('paso', 3), ALTO = +op('alto', 0.011), R = +op('radio', 9), UMBRAL = +op('umbral', 165);
const info = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', entrada]).toString().trim().split(',').map(Number);
const W = info[0], H = info[1], N = W * H;
const gris = execFileSync('ffmpeg', ['-v', 'error', '-i', entrada, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 1 << 30 });

// 1) Líneas y relleno: lo que el fondo no alcanza desde el borde es ornamento.
const linea = new Uint8Array(N); for (let i = 0; i < N; i++) linea[i] = gris[i] < UMBRAL ? 1 : 0;
const barrera = new Uint8Array(N);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; barrera[i] = linea[i] | linea[i - 1] | linea[i + 1] | linea[i - W] | linea[i + W]; }
const fuera = new Uint8Array(N), pila = new Int32Array(N); let np = 0;
const mete = (i) => { if (!fuera[i] && !barrera[i]) { fuera[i] = 1; pila[np++] = i; } };
for (let x = 0; x < W; x++) { mete(x); mete((H - 1) * W + x); } for (let y = 0; y < H; y++) { mete(y * W); mete(y * W + W - 1); }
while (np) { const i = pila[--np], x = i % W; if (x > 0) mete(i - 1); if (x < W - 1) mete(i + 1); if (i >= W) mete(i - W); if (i < N - W) mete(i + W); }

// Un hueco grande encerrado entre volutas también es pared, no una forma: se vacía si pasa de --hueco píxeles.
{ const HUECO = +op('hueco', 30000), visto = new Uint8Array(N), comp = new Int32Array(N);
  for (let s = 0; s < N; s++) { if (visto[s] || fuera[s] || barrera[s]) continue; let n = 0, fin = 0; comp[fin++] = s; visto[s] = 1;
    while (n < fin) { const i = comp[n++], x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && !visto[j] && !fuera[j] && !barrera[j]) { visto[j] = 1; comp[fin++] = j; } }
    if (fin > HUECO) for (let k = 0; k < fin; k++) fuera[comp[k]] = 1; } }

// 2) Distancia exacta al borde de cada forma (Felzenszwalb).
const INF = 1e12, d2 = new Float64Array(N); for (let i = 0; i < N; i++) d2[i] = fuera[i] ? 0 : INF;
function edt1(f, n, out) { const v = new Int32Array(n), z = new Float64Array(n + 1); let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1; q < n; q++) { let s; do { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0); k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
  k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; out[q] = (q - p) * (q - p) + f[p]; } }
{ const f = new Float64Array(Math.max(W, H)), o = new Float64Array(Math.max(W, H));
  for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) f[y] = d2[y * W + x]; edt1(f, H, o); for (let y = 0; y < H; y++) d2[y * W + x] = o[y]; }
  for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) f[x] = d2[y * W + x]; edt1(f, W, o); for (let x = 0; x < W; x++) d2[y * W + x] = o[x]; } }

// Distancia desde la pared hasta la forma más cercana: sirve para llevar el borde de la malla justo al contorno.
const dF = new Float32Array(N);
{ const t = new Float64Array(N); for (let i = 0; i < N; i++) t[i] = fuera[i] ? INF : 0; const f = new Float64Array(Math.max(W, H)), o = new Float64Array(Math.max(W, H));
  for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) f[y] = t[y * W + x]; edt1(f, H, o); for (let y = 0; y < H; y++) t[y * W + x] = o[y]; }
  for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) f[x] = t[y * W + x]; edt1(f, W, o); for (let x = 0; x < W; x++) dF[y * W + x] = Math.sqrt(o[x]); } }

// 3) Perfil redondeado + surcos en las líneas interiores.
const caja = (src, r) => { const t = new Float32Array(N), o = new Float32Array(N), k = 2 * r + 1;
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * W + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { t[y * W + x] = s / k; s += src[y * W + Math.min(W - 1, x + r + 1)] - src[y * W + Math.max(0, x - r)]; } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { o[y * W + x] = s / k; s += t[Math.min(H - 1, y + r + 1) * W + x] - t[Math.max(0, y - r) * W + x]; } }
  return o; };
let surco = new Float32Array(N), h = new Float32Array(N);
for (let i = 0; i < N; i++) { const d = Math.sqrt(d2[i]); if (d <= 0) continue;
  const p = d >= R ? 1 : Math.sqrt(1 - (1 - d / R) * (1 - d / R)); h[i] = p * (0.72 + 0.28 * Math.min(1, d / 48)); if (linea[i] && d > 4) surco[i] = 1; }
surco = caja(caja(surco, 1), 1);
for (let i = 0; i < N; i++) h[i] *= 1 - 0.42 * Math.min(1, surco[i] * 1.6);
h = caja(h, 1);
for (let i = 0; i < N; i++) if (fuera[i]) h[i] = 0;
const hb = caja(caja(h, 9), 9);

// 4) Malla: rejilla recortada a las formas; normales y oclusión sacadas del relieve a resolución completa.
let y0 = H, y1 = 0, x0 = W, x1 = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!fuera[y * W + x]) { if (y < y0) y0 = y; if (y > y1) y1 = y; if (x < x0) x0 = x; if (x > x1) x1 = x; }
const lado = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, S = ALTO * lado;
const gw = Math.floor((W - 1) / PASO) + 1, gh = Math.floor((H - 1) / PASO) + 1, idv = new Int32Array(gw * gh).fill(-1);
const pos = [], nor = [], ao = [], idx = [];
const vert = (gx, gy) => { const g = gy * gw + gx; if (idv[g] >= 0) return idv[g]; let x = gx * PASO, y = gy * PASO, i = y * W + x, fx = x, fy = y;
  if (fuera[i] && dF[i] > 0.5) {   // vértice sobre la pared: se corre hasta el contorno para que el borde no quede en escalera
    const ex = dF[y * W + Math.min(W - 1, x + 1)] - dF[y * W + Math.max(0, x - 1)], ey = dF[Math.min(H - 1, y + 1) * W + x] - dF[Math.max(0, y - 1) * W + x], el = Math.hypot(ex, ey) || 1;
    fx = x - ex / el * (dF[i] - 0.5); fy = y - ey / el * (dF[i] - 0.5); }
  const xa = Math.max(0, x - 1), xb = Math.min(W - 1, x + 1), ya = Math.max(0, y - 1), yb = Math.min(H - 1, y + 1);
  const dx = (h[y * W + xb] - h[y * W + xa]) / (xb - xa) * S, dy = (h[yb * W + x] - h[ya * W + x]) / (yb - ya) * S, l = Math.hypot(dx, dy, 1);
  pos.push((fx - cx) / lado, -(fy - cy) / lado, h[i] * ALTO); nor.push(-dx / l, dy / l, 1 / l);
  ao.push(1 - 0.75 * Math.max(0, Math.min(1, (hb[i] - h[i]) * 2.2))); return idv[g] = pos.length / 3 - 1; };
for (let gy = 0; gy < gh - 1; gy++) for (let gx = 0; gx < gw - 1; gx++) {
  const a = h[gy * PASO * W + gx * PASO], b = h[gy * PASO * W + (gx + 1) * PASO], c = h[(gy + 1) * PASO * W + gx * PASO], d = h[(gy + 1) * PASO * W + (gx + 1) * PASO];
  if (a + b + c + d <= 0) continue; const A = vert(gx, gy), B = vert(gx + 1, gy), C = vert(gx, gy + 1), D = vert(gx + 1, gy + 1);
  if (Math.abs(a - d) < Math.abs(b - c)) idx.push(A, C, D, A, D, B); else idx.push(A, C, B, B, C, D); }
const f32 = (a) => Buffer.from(new Float32Array(a).buffer);
fs.writeFileSync(salida + '.pos', f32(pos)); fs.writeFileSync(salida + '.nor', f32(nor)); fs.writeFileSync(salida + '.ao', f32(ao)); fs.writeFileSync(salida + '.idx', Buffer.from(new Uint32Array(idx).buffer));
fs.writeFileSync(salida + '.json', JSON.stringify({ vertices: pos.length / 3, triangulos: idx.length / 3, max: [(x1 - cx) / lado, 0.5, ALTO], ancho: (x1 - x0) / lado, origen: entrada }));
let lleno = 0; for (let i = 0; i < N; i++) lleno += !fuera[i];
console.log(`${W}×${H}, relleno ${(lleno / N * 100).toFixed(1)} %, ${pos.length / 3} vértices, ${idx.length / 3} triángulos, proporción ancho/alto ${((x1 - x0) / lado).toFixed(3)}`);
// Vista del relieve como imagen gris, para revisar el relleno sin abrir el navegador.
const vista = op('vista', ''); if (vista) { const g = Buffer.alloc(N); for (let i = 0; i < N; i++) g[i] = Math.round(h[i] * 255);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W}x${H}`, '-i', '-', vista], { input: g }); }
