// Comprime la malla que exporta preparar_blender.py al formato del motor (.malla, con meshoptimizer).
// Uso: MODULOS=/ruta/a/node_modules node herramientas/empacar.mjs <base_sin_extension> <salida.malla>
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const req = createRequire(path.join(process.env.MODULOS || process.cwd(), 'x.js'));
const { MeshoptEncoder } = await import(pathToFileURL(req.resolve('meshoptimizer')).href);
await MeshoptEncoder.ready;
const [base, salida] = process.argv.slice(2);
const meta = JSON.parse(fs.readFileSync(base + '.json', 'utf8'));
const f32 = (e) => { const b = fs.readFileSync(base + e); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
const pos = f32('.pos'), nor = f32('.nor'), ao = f32('.ao'); const ib = fs.readFileSync(base + '.idx'); let idx = new Uint32Array(ib.buffer.slice(ib.byteOffset, ib.byteOffset + ib.byteLength));
const n = meta.vertices, zmax = meta.max[2];
// 12 bytes por vértice: x,y,z,oclusión en int16 normalizado + normal en int8.
const STRIDE = 12; let vb = new Uint8Array(n * STRIDE); const dv = new DataView(vb.buffer);
for (let i = 0; i < n; i++) {
  dv.setInt16(i * 12, Math.round(Math.max(-1, Math.min(1, pos[i * 3] * 2)) * 32767), true);
  dv.setInt16(i * 12 + 2, Math.round(Math.max(-1, Math.min(1, pos[i * 3 + 1] * 2)) * 32767), true);
  dv.setInt16(i * 12 + 4, Math.round(Math.max(0, Math.min(1, pos[i * 3 + 2] / zmax)) * 32767), true);
  dv.setInt16(i * 12 + 6, Math.round(Math.max(0, Math.min(1, ao[i])) * 32767), true);
  for (let c = 0; c < 3; c++) dv.setInt8(i * 12 + 8 + c, Math.round(Math.max(-1, Math.min(1, nor[i * 3 + c])) * 127));
}
// Reordenar para caché y compresión.
const [remap, unicos] = MeshoptEncoder.reorderMesh(idx, true, true);
const vb2 = new Uint8Array(unicos * STRIDE);
for (let i = 0; i < n; i++) if (remap[i] !== 0xffffffff) vb2.set(vb.subarray(i * STRIDE, i * STRIDE + STRIDE), remap[i] * STRIDE);
const ev = MeshoptEncoder.encodeVertexBuffer(vb2, unicos, STRIDE), ei = MeshoptEncoder.encodeIndexBuffer(new Uint8Array(idx.buffer), idx.length, 4);
const cab = Buffer.from(JSON.stringify({ v: unicos, i: idx.length, stride: STRIDE, zmax, ancho: meta.ancho || 1, zpared: (meta.pared || 0) / zmax, bv: ev.length, bi: ei.length }));
const len = Buffer.alloc(4); len.writeUInt32LE(cab.length);
fs.writeFileSync(salida, Buffer.concat([len, cab, ev, ei]));
console.log(path.basename(salida), unicos, 'vértices', idx.length / 3, 'triángulos →', (fs.statSync(salida).size / 1024).toFixed(0), 'KB');
