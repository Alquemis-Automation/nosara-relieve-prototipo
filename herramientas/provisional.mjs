// Genera un mapa de altura PROVISIONAL (arabesco vegetal) en PNG de 16 bits, escala de grises.
// Uso: node herramientas/provisional.mjs  ->  fuente/provisional_altura16.png
// Es solo un sustituto mientras llegan los relieves reales de web/modelos/salida/.
import zlib from 'node:zlib';
import fs from 'node:fs';

const W = 2048, H = 2048;
const h = new Float32Array(W * H);

function esfera(cx, cy, r, alto) {
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d2 = (x - cx) ** 2 + (y - cy) ** 2;
    if (d2 < r2) { const v = alto * Math.sqrt(1 - d2 / r2); const i = y * W + x; if (v > h[i]) h[i] = v; }
  }
}
// Tubo: curva p(t) con radio y alto variables.
function tubo(p, radio, alto, pasos = 600) {
  for (let i = 0; i <= pasos; i++) { const t = i / pasos; const [x, y] = p(t); esfera(x, y, radio(t), alto(t)); }
}
// Hoja: eje recto con leve curvatura, perfil abombado con nervio central.
function hoja(x0, y0, ang, L, ancho, alto, curva = 0.12) {
  const c = Math.cos(ang), s = Math.sin(ang), R = L + ancho;
  const bx0 = Math.max(0, Math.floor(x0 - R)), bx1 = Math.min(W - 1, Math.ceil(x0 + R));
  const by0 = Math.max(0, Math.floor(y0 - R)), by1 = Math.min(H - 1, Math.ceil(y0 + R));
  for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
    const dx = x - x0, dy = y - y0;
    const u = (dx * c + dy * s) / L; if (u <= 0 || u >= 1) continue;
    let v = -dx * s + dy * c; v -= curva * L * Math.sin(Math.PI * u);
    const w = ancho * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.75)), 0.9); if (w <= 0.5) continue;
    const q = Math.abs(v) / w; if (q >= 1) continue;
    let z = alto * Math.sqrt(1 - q * q) * (0.55 + 0.45 * q) * (0.6 + 0.4 * Math.sin(Math.PI * u));
    z += alto * 0.22 * Math.exp(-(v * v) / (2 * (ancho * 0.07) ** 2)) * (1 - u); // nervio
    // nervaduras laterales suaves
    z += alto * 0.05 * Math.sin((u * 9 - q * 2.2) * Math.PI * 2) * (1 - q) * q * 2;
    const i = y * W + x; if (z > h[i]) h[i] = z;
  }
}
function flor(cx, cy, R, n, rot) {
  for (let k = 0; k < n; k++) { const a = rot + (k / n) * Math.PI * 2; hoja(cx + Math.cos(a) * R * 0.12, cy + Math.sin(a) * R * 0.12, a, R, R * 0.34, 0.62, 0); }
  for (let k = 0; k < n; k++) { const a = rot + ((k + 0.5) / n) * Math.PI * 2; hoja(cx + Math.cos(a) * R * 0.08, cy + Math.sin(a) * R * 0.08, a, R * 0.6, R * 0.24, 0.8, 0); }
  esfera(cx, cy, R * 0.2, 1.0);
  for (let k = 0; k < 9; k++) { const a = k * 2.4; esfera(cx + Math.cos(a) * R * 0.11, cy + Math.sin(a) * R * 0.11, R * 0.05, 1.0); }
}

const cx = W / 2, A = W * 0.19, K = 3;
const tallo = (t) => { const y = t * H; return [cx + A * Math.cos(Math.PI * K * y / H), y]; };
tubo(tallo, () => 17, () => 0.5, 1400);

// Hojas a lo largo del tallo, alternando lados.
for (let i = 0; i < 22; i++) {
  const t = (i + 0.5) / 22; const [x, y] = tallo(t); const [x2, y2] = tallo(t + 0.002);
  const tang = Math.atan2(y2 - y, x2 - x); const lado = i % 2 ? 1 : -1;
  hoja(x, y, tang + lado * 0.95, 120 + 40 * Math.sin(i * 1.7), 34 + 8 * Math.cos(i), 0.5, 0.14 * lado);
}

// Roleos (espirales) en los huecos de la onda, con flor en el centro.
function roleo(Cx, Cy, R0, a0, giro, lado) {
  const esp = (t) => { const r = R0 * (1 - t) ** 1.15 + 6; const a = a0 + lado * giro * t; return [Cx + r * Math.cos(a), Cy + r * Math.sin(a)]; };
  tubo(esp, (t) => 15 - 8 * t, (t) => 0.48 - 0.1 * t, 1200);
  for (let i = 1; i < 9; i++) {
    const t = i / 11; const [x, y] = esp(t); const ang = Math.atan2(y - Cy, x - Cx);
    hoja(x, y, ang + lado * 0.5, 100 * (1 - t * 0.6), 30 * (1 - t * 0.5), 0.46, 0.15 * lado);
  }
  flor(Cx, Cy, R0 * 0.3, 7, a0);
  return esp(0);
}
for (const [fy, lado] of [[1 / 3, 1], [2 / 3, -1]]) {
  const y = fy * H; const xs = cx + A * Math.cos(Math.PI * K * fy); const dir = xs < cx ? 1 : -1;
  const Cx = cx + dir * A * 1.25, Cy = y; const R0 = W * 0.17;
  const a0 = dir > 0 ? Math.PI * 0.75 : Math.PI * 0.25;
  const [sx, sy] = roleo(Cx, Cy, R0, a0, Math.PI * 3.1, lado * dir);
  const [px, py] = tallo(fy - 0.07);
  tubo((t) => [px + (sx - px) * t + dir * 40 * Math.sin(Math.PI * t), py + (sy - py) * t - 30 * Math.sin(Math.PI * t)], () => 15, () => 0.48, 300);
}
// Flores sueltas y un racimo de potes (guiño a los potes de cerumen).
flor(cx - A * 1.55, H * 0.1, 120, 6, 0.3);
flor(cx + A * 1.6, H * 0.9, 130, 8, 0.9);
flor(cx - A * 1.7, H * 0.52, 90, 5, 1.2);
{
  const px = cx + A * 1.55, py = H * 0.5;
  const pts = [[0, 0, 62], [95, 30, 50], [-80, 55, 54], [20, 105, 58], [-55, -75, 46], [70, -70, 44], [130, 110, 40], [-130, -20, 38]];
  for (const [dx, dy, r] of pts) { esfera(px + dx, py + dy, r, 0.85); esfera(px + dx, py + dy, r * 0.28, 0.97); }
}

// Suavizado (dos pasadas de caja separable, radio 2) para quitar dientes.
function caja(src, r) {
  const tmp = new Float32Array(W * H), out = new Float32Array(W * H), n = 2 * r + 1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let k = -r; k <= r; k++) s += src[y * W + Math.min(W - 1, Math.max(0, x + k))]; tmp[y * W + x] = s / n; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0; for (let k = -r; k <= r; k++) s += tmp[Math.min(H - 1, Math.max(0, y + k)) * W + x]; out[y * W + x] = s / n; }
  return out;
}
const suave = caja(caja(h, 2), 2);

// PNG de 16 bits en gris.
function chunk(tipo, datos) {
  const len = Buffer.alloc(4); len.writeUInt32BE(datos.length);
  const td = Buffer.concat([Buffer.from(tipo), datos]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
}
const raw = Buffer.alloc(H * (1 + W * 2));
for (let y = 0; y < H; y++) { const o = y * (1 + W * 2); raw[o] = 0; for (let x = 0; x < W; x++) raw.writeUInt16BE(Math.round(Math.min(1, Math.max(0, suave[y * W + x])) * 65535), o + 1 + x * 2); }
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 16; ihdr[9] = 0;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
fs.writeFileSync(new URL('../fuente/provisional_altura16.png', import.meta.url), png);
console.log('listo', (png.length / 1024).toFixed(0) + ' KB');
