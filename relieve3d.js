// Motor de relieve v2 — esculturas con volumen real (WebGL 2, sin librería de escena).
// Cada pieza es una malla acostada sobre la pared. Una máscara que sigue al puntero decide, vértice por vértice,
// en qué etapa está: pared lisa → papel marcado (pliegues y rayas) → se levanta por capas → volumen pleno con sombra.
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';

const COMUN = `
uniform vec2 uRes; uniform float uScroll;
uniform vec3 uLuz, uBase, uSombra, uBrillo, uTBase, uTSombra, uTBrillo; uniform float uGrano, uMetal;
float gT = 0.;                                              // cuánto del material propio de la pieza (oro) se ve: crece al revelarse
uniform sampler2D uRuido;
// El mismo yeso para la pared y para las piezas: aplastada, una pieza es indistinguible de la pared.
vec3 yeso(vec3 N, vec2 pag, float oclusion, float sombra){
  vec2 ru = pag/230.;
  vec4 n0 = texture(uRuido, ru*.31+.11), n1 = texture(uRuido, ru), n2 = texture(uRuido, ru*4.3+.37);
  vec2 grano = (n2.ba-.5)*uGrano*.16 + (texture(uRuido, ru*17.).ba-.5)*uGrano*.10;
  N = normalize(vec3(N.xy + grano*N.z, N.z));
  float luz = dot(N, uLuz)/uLuz.z;
  luz *= (1.-.42*sombra) * mix(.42, 1., oclusion);
  vec3 base = mix(uBase, uTBase, gT)*(1. + (n0.g-.5)*.06 + (n1.g-.5)*.02 + (n2.r-.5)*.015);
  // Yeso mate: la pared plana vale 1; lo que mira a la luz apenas aclara, lo que le da la espalda cae a la sombra.
  float claro = 1. - exp(-max(luz-1., 0.)*1.6);
  float tono = smoothstep(-.7, 1., luz); tono = .16 + .84*tono*tono*(3. - 2.*tono)/1.;       // sombras suaves, nunca negras: yeso, no tinta
  vec3 col = mix(mix(uSombra, uTSombra, gT), base, clamp(tono/.9999, 0., 1.));
  col = mix(col, mix(uBrillo, uTBrillo, gT), claro*(.5 + .4*uMetal*gT));
  return col + (n2.b-.5)/255.;
}`;

const VERT_PANTALLA = `#version 300 es
in vec2 p; out vec2 vUv; void main(){ vUv = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;

const FRAG_MASCARA = `#version 300 es
precision highp float;
uniform sampler2D uPrev; uniform vec2 uRes; uniform float uDy, uBaja, uRadio, uTinta; uniform vec4 uSeg;
in vec2 vUv; out vec4 o;
void main(){
  vec2 px = vec2(vUv.x, 1.-vUv.y)*uRes; float sy = px.y + uDy;
  float prev = (sy >= 0. && sy <= uRes.y) ? texture(uPrev, vec2(vUv.x, 1.-sy/uRes.y)).r : 0.;
  prev = max(prev - uBaja, 0.);
  vec2 pa = px-uSeg.xy, ba = uSeg.zw-uSeg.xy;
  float d = length(pa - ba*clamp(dot(pa,ba)/max(dot(ba,ba),1e-4), 0., 1.));
  float b = 1.-smoothstep(0., uRadio, d);
  o = vec4(min(1., prev + b*b*uTinta));
}`;

const FRAG_PARED = `#version 300 es
precision highp float;
${COMUN}
uniform sampler2D uSombraTex; uniform vec2 uTexel;
in vec2 vUv; out vec4 o;
void main(){
  vec2 px = vec2(vUv.x, 1.-vUv.y)*uRes; vec2 pag = px + vec2(0., uScroll);
  float s = 0.;                                   // penumbra: 9 lecturas de la altura que tapa la luz
  for (int i = 0; i < 9; i++) { vec2 d = vec2(float(i%3)-1., float(i/3)-1.)*uTexel*1.6; s += smoothstep(.0, .16, texture(uSombraTex, vUv+d).r); }
  o = vec4(yeso(vec3(0.,0.,1.), pag, 1., s/9.), 1.);
}`;

// Vértice de las piezas. modo 0 = dibujar, 1 = proyectar sombra (guarda la altura del que tapa).
const VERT_PIEZA = `#version 300 es
precision highp float;
in vec4 aPos; in vec3 aNor;
${COMUN}
uniform sampler2D uMask;
uniform vec2 uCentro; uniform float uTam, uZmax, uTodo, uPersp, uProf; uniform vec4 uRot; uniform vec2 uInclina; uniform int uModo; uniform float uAncho, uZ0;
out vec3 vN; out vec2 vPag, vUv; out float vAo, vSube, vMarca, vAlto, vF;
void main(){
  vec2 l = vec2(aPos.x, -aPos.y)*.5;                          // local, y hacia abajo
  l = vec2(l.x*uRot.x - l.y*uRot.y, l.x*uRot.y + l.y*uRot.x); l.x *= uRot.z;
  vec2 pag = uCentro + l*uTam; vec2 px = pag - vec2(0., uScroll);
  // Etapa de este vértice según la máscara (con borde roto por ruido).
  float m = texture(uMask, vec2(px.x/uRes.x, 1.-px.y/uRes.y)).r;
  vec4 n1 = texture(uRuido, pag/230.), n0 = texture(uRuido, pag/230.*.31+.11);
  float e = smoothstep(-.05, 1.2, m*1.9 - (n1.r*.10 + n0.r*.36));
  e = max(e, uTodo);
  float e2 = e;
  float sube = smoothstep(.40, 1., e2); sube = sube*sube*(3.-2.*sube);
  float marca = smoothstep(.02, .30, e2);                     // papel marcado: aparece antes de levantarse
  float zz = aPos.z - uZ0;                                    // altura sobre la pared; negativa = tallado hacia adentro
  float capas = mix(1., sube, max(zz, 0.)*.6);                     // lo más alto se levanta de último (sin cruzarse con lo de abajo)
  float zr = zz*(sube*capas + .004);
  float alto = zr*uZmax*uTam*uProf;                                 // altura en px
  vec3 n = vec3(aNor.x, -aNor.y, aNor.z);
  n.xy = vec2(n.x*uRot.x - n.y*uRot.y, n.x*uRot.y + n.y*uRot.x); n.x *= uRot.z;
  float f = mix(.36*marca, 1., sube);                          // cuánta forma se deja ver en la luz
  vN = vec3(n.xy*f*uProf, mix(1., n.z, f)); vF = f; vUv = vec2(aPos.x*.5/uAncho + .5, .5 - aPos.y*.5);
  vPag = pag; vAo = mix(1., aPos.w, sube); vSube = sube; vMarca = marca*(1.-sube); vAlto = alto;
  vec2 fuga = (px - uRes*.5)/uRes.x*uPersp + uInclina;        // perspectiva suave: lo alto se abre hacia afuera
  if (uModo == 1) px -= uLuz.xy/uLuz.z*min(alto, 400.)*.55;   // sombra sobre la pared
  else px += fuga*alto;
  gl_Position = vec4(px.x/uRes.x*2.-1., 1.-px.y/uRes.y*2., .6 - aPos.z*.5, 1.);
}`;

const FRAG_SOMBRA = `#version 300 es
precision highp float; in float vSube; in float vAlto; uniform float uTam; out vec4 o;
void main(){ o = vec4(vAlto/400., 0., 0., 1.); }`;

const FRAG_PIEZA = `#version 300 es
precision highp float;
${COMUN}
uniform sampler2D uSombraTex; uniform vec2 uTexel;
uniform sampler2D uDetalle; uniform float uConDetalle, uProf; uniform vec4 uRot;
in vec3 vN; in vec2 vPag, vUv; in float vAo, vSube, vMarca, vAlto, vF; out vec4 o;
void main(){
  vec3 N = normalize(vN); float ao = vAo;
  if (uConDetalle > .5) {                                     // detalle por píxel: normal y oclusión de la textura
    float u = clamp(vUv.x, .003, .997)/3.;                     // tres columnas: normal x, normal y, oclusión
    vec2 n = vec2(texture(uDetalle, vec2(u, vUv.y)).r, texture(uDetalle, vec2(u + 1./3., vUv.y)).r)*2. - 1.; float tao = texture(uDetalle, vec2(u + 2./3., vUv.y)).r;
    n = vec2(n.x*uRot.x - n.y*uRot.y, n.x*uRot.y + n.y*uRot.x); n.x *= uRot.z;
    N = normalize(vec3(n*vF*uProf, mix(1., sqrt(max(1. - dot(n, n), .03)), vF))); ao = mix(1., tao, vSube);
  }
  if (N.z < 0.) N = -N;
  // Papel rayado: trazos finos mientras la pieza está aplastada; se borran solos.
  vec2 r = vec2(vPag.x*.82 + vPag.y*.57, -vPag.x*.57 + vPag.y*.82);
  float raya = texture(uRuido, r*vec2(1./7., 1./190.)).b + texture(uRuido, r*vec2(1./230., 1./11.)+.3).a - 1.;
  N = normalize(vec3(N.xy + raya*vMarca*.5, N.z));
  // Sombra de otras partes de la pieza: ¿algo más alto tapa la luz?
  vec2 px = vPag - vec2(0., uScroll); vec2 q = px - uLuz.xy/uLuz.z*min(vAlto, 400.)*.55;
  vec2 uv = vec2(q.x/uRes.x, 1.-q.y/uRes.y); float s = 0.;
  for (int i = 0; i < 4; i++) { vec2 d = vec2(float(i%2)-.5, float(i/2)-.5)*uTexel*2.2; s += smoothstep(.015, .12, texture(uSombraTex, uv+d).r - vAlto/400.); }
  gT = uMetal > 0. ? smoothstep(.1, .8, vF) : 0.;
  o = vec4(yeso(N, vPag, ao, s*.10*vSube), 1.);
}`;

const POR_DEFECTO = {
  colorBase: '#e9e4db', colorSombra: '#cdc7c1', colorBrillo: '#ffffff',
  luzAngulo: 100, luzAltura: 0.44, grano: 2, profundidad: 1,
  radio: 0, duracion: 4.8, dprMax: 2, perspectiva: 0, modo: 'auto',
  piezas: [],               // [{ malla: 'url', textura?, x, y, tam, rot, espejo, color? }] en px de página; o una función (ancho, alto) => [...]
};
const hex = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

export function crearRelieve(canvas, opciones = {}) {
  const P = { ...POR_DEFECTO, ...opciones };
  const quieto = matchMedia('(prefers-reduced-motion: reduce)');
  const hayHover = matchMedia('(hover: hover) and (pointer: fine)').matches;
  let forzarQuieto = !!opciones.quieto;
  const gl = !opciones.sinWebgl && canvas.getContext('webgl2', { alpha: false, antialias: opciones.suavizado !== false, depth: true, stencil: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: !opciones.permitirSoftware });
  if (!gl) { document.documentElement.classList.add('sin-webgl'); return null; }
  document.documentElement.classList.add('con-webgl');

  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) + '\n' + s.split('\n').slice(0, 4).join('\n')); return o; };
  const prog = (v, f, attrs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, v)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, f)); attrs.forEach((a, i) => gl.bindAttribLocation(p, i, a)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name; u[nm] = gl.getUniformLocation(p, nm); } return { p, u }; };
  const tex = (min, wrap) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap); return t; };
  const destino = (w, h) => { const t = tex(gl.LINEAR, gl.CLAMP_TO_EDGE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return { t, f, w, h }; };

  function ruido() {
    const n = 256, d = new Uint8Array(n * n * 4), a = new Float32Array(n * n * 2);
    let s = 1234567; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let c = 0; c < 2; c++) for (const [celda, peso] of [[32, .55], [16, .3], [8, .15]]) {
      const g = n / celda, v = new Float32Array(g * g).map(rnd);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const fx = x / celda, fy = y / celda, x0 = fx | 0, y0 = fy | 0; let tx = fx - x0, ty = fy - y0; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
        const A = v[y0 % g * g + x0 % g], B = v[y0 % g * g + (x0 + 1) % g], C = v[(y0 + 1) % g * g + x0 % g], D = v[(y0 + 1) % g * g + (x0 + 1) % g];
        a[(y * n + x) * 2 + c] += peso * (A + (B - A) * tx + (C - A) * ty + (A - B - C + D) * tx * ty);
      }
    }
    for (let i = 0; i < n * n; i++) { d[i * 4] = a[i * 2] * 255; d[i * 4 + 1] = a[i * 2 + 1] * 255; d[i * 4 + 2] = rnd() * 255; d[i * 4 + 3] = rnd() * 255; }
    return d;
  }

  let pM, pPared, pPieza, pSombra, vaoPantalla, texRuido, masc = [], somb = null, mw = 0, mh = 0, perdido = false;
  const mallas = new Map();     // url → { vao, n, zmax } | 'cargando'
  let bytesMallas = 0;
  function iniciarGL() {
    pM = prog(VERT_PANTALLA, FRAG_MASCARA, ['p']); pPared = prog(VERT_PANTALLA, FRAG_PARED, ['p']);
    pPieza = prog(VERT_PIEZA, FRAG_PIEZA, ['aPos', 'aNor']); pSombra = prog(VERT_PIEZA, FRAG_SOMBRA, ['aPos', 'aNor']);
    vaoPantalla = gl.createVertexArray(); gl.bindVertexArray(vaoPantalla);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    texRuido = tex(gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, ruido()); gl.generateMipmap(gl.TEXTURE_2D);
    texturas.clear(); mw = 0; medir(true);
    for (const [url, m] of mallas) if (m.datos) subirMalla(url, m.datos);
  }
  function subirMalla(url, d) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, d.vb, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.SHORT, true, 12, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 12, 8);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.ib, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    mallas.set(url, { vao, n: d.cab.i, zmax: d.cab.zmax, ancho: d.cab.ancho || 1, z0: d.cab.zpared || 0, datos: d });
    despertar();
  }
  const texDe = (z) => (z.texturaChica && canvas.clientWidth < 700) ? z.texturaChica : z.textura;   // en teléfono basta la textura chica
  const texturas = new Map();   // url → textura de detalle (o null mientras llega)
  function cargarTextura(url) {
    if (texturas.has(url)) return; texturas.set(url, null);
    const subir = (im) => { if (perdido) return; const t = tex(gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D);
      const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      texturas.set(url, t); bytesTexturas++; if (im.close) im.close(); despertar(); };
    const conImagen = () => { const im = new Image(); im.decoding = 'async'; im.onload = () => subir(im); im.src = url; };
    // La imagen se descomprime fuera del hilo principal; al llegar solo queda subirla a la tarjeta.
    if (self.createImageBitmap) fetch(url).then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })).then(subir, conImagen);
    else conImagen();
  }
  let bytesTexturas = 0, conTrabajador = 0;
  async function cargarMalla(url) {
    if (mallas.has(url)) return; mallas.set(url, {});
    const buf = await (await fetch(url)).arrayBuffer(); bytesMallas += buf.byteLength;
    const dv = new DataView(buf), lc = dv.getUint32(0, true), cab = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, lc)));
    // La malla se descomprime en un trabajador aparte (si el navegador no lo deja, en el hilo principal).
    if (!conTrabajador) { conTrabajador = 1; try { MeshoptDecoder.useWorkers(1); } catch (e) { conTrabajador = 2; } }
    await MeshoptDecoder.ready;
    const fv = new Uint8Array(buf, 4 + lc, cab.bv), fi = new Uint8Array(buf, 4 + lc + cab.bv, cab.bi); let vb, ib;
    try { if (conTrabajador !== 1) throw 0;
      [vb, ib] = await Promise.all([MeshoptDecoder.decodeGltfBufferAsync(cab.v, cab.stride, fv, 'ATTRIBUTES'), MeshoptDecoder.decodeGltfBufferAsync(cab.i, 4, fi, 'TRIANGLES')]);
      ib = new Uint32Array(ib.buffer, ib.byteOffset, cab.i);
    } catch (e) { vb = new Uint8Array(cab.v * cab.stride); ib = new Uint32Array(cab.i);
      MeshoptDecoder.decodeVertexBuffer(vb, cab.v, cab.stride, fv); MeshoptDecoder.decodeIndexBuffer(new Uint8Array(ib.buffer), cab.i, 4, fi); }
    if (!perdido) subirMalla(url, { cab, vb, ib });
  }

  let cw = 1, ch = 1, escala = 1, piezas = [];
  const esTactil = !hayHover;
  function colocar() { piezas = typeof P.piezas === 'function' ? P.piezas(cw, ch) : P.piezas; pedirCercanas(scrollY); }
  // Cada malla se descarga cuando su pieza está a menos de pantalla y media: la primera carga solo trae lo que se ve.
  function pedirCercanas(sy) { for (const z of piezas) if (z.y + z.tam > sy - ch && z.y - z.tam < sy + ch * 2.5) { cargarMalla(z.malla); const t = texDe(z); if (t) cargarTextura(t); } }
  function medir(forzar) {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, P.dprMax) * escala, bw = Math.round(w * dpr), bh = Math.round(h * dpr);
    if (!forzar && bw === canvas.width && bh === canvas.height) return;
    cw = w; ch = h; canvas.width = bw; canvas.height = bh;
    const nmw = Math.max(16, Math.round(w / 6)), nmh = Math.max(16, Math.round(h / 6));
    if (forzar || nmw !== mw || nmh !== mh) { mw = nmw; mh = nmh; for (const f of masc) { gl.deleteTexture(f.t); gl.deleteFramebuffer(f.f); } masc = [destino(mw, mh), destino(mw, mh)]; }
    if (somb) { gl.deleteTexture(somb.t); gl.deleteFramebuffer(somb.f); }
    somb = destino(Math.round(bw / 2), Math.round(bh / 2));
    colocar(); despertar();
  }

  // ---------- puntero (igual que la v1) ----------
  const pt = { x: -9999, y: -9999, sx: -9999, sy: -9999, activo: false, ultimo: -1e9 };
  let modo = P.modo === 'auto' ? (hayHover ? 'puntero' : 'ambos') : P.modo;
  const apuntar = (x, y) => { if (!pt.activo || pt.sx < -9000) { pt.sx = x; pt.sy = y; } pt.x = x; pt.y = y; pt.activo = true; pt.auto = false; pt.ultimo = performance.now(); despertar(); };
  const soltar = () => { pt.activo = false; };
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && modo === 'puntero') apuntar(e.clientX, e.clientY); }, { passive: true });
  document.documentElement.addEventListener('pointerleave', soltar);
  const alTocar = (e) => { if (modo === 'dedo' || modo === 'ambos') { const t = e.touches[0]; if (t) apuntar(t.clientX, t.clientY); } };
  addEventListener('touchstart', alTocar, { passive: true }); addEventListener('touchmove', alTocar, { passive: true });
  addEventListener('touchend', soltar, { passive: true }); addEventListener('touchcancel', soltar, { passive: true });
  addEventListener('deviceorientation', (e) => { if (modo !== 'inclinacion' || e.gamma == null) return; const gx = Math.max(-1, Math.min(1, e.gamma / 28)), gy = Math.max(-1, Math.min(1, (e.beta - 45) / 28)); apuntar(cw * (.5 + .42 * gx), ch * (.5 + .38 * gy)); }, { passive: true });
  addEventListener('scroll', () => despertar(), { passive: true });

  let raf = 0, tPrev = 0, scrollPrev = scrollY, bajaAcum = 0, visible = true, ultimoScroll = -1e9, tInicio = -1, lento = 0, inclina = [0, 0], dibujadas = 0;
  const tiempos = new Float32Array(600); let nT = 0;
  const estaQuieto = () => forzarQuieto || quieto.matches;
  function despertar() { if (!raf && visible && !perdido && !document.hidden) { tPrev = 0; raf = requestAnimationFrame(cuadro); } }

  function comunes(pr, sy) {
    const u = pr.u, an = P.luzAngulo * Math.PI / 180, lz = .25 + .7 * P.luzAltura, lxy = Math.sqrt(1 - lz * lz);
    gl.uniform2f(u.uRes, cw, ch); gl.uniform1f(u.uScroll, sy);
    gl.uniform3f(u.uLuz, Math.cos(an) * lxy, Math.sin(an) * lxy, lz);
    gl.uniform3fv(u.uBase, hex(P.colorBase)); gl.uniform3fv(u.uSombra, hex(P.colorSombra)); gl.uniform3fv(u.uBrillo, hex(P.colorBrillo));
    gl.uniform1f(u.uGrano, P.grano);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texRuido); gl.uniform1i(u.uRuido, 2);
  }
  function dibujarPiezas(pr, sy, modoP, fijo) {
    const u = pr.u; gl.useProgram(pr.p); comunes(pr, sy);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, masc[0].t); gl.uniform1i(u.uMask, 1);
    if (u.uSombraTex) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, somb.t); gl.uniform1i(u.uSombraTex, 3); gl.uniform2f(u.uTexel, 1 / somb.w, 1 / somb.h); }
    gl.uniform1i(u.uModo, modoP); gl.uniform1f(u.uTodo, fijo ? .8 : 0); gl.uniform1f(u.uPersp, P.perspectiva); gl.uniform1f(u.uProf, P.profundidad); gl.uniform2f(u.uInclina, inclina[0], inclina[1]);
    let n = 0;
    for (const z of piezas) {
      const m = mallas.get(z.malla); if (!m || !m.vao) continue;
      if (z.y + z.tam < sy - 300 || z.y - z.tam > sy + ch + 300) continue;       // fuera de pantalla
      const r = (z.rot || 0) * Math.PI / 180;
      gl.uniform2f(u.uCentro, z.x, z.y); gl.uniform1f(u.uTam, z.tam); gl.uniform1f(u.uZmax, m.zmax); gl.uniform1f(u.uAncho, m.ancho); gl.uniform1f(u.uZ0, m.z0);
      if (u.uDetalle) { const t = texDe(z) && texturas.get(texDe(z)); gl.uniform1f(u.uConDetalle, t ? 1 : 0); if (t) { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u.uDetalle, 4); } }
      // Material propio de la pieza (un hilo dorado sobre el yeso): { color, colorSombra, colorBrillo, metal }
      gl.uniform1f(u.uMetal, z.color ? (z.metal ?? 1) : 0); {
        if (z.color) { gl.uniform3fv(u.uTBase, hex(z.color)); gl.uniform3fv(u.uTSombra, hex(z.colorSombra || '#7a5524')); gl.uniform3fv(u.uTBrillo, hex(z.colorBrillo || '#fff3cf')); } }
      gl.uniform4f(u.uRot, Math.cos(r), Math.sin(r), z.espejo ? -1 : 1, 0);
      gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0); n++;
    }
    return n;
  }

  function cuadro(t) {
    raf = 0;
    const dt = tPrev ? Math.min((t - tPrev) / 1000, .05) : 1 / 60;
    if (tPrev) tiempos[nT++ % tiempos.length] = t - tPrev;
    tPrev = t;
    const sy = scrollY, dy = sy - scrollPrev; scrollPrev = sy; if (dy) { ultimoScroll = t; pedirCercanas(sy); }
    const fijo = estaQuieto();
    const radio = P.radio || Math.max(170, Math.min(cw, ch) * (esTactil ? .55 : .3));
    if (!fijo) {
      if (tInicio < 0) tInicio = t; const ti = (t - tInicio) / 1000;
      if (ti < 1.9 && pt.ultimo < tInicio) { const k = ti / 1.9; pt.x = cw * (.3 + .45 * k); pt.y = ch * (.6 - .2 * Math.sin(k * Math.PI)); if (pt.sx < -9000) { pt.sx = pt.x; pt.sy = pt.y; } pt.activo = k < .98; pt.auto = true; }
      else if ((modo === 'scroll' || modo === 'ambos') && t - ultimoScroll < 120 && !(modo === 'ambos' && t - pt.ultimo < 200)) { const x = cw * (.5 + .3 * Math.sin(sy / 310)), y = ch * (.52 + .14 * Math.cos(sy / 470)); if (!pt.activo) { pt.sx = x; pt.sy = y; } pt.x = x; pt.y = y; pt.activo = true; pt.auto = true; }
      else if (pt.auto) { pt.activo = false; pt.auto = false; }
    }
    const ax = pt.sx, ay = pt.sy - dy, k = 1 - Math.exp(-dt / .085);
    pt.sx += (pt.x - pt.sx) * k; pt.sy += (pt.y - pt.sy) * k;
    const pintando = pt.activo && !fijo;
    const asentado = pintando && !pt.auto && Math.abs(pt.x - pt.sx) + Math.abs(pt.y - pt.sy) < .5 && t - pt.ultimo > (P.duracion + 1) * 1000;
    if (pintando && !asentado) pt.vivo = t;
    // La mirada se inclina un poco hacia el puntero: se nota el volumen.
    // Solo cuenta un puntero que está dentro de la ventana: al soltar el dedo su posición se va lejos y estiraba las formas.
    const lim = (v) => Math.max(-.5, Math.min(.5, v)), dentro = !fijo && pt.sx > -cw * .5 && pt.sx < cw * 1.5 && pt.sy > -ch * .5 && pt.sy < ch * 1.5;
    const ix = dentro ? lim(pt.sx / cw - .5) * -.10 : 0, iy = dentro ? lim(pt.sy / ch - .5) * -.10 : 0;
    if (fijo) inclina[0] = inclina[1] = 0; else { inclina[0] += (ix - inclina[0]) * k * .5; inclina[1] += (iy - inclina[1]) * k * .5; }
    bajaAcum += dt / P.duracion; const pasos = Math.floor(bajaAcum * 255); bajaAcum -= pasos / 255;

    // 1) máscara
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.bindVertexArray(vaoPantalla);
    gl.bindFramebuffer(gl.FRAMEBUFFER, masc[1].f); gl.viewport(0, 0, mw, mh); gl.useProgram(pM.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, masc[0].t); gl.uniform1i(pM.u.uPrev, 0);
    gl.uniform2f(pM.u.uRes, cw, ch); gl.uniform1f(pM.u.uDy, dy); gl.uniform1f(pM.u.uBaja, pasos / 255);
    gl.uniform1f(pM.u.uRadio, radio); gl.uniform1f(pM.u.uTinta, pintando ? Math.min(1, dt * (pt.auto ? 9 : 4.5)) : 0);
    gl.uniform4f(pM.u.uSeg, ax, ay, pt.sx, pt.sy); gl.drawArrays(gl.TRIANGLES, 0, 3); masc.reverse();
    // 2) sombras: cada pieza se proyecta sobre la pared y guarda su altura
    gl.bindFramebuffer(gl.FRAMEBUFFER, somb.f); gl.viewport(0, 0, somb.w, somb.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
    if (!P.sinSombra) dibujarPiezas(pSombra, sy, 1, fijo);
    gl.disable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD);
    // 3) pared
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(pPared.p); comunes(pPared, sy); gl.bindVertexArray(vaoPantalla);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, somb.t); gl.uniform1i(pPared.u.uSombraTex, 3); gl.uniform2f(pPared.u.uTexel, 1 / somb.w, 1 / somb.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 4) piezas
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    dibujadas = P.sinPiezas ? 0 : dibujarPiezas(pPieza, sy, 0, fijo);
    gl.bindVertexArray(null);

    if (t - (pt.vivo || 0) < 500) lento = tiempos[(nT - 1) % tiempos.length] > 24 ? lento + 1 : Math.max(0, lento - 1);
    if (P.adaptar !== false && lento > 45 && escala > .6) { escala = Math.max(.6, escala * .85); lento = 0; medir(true); if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    const vivo = !fijo && ((pintando && !asentado) || t - (pt.vivo || -1e9) < (P.duracion + .6) * 1000 || t - ultimoScroll < 200 || (t - tInicio) < 2000);
    if (vivo || (fijo && t - ultimoScroll < 200)) raf = requestAnimationFrame(cuadro);
  }

  new ResizeObserver(() => medir(false)).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) despertar(); else if (raf) { cancelAnimationFrame(raf); raf = 0; } }).observe(canvas);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else despertar(); });
  quieto.addEventListener('change', despertar);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); perdido = true; cancelAnimationFrame(raf); raf = 0; });
  canvas.addEventListener('webglcontextrestored', () => { perdido = false; masc = []; somb = null; iniciarGL(); despertar(); });
  iniciarGL();

  return {
    parametros: P,
    ajustar(c) { Object.assign(P, c); if (c.modo) { modo = c.modo === 'auto' ? (hayHover ? 'puntero' : 'ambos') : c.modo; soltar(); } if (c.piezas) colocar(); despertar(); },
    quieto(v) { forzarQuieto = v; despertar(); },
    get modo() { return modo; },
    async pedirInclinacion() { const D = window.DeviceOrientationEvent; if (!D) return 'no-disponible'; if (typeof D.requestPermission === 'function') { try { return await D.requestPermission(); } catch { return 'denegado'; } } return 'granted'; },
    reiniciarMedicion() { nT = 0; },
    // Costo real de dibujar un cuadro (ms), forzando a la tarjeta a terminar. Sirve cuando el navegador limita los cuadros (batería baja).
    costoPorCuadro(n = 40) { const px = new Uint8Array(4); cuadro(performance.now()); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t0 = performance.now(); for (let i = 0; i < n; i++) { cuadro(performance.now()); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return +((performance.now() - t0) / n).toFixed(2); },
    estadisticas() {
      const n = Math.min(nT, tiempos.length); if (!n) return { cuadros: 0, activo: !!raf, piezas: dibujadas };
      const v = Array.from(tiempos.subarray(0, n)).sort((x, y) => x - y), suma = v.reduce((x, y) => x + y, 0);
      let tri = 0; for (const z of piezas) { const m = mallas.get(z.malla); if (m && m.n) tri += m.n / 3; }
      return { cuadros: n, fps: +(1000 / (suma / n)).toFixed(1), mediana: +v[n >> 1].toFixed(2), p95: +v[Math.floor(n * .95)].toFixed(2), peor: +v[n - 1].toFixed(2), sobre20ms: v.filter(x => x > 20).length, lienzo: canvas.width + '×' + canvas.height, escala: +escala.toFixed(2), fijarEscala: 0, activo: !!raf, piezas: dibujadas, triangulosTotales: tri, mallasKB: Math.round(bytesMallas / 1024) };
    },
  };
}
