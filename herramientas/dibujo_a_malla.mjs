// Paso 2 del método: un dibujo de línea en 2D se vuelve relieve.
// Rellena las formas cerradas, les da un perfil abombado, graba las líneas interiores (venas) como surcos y saca:
//   <salida>.pos/.nor/.ao/.idx/.json  → malla (la comprime empacar.mjs): da el volumen, la sombra y el paralaje
//   <textura.webp>                    → detalle por píxel: normal (rojo, verde) y oclusión (azul)
// Uso: node herramientas/dibujo_a_malla.mjs <dibujo.png> <salida_sin_extension> <textura.webp> [--paso=3] [--alto=0.013] [--radio=9] [--altoTextura=4080] [--vista=archivo.png]
import fs from 'node:fs'; import { execFileSync } from 'node:child_process';
const args = process.argv.slice(2), pos0 = args.filter(a => !a.startsWith('--'));
const op = (n, d) => { const a = args.find(a => a.startsWith('--' + n + '=')); return a ? a.split('=')[1] : d; };
const [entrada, salida, texSalida] = pos0, ALTO = +op('alto', 0.013), UMBRAL = +op('umbral', 165), ALTO_TEX = +op('altoTextura', 4080);
const ff = (a, o = {}) => execFileSync('ffmpeg', ['-v', 'error', ...a], { maxBuffer: 1 << 30, ...o });
const [W0, H0] = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', entrada]).toString().trim().split(',').map(Number);

// 0) Recortar al ornamento y agrandar: los contornos salen más finos que en el dibujo original.
const g0 = ff(['-i', entrada, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
let bx0 = W0, bx1 = 0, by0 = H0, by1 = 0; for (let y = 0; y < H0; y++) for (let x = 0; x < W0; x++) if (g0[y * W0 + x] < UMBRAL) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
const MARGEN = 8; bx0 = Math.max(0, bx0 - MARGEN); bx1 = Math.min(W0 - 1, bx1 + MARGEN);
const cw = (bx1 - bx0 + 1) & ~1, chh = (by1 - by0 + 1) & ~1, E = Math.min(2, ALTO_TEX / chh);
const W = Math.round(cw * E / 2) * 2, H = Math.round(chh * E / 2) * 2, N = W * H;
const gris = ff(['-i', entrada, '-vf', `crop=${cw}:${chh}:${bx0}:${by0},scale=${W}:${H}:flags=lanczos`, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
const R = +op('radio', 9) * E, PASO = Math.max(2, Math.round(+op('paso', 3) * E));

// 1) Líneas y relleno: lo que el fondo no alcanza desde los lados es ornamento.
const linea = new Uint8Array(N); for (let i = 0; i < N; i++) linea[i] = gris[i] < UMBRAL ? 1 : 0;
const barrera = new Uint8Array(N);
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; barrera[i] = linea[i] | linea[i - 1] | linea[i + 1] | linea[i - W] | linea[i + W]; }
const fuera = new Uint8Array(N), pila = new Int32Array(N); let np = 0;
const mete = (i) => { if (!fuera[i] && !barrera[i]) { fuera[i] = 1; pila[np++] = i; } };
for (let x = 0; x < W; x++) { mete(x); mete((H - 1) * W + x); } for (let y = 0; y < H; y++) { mete(y * W); mete(y * W + W - 1); }
while (np) { const i = pila[--np], x = i % W; if (x > 0) mete(i - 1); if (x < W - 1) mete(i + 1); if (i >= W) mete(i - W); if (i < N - W) mete(i + W); }
// Un hueco grande encerrado entre volutas también es pared, no una forma.
{ const HUECO = +op('hueco', 30000) * E * E, visto = new Uint8Array(N), comp = new Int32Array(N);
  for (let s = 0; s < N; s++) { if (visto[s] || fuera[s] || barrera[s]) continue; let n = 0, fin = 0; comp[fin++] = s; visto[s] = 1;
    while (n < fin) { const i = comp[n++], x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && !visto[j] && !fuera[j] && !barrera[j]) { visto[j] = 1; comp[fin++] = j; } }
    if (fin > HUECO) for (let k = 0; k < fin; k++) fuera[comp[k]] = 1; } }

// 2) Distancias exactas (Felzenszwalb): hacia adentro de cada forma, y desde la pared hasta la forma más cercana.
const INF = 1e12;
function edt1(f, n, out) { const v = new Int32Array(n), z = new Float64Array(n + 1); let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1; q < n; q++) { let s; do { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0); k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
  k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; out[q] = (q - p) * (q - p) + f[p]; } }
function distancia(cero) { const t = new Float64Array(N), r = new Float32Array(N), f = new Float64Array(Math.max(W, H)), o = new Float64Array(Math.max(W, H));
  for (let i = 0; i < N; i++) t[i] = cero(i) ? 0 : INF;
  for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) f[y] = t[y * W + x]; edt1(f, H, o); for (let y = 0; y < H; y++) t[y * W + x] = o[y]; }
  for (let y = 0; y < H; y++) { for (let x = 0; x < W; x++) f[x] = t[y * W + x]; edt1(f, W, o); for (let x = 0; x < W; x++) r[y * W + x] = Math.sqrt(o[x]); } return r; }
const dD = distancia(i => fuera[i]), dF = distancia(i => !fuera[i]);

// 3) Perfil abombado (lo ancho sube más que lo delgado) + surcos en las líneas interiores.
const caja = (src, r) => { const t = new Float32Array(N), o = new Float32Array(N), k = 2 * r + 1;
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * W + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { t[y * W + x] = s / k; s += src[y * W + Math.min(W - 1, x + r + 1)] - src[y * W + Math.max(0, x - r)]; } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { o[y * W + x] = s / k; s += t[Math.min(H - 1, y + r + 1) * W + x] - t[Math.max(0, y - r) * W + x]; } }
  return o; };
// Curvas finas: se suaviza la distancia con signo y se vuelve a trazar el contorno. Quita el temblor del trazo
// y los dientes del píxel sin engordar ni adelgazar las formas.
{ const rb = Math.max(1, Math.round(+op('suave', 1.4) * E)); let sd = new Float32Array(N);
  for (let i = 0; i < N; i++) sd[i] = fuera[i] ? -(dF[i] - .5) : dD[i] - .5;
  sd = caja(caja(caja(sd, rb), rb), rb);
  for (let i = 0; i < N; i++) { fuera[i] = sd[i] <= 0 ? 1 : 0; dD[i] = Math.max(0, sd[i]); dF[i] = Math.max(0, -sd[i]); } }
// Paso 3 del método, capas: cada forma cerrada por líneas (una hoja, un pétalo, un tramo de tallo) es una pieza con su
// propio nivel. Lo ancho queda arriba, lo delgado abajo, y cada pieza se inclina un poco para montarse sobre la vecina.
const CAPAS = +op('capas', 1), nivel = new Float32Array(N).fill(1);
if (CAPAS > 0) { const rc = Math.max(1, Math.round(+op('cierre', 1.5) * E)), muro = caja(caja(Float32Array.from(linea), rc), rc);   // líneas engordadas: cierran los trazos que casi se tocan
  const libre = (i) => !fuera[i] && muro[i] < .06, dP = distancia(i => !libre(i)), et = new Int32Array(N), cola = new Int32Array(N), piezas = [null];
  for (let s0 = 0; s0 < N; s0++) { if (et[s0] || !libre(s0)) continue; const id = piezas.length; let n = 0, fin = 0, sx = 0, sy = 0, grosor = 0; cola[fin++] = s0; et[s0] = id;
    while (n < fin) { const i = cola[n++], x = i % W, y = (i / W) | 0; sx += x; sy += y; if (dP[i] > grosor) grosor = dP[i];
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && !et[j] && libre(j)) { et[j] = id; cola[fin++] = j; } }
    let x0 = W, x1 = 0, y0 = H, y1 = 0; for (let k = 0; k < fin; k++) { const x = cola[k] % W, y = (cola[k] / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const az = Math.sin(id * 12.9898 + (sx / fin) * .37 + (sy / fin) * .71) * 43758.5453, ang = (az - Math.floor(az)) * Math.PI * 2;
    piezas.push({ area: fin, cx: sx / fin, cy: sy / fin, grosor, medio: Math.max(8 * E, Math.hypot(x1 - x0, y1 - y0) / 2), ux: Math.cos(ang), uy: Math.sin(ang) }); }
  // Las líneas y los bordes toman la pieza más cercana.
  { let n = 0, fin = 0; for (let i = 0; i < N; i++) if (et[i]) cola[fin++] = i;
    while (n < fin) { const i = cola[n++], x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && !et[j] && !fuera[j]) { et[j] = et[i]; cola[fin++] = j; } } }
  const GRANDE = N * 0.03; let cuenta = 0;
  for (let i = 0; i < N; i++) { const q = piezas[et[i]]; if (!q) continue; const x = i % W, y = (i / W) | 0;
    if (q.area > GRANDE || q.area < 60 * E * E) { nivel[i] = 0.5 + 0.5 * Math.sqrt(Math.min(1, dD[i] / (40 * E))) * 0.8; continue; }   // trozos enormes (líneas abiertas) o migajas: como antes
    const base = 0.32 + 0.56 * Math.sqrt(Math.min(1, q.grosor / (26 * E))), incl = Math.max(-1, Math.min(1, ((x - q.cx) * q.ux + (y - q.cy) * q.uy) / q.medio));
    const lomo = 0.84 + 0.16 * Math.sqrt(Math.min(1, dP[i] / Math.max(1, q.grosor)));   // cada pieza es un poco almohadillada
    nivel[i] = Math.min(1, base * (1 + 0.26 * CAPAS * incl) * lomo); }
  for (const q of piezas) if (q && q.area <= GRANDE && q.area >= 60 * E * E) cuenta++;
  const rn = Math.max(1, Math.round(0.9 * E)), nb = caja(caja(nivel, rn), rn); nivel.set(nb); console.log(`capas: ${cuenta} piezas con nivel propio de ${piezas.length - 1}`); }
let surco = new Float32Array(N), h = new Float32Array(N);
for (let i = 0; i < N; i++) { const d = dD[i]; if (d <= 0) continue;
  const p = d >= R ? 1 : Math.pow(Math.sin(d / R * Math.PI / 2), 0.8), gordo = Math.min(1, d / (40 * E));
  h[i] = p * (CAPAS > 0 ? nivel[i] : 0.5 + 0.5 * Math.sqrt(gordo)); if (linea[i] && d > 4 * E) surco[i] = 1; }
const rs = Math.max(1, Math.round(1.6 * E)); surco = caja(caja(caja(surco, rs), rs), rs);
for (let i = 0; i < N; i++) h[i] *= 1 - (CAPAS > 0 ? 0.36 : 0.5) * Math.min(1, surco[i] * 2.4);
h = caja(caja(caja(h, 1), 1), 1);
for (let i = 0; i < N; i++) if (fuera[i]) h[i] = 0;
const hb = caja(caja(h, Math.round(9 * E)), Math.round(9 * E));
const S = ALTO * H;   // altura máxima en píxeles
const oclu = (i) => 1 - 0.75 * Math.max(0, Math.min(1, (hb[i] - h[i]) * 2.2));

// 4) Textura de detalle en gris, tres columnas lado a lado: normal x, normal y, oclusión.
if (texSalida) { const W3 = W * 3, g = Buffer.alloc(W3 * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, xa = Math.max(0, x - 1), xb = Math.min(W - 1, x + 1), ya = Math.max(0, y - 1), yb = Math.min(H - 1, y + 1);
    const dx = (h[y * W + xb] - h[y * W + xa]) / (xb - xa) * S, dy = (h[yb * W + x] - h[ya * W + x]) / (yb - ya) * S, l = Math.hypot(dx, dy, 1), o = y * W3 + x;
    g[o] = Math.round((-dx / l * .5 + .5) * 255); g[o + W] = Math.round((-dy / l * .5 + .5) * 255); g[o + 2 * W] = Math.round(oclu(i) * 255); }
  const tmp = texSalida + '.tmp.png'; ff(['-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W3}x${H}`, '-i', '-', tmp], { input: g });
  execFileSync('cwebp', ['-quiet', '-q', op('q', '93'), '-m', '6', tmp, '-o', texSalida]); fs.unlinkSync(tmp); }

// 5) Malla: rejilla recortada a las formas, con el borde corrido hasta el contorno.
const gw = Math.floor((W - 1) / PASO) + 1, gh = Math.floor((H - 1) / PASO) + 1, idv = new Int32Array(gw * gh).fill(-1);
const pos = [], nor = [], ao = [], idx = [];
const vert = (gx, gy) => { const g = gy * gw + gx; if (idv[g] >= 0) return idv[g]; const x = gx * PASO, y = gy * PASO, i = y * W + x; let fx = x, fy = y;
  if (fuera[i] && dF[i] > 0) { const ex = dF[y * W + Math.min(W - 1, x + 1)] - dF[y * W + Math.max(0, x - 1)], ey = dF[Math.min(H - 1, y + 1) * W + x] - dF[Math.max(0, y - 1) * W + x], el = Math.hypot(ex, ey) || 1;
    fx = x - ex / el * dF[i]; fy = y - ey / el * dF[i]; }
  const xa = Math.max(0, x - 2), xb = Math.min(W - 1, x + 2), ya = Math.max(0, y - 2), yb = Math.min(H - 1, y + 2);
  const dx = (h[y * W + xb] - h[y * W + xa]) / (xb - xa) * S, dy = (h[yb * W + x] - h[ya * W + x]) / (yb - ya) * S, l = Math.hypot(dx, dy, 1);
  pos.push((fx - W / 2) / H, -(fy - H / 2) / H, h[i] * ALTO); nor.push(-dx / l, dy / l, 1 / l); ao.push(oclu(i)); return idv[g] = pos.length / 3 - 1; };
for (let gy = 0; gy < gh - 1; gy++) for (let gx = 0; gx < gw - 1; gx++) {
  const a = h[gy * PASO * W + gx * PASO], b = h[gy * PASO * W + (gx + 1) * PASO], c = h[(gy + 1) * PASO * W + gx * PASO], d = h[(gy + 1) * PASO * W + (gx + 1) * PASO];
  if (a + b + c + d <= 0) continue; const A = vert(gx, gy), B = vert(gx + 1, gy), C = vert(gx, gy + 1), D = vert(gx + 1, gy + 1);
  if (Math.abs(a - d) < Math.abs(b - c)) idx.push(A, C, D, A, D, B); else idx.push(A, C, B, B, C, D); }
const f32 = (a) => Buffer.from(new Float32Array(a).buffer);
fs.writeFileSync(salida + '.pos', f32(pos)); fs.writeFileSync(salida + '.nor', f32(nor)); fs.writeFileSync(salida + '.ao', f32(ao)); fs.writeFileSync(salida + '.idx', Buffer.from(new Uint32Array(idx).buffer));
fs.writeFileSync(salida + '.json', JSON.stringify({ vertices: pos.length / 3, triangulos: idx.length / 3, max: [W / H / 2, 0.5, ALTO], ancho: W / H, origen: entrada }));
console.log(`${W0}×${H0} → ${W}×${H} (×${E.toFixed(2)}), ${pos.length / 3} vértices, ${idx.length / 3} triángulos, ancho/alto ${(W / H).toFixed(3)}${texSalida ? ', textura ' + (fs.statSync(texSalida).size / 1024).toFixed(0) + ' KB' : ''}`);
const vista = op('vista', ''); if (vista) { const g = Buffer.alloc(N); for (let i = 0; i < N; i++) g[i] = Math.round(h[i] * 255); ff(['-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${W}x${H}`, '-i', '-', vista], { input: g }); }
