// Mide el prototipo con Chrome real (peso de carga y tiempos de cuadro) y saca capturas.
// Uso: PUPPETEER_DIR=/ruta/a/node_modules node herramientas/medir.mjs [carpeta_capturas]
// Requiere el servidor corriendo (node herramientas/servidor.mjs) y Google Chrome instalado.
import { createRequire } from 'node:module'; import path from 'node:path'; import fs from 'node:fs';
const require = createRequire(path.join(process.env.PUPPETEER_DIR || process.cwd(), 'x.js'));
const puppeteer = require('puppeteer-core');
const URL0 = process.env.URL || 'http://localhost:4317/';
const fotos = process.argv[2]; if (fotos) fs.mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise(r => setTimeout(r, ms));

const nav = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', args: ['--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--hide-scrollbars'] });

async function abrir({ w, h, dpr, movil, cpu, consulta = '' }) {
  const p = await nav.newPage(); const c = await p.createCDPSession();
  await p.setViewport({ width: w, height: h, deviceScaleFactor: dpr, isMobile: !!movil, hasTouch: !!movil });
  await c.send('Network.enable'); let bytes = 0, archivos = 0; const lista = [];
  const urls = {}; c.on('Network.requestWillBeSent', e => urls[e.requestId] = e.request.url);
  c.on('Network.loadingFinished', e => { bytes += e.encodedDataLength; archivos++; lista.push([urls[e.requestId]?.replace(URL0, '/'), e.encodedDataLength]); });
  await p.setCacheEnabled(false);
  if (cpu) await c.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await p.evaluateOnNewDocument(() => { window.__largas = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__largas.push(Math.round(e.duration)))).observe({ entryTypes: ['longtask'] }); });
  const t0 = Date.now(); await p.goto(URL0 + consulta, { waitUntil: 'load' }); const carga = Date.now() - t0;
  await p.waitForFunction(consulta.includes('quieto') ? 'window.relieve' : 'window.relieve && relieve.estadisticas().cuadros > 5', { timeout: 15000 });
  await espera(2600);
  return { p, c, peso: () => ({ kB: +(bytes / 1024).toFixed(1), archivos, lista, cargaMs: carga }) };
}
// Tiempos de cuadro medidos por fuera del motor, con requestAnimationFrame propio.
const empezar = (p) => p.evaluate(() => { relieve.reiniciarMedicion(); window.__dt = []; let a = 0; window.__on = true; const f = (t) => { if (a) window.__dt.push(t - a); a = t; if (window.__on) requestAnimationFrame(f); }; requestAnimationFrame(f); });
const terminar = (p) => p.evaluate(() => { window.__on = false; const v = window.__dt.slice().sort((a, b) => a - b), n = v.length, s = v.reduce((a, b) => a + b, 0);
  return { cuadros: n, fps: +(1000 / (s / n)).toFixed(1), mediana: +v[n >> 1].toFixed(1), p95: +v[Math.floor(n * .95)].toFixed(1), p99: +v[Math.floor(n * .99)].toFixed(1), peor: +v[n - 1].toFixed(1), sobre20ms: v.filter(x => x > 20).length, sobre34ms: v.filter(x => x > 34).length, tareasLargas: window.__largas.splice(0), motor: relieve.estadisticas() }; });
const foto = async (p, n) => { if (fotos) await p.screenshot({ path: path.join(fotos, n + '.jpg'), type: 'jpeg', quality: 82 }); };
const gpu = (p) => p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl'); const e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'desconocida'; });

const R = {};
// ---------- Escritorio ----------
{
  const { p, peso } = await abrir({ w: 1440, h: 900, dpr: 2 });
  R.gpu = await gpu(p); R.pesoEscritorio = peso();
  await empezar(p);
  for (let i = 0; i <= 300; i++) { const k = i / 300; await p.mouse.move(1440 * (.1 + .8 * k), 900 * (.5 + .32 * Math.sin(k * 11))); await espera(12); if (i === 190) await foto(p, 'escritorio-1-cursor'); }
  R.escritorioCursor = await terminar(p);
  await empezar(p);
  for (let i = 0; i < 90; i++) { await p.mouse.wheel({ deltaY: 40 }); await p.mouse.move(700 + 300 * Math.sin(i / 9), 450 + 150 * Math.cos(i / 7)); await espera(16); if (i === 60) await foto(p, 'escritorio-2-scroll'); }
  R.escritorioScroll = await terminar(p);
  await espera(9000); R.reposo = await p.evaluate(() => relieve.estadisticas().activo);
  await p.close();
}
// ---------- Teléfono de gama media emulado: 390×844, DPR 3, táctil, CPU 4× más lenta ----------
for (const modo of ['scroll', 'dedo', 'ambos']) {
  const { p, c, peso } = await abrir({ w: 390, h: 844, dpr: 3, movil: true, cpu: 4, consulta: '?modo=' + modo });
  if (modo === 'scroll') R.pesoTelefono = peso();
  await empezar(p);
  for (const d of [-1500, -1300, 900, -1400]) {
    const g = c.send('Input.synthesizeScrollGesture', { x: 200, y: 600, yDistance: d, speed: 900, gestureSourceType: 'touch' });
    await espera(700); if (d === -1300) await foto(p, 'telefono-' + modo); await g; await espera(250);
  }
  R['telefono_' + modo] = await terminar(p);
  if (modo === 'dedo') {  // dedo quieto sobre la pared, sin scroll (arrastre horizontal)
    await empezar(p);
    await c.send('Input.synthesizeScrollGesture', { x: 60, y: 420, xDistance: 260, yDistance: 0, speed: 300, gestureSourceType: 'touch' });
    await foto(p, 'telefono-dedo-arrastre'); R.telefono_dedo_arrastre = await terminar(p);
  }
  await p.close();
}
// ---------- Respaldos ----------
{ const { p } = await abrir({ w: 1440, h: 900, dpr: 2, consulta: '?quieto' }); await p.mouse.wheel({ deltaY: 500 }); await espera(600); await foto(p, 'respaldo-movimiento-reducido'); R.quietoActivo = await p.evaluate(() => relieve.estadisticas().activo); await p.close(); }
{ const p = await nav.newPage(); await p.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 }); await p.goto(URL0 + '?sinwebgl', { waitUntil: 'networkidle0' }); await foto(p, 'respaldo-sin-webgl'); R.sinWebgl = await p.evaluate(() => document.documentElement.className); await p.close(); }
await nav.close();
console.log(JSON.stringify(R, null, 1));
