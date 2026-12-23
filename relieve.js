// Motor de relieve — prototipo. Sin dependencias: WebGL 1 puro (un triángulo, dos programas).
// El relieve vive en una textura (R,G = normal · B = altura) y se ilumina en el fragment shader.
// La revelación es una máscara de baja resolución que sigue al puntero y se desvanece.

const VERT = `
attribute vec2 p; varying vec2 vUv;
void main(){ vUv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }`;

// Pasada 1: máscara (resolución baja, ida y vuelta entre dos texturas).
const FRAG_MASCARA = `
precision highp float;
uniform sampler2D uPrev; uniform vec2 uRes; uniform float uDy, uBaja, uRadio, uTinta;
uniform vec4 uSeg; varying vec2 vUv;
void main(){
  vec2 px = vec2(vUv.x, 1.-vUv.y)*uRes;
  float sy = px.y + uDy;                               // la pared se movió uDy con el scroll
  float prev = (sy >= 0. && sy <= uRes.y) ? texture2D(uPrev, vec2(vUv.x, 1.-sy/uRes.y)).r : 0.;
  prev = max(prev - uBaja, 0.);
  vec2 pa = px-uSeg.xy, ba = uSeg.zw-uSeg.xy;
  float t = clamp(dot(pa,ba)/max(dot(ba,ba),1e-4), 0., 1.);
  float d = length(pa-ba*t);
  float b = 1.-smoothstep(0., uRadio, d);
  gl_FragColor = vec4(min(1., prev + b*b*uTinta));
}`;

// Pasada 2: la pared iluminada.
const FRAG_PARED = `
precision highp float;
uniform sampler2D uRel, uMask, uRuido;
uniform vec2 uRes, uOff; uniform float uTile, uFuerza, uGrano, uTodo, uRuidoEsc;
uniform vec3 uLuz, uBase, uSombra, uBrillo;
varying vec2 vUv;
vec3 muestra(vec2 uv, float sesgo){                    // mosaico en espejo, sin costuras
  vec2 c = mod(uv, 2.); vec2 e = step(1., c);
  vec3 r = texture2D(uRel, mix(c, 2.-c, e), sesgo).rgb;
  return vec3((r.rg*2.-1.)*(1.-2.*e), r.b);
}
void main(){
  vec2 px = vec2(vUv.x, 1.-vUv.y)*uRes;
  vec2 uv = px/uTile + uOff;
  vec3 r = muestra(uv, 0.);
  float h = r.z;
  float hb = muestra(uv, 4.).z;                        // altura desenfocada (mipmap) para la oclusión
  vec2 ru = uv*uRuidoEsc;
  vec4 n1 = texture2D(uRuido, ru);
  vec4 n2 = texture2D(uRuido, ru*4.3+.37);
  vec4 n0 = texture2D(uRuido, ru*.31+.11);              // manchas grandes: evitan que se note la repetición
  float m = texture2D(uMask, vUv).r;
  float e = smoothstep(-.05, 1.15, m*2.3 - (n1.r*.36 + n0.r*.2 + n2.g*.06));   // borde roto por ruido
  e = max(e, uTodo);
  float nz = sqrt(max(1.-dot(r.xy,r.xy), .03));
  vec2 pend = r.xy/nz * e * uFuerza;
  vec2 grano = (n2.ba-.5)*uGrano*.16 + (texture2D(uRuido, ru*17.).ba-.5)*uGrano*.10;
  vec3 N = normalize(vec3(pend+grano, 1.));
  float luz = dot(N, uLuz)/uLuz.z;                     // 1 en pared plana
  vec2 dl = normalize(uLuz.xy);
  float s1 = muestra(uv + dl*.0045, 0.).z, s2 = muestra(uv + dl*.012, 1.5).z;
  float sombra = clamp(max(s1-h, (s2-h)*.8)*e*uFuerza*5., 0., 1.);
  float ao = clamp((hb-h)*e*uFuerza*2.4, 0., 1.);
  luz *= (1.-.5*sombra)*(1.-.45*ao);
  vec3 base = uBase*(1. + (n0.g-.5)*.06 + (n1.g-.5)*.02 + (n2.r-.5)*.015);
  vec3 col = mix(uSombra, base, smoothstep(0., 1., luz)) + uBrillo*max(luz-1., 0.)*.35;
  col += (n2.b-.5)/255.;                               // tramado contra el bandeo
  gl_FragColor = vec4(col, 1.);
}`;

const POR_DEFECTO = {
  textura: 'assets/relieve.webp',
  mosaicoMin: 900,          // ancho mínimo del mosaico en px CSS (en teléfono se ve una parte)
  colorBase: '#e9e4db',     // parámetros de material: los define dirección de arte
  colorSombra: '#6f675e',
  colorBrillo: '#ffffff',
  luzAngulo: 222,           // grados; de dónde viene la luz (225 = arriba a la izquierda)
  luzAltura: 0.5,           // 0 = rasante, 1 = cenital
  fuerza: 1,                // cuánto sobresale
  grano: 1,                 // textura fina del material
  radio: 0,                 // px CSS; 0 = automático según pantalla
  duracion: 3.2,            // segundos que tarda en volver a hundirse
  dprMax: 2,
  modo: 'auto',             // 'puntero' | 'scroll' | 'dedo' | 'ambos' | 'inclinacion' | 'auto'
};

const hex = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

export function crearRelieve(canvas, opciones = {}) {
  const P = { ...POR_DEFECTO, ...opciones };
  const quieto = matchMedia('(prefers-reduced-motion: reduce)');
  const hayHover = matchMedia('(hover: hover) and (pointer: fine)').matches;
  let forzarQuieto = !!opciones.quieto;

  const attrs = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: !opciones.permitirSoftware };
  const gl = !opciones.sinWebgl && (canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs));
  if (!gl) { document.documentElement.classList.add('sin-webgl'); return null; }
  document.documentElement.classList.add('con-webgl');

  // ---------- recursos GL ----------
  let progM, progP, texRel, texRuido, fbo = [], locM, locP, listo = false, perdido = false;
  const sh = (tipo, src) => { const s = gl.createShader(tipo); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = (fs) => { const p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
  const locs = (p, nombres) => Object.fromEntries(nombres.map(n => [n, gl.getUniformLocation(p, n)]));

  function ruido() {  // 256², gratis en bytes: R,G = manchas suaves · B,A = grano fino
    const n = 256, d = new Uint8Array(n * n * 4), a = new Float32Array(n * n * 2);
    let s = 1234567; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let c = 0; c < 2; c++) {            // ruido de valor en 3 octavas, envolvente
      for (const [celda, peso] of [[32, .55], [16, .3], [8, .15]]) {
        const g = n / celda, v = new Float32Array(g * g).map(rnd);
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
          const fx = x / celda, fy = y / celda, x0 = fx | 0, y0 = fy | 0; let tx = fx - x0, ty = fy - y0; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
          const A = v[y0 % g * g + x0 % g], B = v[y0 % g * g + (x0 + 1) % g], C = v[(y0 + 1) % g * g + x0 % g], D = v[(y0 + 1) % g * g + (x0 + 1) % g];
          a[(y * n + x) * 2 + c] += peso * (A + (B - A) * tx + (C - A) * ty + (A - B - C + D) * tx * ty);
        }
      }
    }
    for (let i = 0; i < n * n; i++) { d[i * 4] = a[i * 2] * 255; d[i * 4 + 1] = a[i * 2 + 1] * 255; d[i * 4 + 2] = rnd() * 255; d[i * 4 + 3] = rnd() * 255; }
    return d;
  }
  function textura(filtro, envolver) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filtro); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, envolver); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, envolver);
    return t;
  }
  let imagen = null, mw = 0, mh = 0;
  function crearMascaras() {
    for (const f of fbo) { gl.deleteTexture(f.t); gl.deleteFramebuffer(f.f); }
    fbo = [0, 1].map(() => {
      const t = textura(gl.LINEAR, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, mw, mh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      return { t, f };
    });
  }
  function iniciarGL() {
    progM = prog(FRAG_MASCARA); progP = prog(FRAG_PARED);
    locM = locs(progM, ['uPrev', 'uRes', 'uDy', 'uBaja', 'uRadio', 'uTinta', 'uSeg']);
    locP = locs(progP, ['uRel', 'uMask', 'uRuido', 'uRes', 'uOff', 'uTile', 'uFuerza', 'uGrano', 'uTodo', 'uRuidoEsc', 'uLuz', 'uBase', 'uSombra', 'uBrillo']);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    texRuido = textura(gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, ruido()); gl.generateMipmap(gl.TEXTURE_2D);
    texRel = textura(gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 0]));
    if (imagen) subirRelieve();
    mw = 0; medir(true);
  }
  function subirRelieve() {
    gl.bindTexture(gl.TEXTURE_2D, texRel);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, imagen);
    gl.generateMipmap(gl.TEXTURE_2D);
    listo = true; despertar();
  }

  // ---------- tamaño ----------
  let cw = 1, ch = 1, escala = 1, esTactil = !hayHover;
  function medir(forzar) {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, P.dprMax) * escala;
    const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
    if (!forzar && bw === canvas.width && bh === canvas.height) return;
    cw = w; ch = h; canvas.width = bw; canvas.height = bh;
    const nmw = Math.max(16, Math.round(w / 6)), nmh = Math.max(16, Math.round(h / 6));
    if (forzar || nmw !== mw || nmh !== mh) { mw = nmw; mh = nmh; crearMascaras(); }
    despertar();
  }

  // ---------- puntero ----------
  const pt = { x: -9999, y: -9999, sx: -9999, sy: -9999, activo: false, ultimo: -1e9 };
  let modo = P.modo === 'auto' ? (hayHover ? 'puntero' : 'ambos') : P.modo;
  const apuntar = (x, y) => { if (!pt.activo || pt.sx < -9000) { pt.sx = x; pt.sy = y; } pt.x = x; pt.y = y; pt.activo = true; pt.ultimo = performance.now(); despertar(); };
  const soltar = () => { pt.activo = false; };
  const alMover = (e) => { if (e.pointerType === 'mouse' && modo === 'puntero') apuntar(e.clientX, e.clientY); };
  const alTocar = (e) => { if (modo === 'dedo' || modo === 'ambos') { const t = e.touches[0]; if (t) apuntar(t.clientX, t.clientY); } };
  const alInclinar = (e) => {
    if (modo !== 'inclinacion' || e.gamma == null) return;
    const gx = Math.max(-1, Math.min(1, e.gamma / 28)), gy = Math.max(-1, Math.min(1, (e.beta - 45) / 28));
    apuntar(cw * (.5 + .42 * gx), ch * (.5 + .38 * gy));
  };
  addEventListener('pointermove', alMover, { passive: true });
  document.documentElement.addEventListener('pointerleave', soltar);
  addEventListener('touchstart', alTocar, { passive: true });
  addEventListener('touchmove', alTocar, { passive: true });
  addEventListener('touchend', soltar, { passive: true });
  addEventListener('touchcancel', soltar, { passive: true });
  addEventListener('deviceorientation', alInclinar, { passive: true });
  addEventListener('scroll', () => despertar(), { passive: true });

  // ---------- bucle ----------
  let raf = 0, tPrev = 0, scrollPrev = scrollY, bajaAcum = 0, visible = true, ultimoScroll = -1e9, tInicio = -1, lento = 0;
  const tiempos = new Float32Array(600); let nT = 0;
  const estaQuieto = () => forzarQuieto || quieto.matches;
  function despertar() { if (!raf && visible && !perdido && !document.hidden) { tPrev = 0; raf = requestAnimationFrame(cuadro); } }

  function cuadro(t) {
    raf = 0;
    if (!listo) return;
    const dt = tPrev ? Math.min((t - tPrev) / 1000, .05) : 1 / 60;
    if (tPrev) { tiempos[nT++ % tiempos.length] = t - tPrev; }
    tPrev = t;
    const sy = scrollY, dy = sy - scrollPrev; scrollPrev = sy;
    if (dy) ultimoScroll = t;
    const fijo = estaQuieto();
    const radio = P.radio || Math.max(150, Math.min(cw, ch) * (esTactil ? .52 : .27));

    // Fuentes automáticas del puntero: entrada inicial y avance del scroll.
    if (!fijo) {
      if (tInicio < 0) tInicio = t;
      const ti = (t - tInicio) / 1000;
      if (ti < 1.7 && pt.ultimo < tInicio) {                       // trazo de bienvenida
        const k = ti / 1.7; pt.x = cw * (.2 + .6 * k); pt.y = ch * (.62 - .22 * Math.sin(k * Math.PI));
        if (pt.sx < -9000) { pt.sx = pt.x; pt.sy = pt.y; }
        pt.activo = k < .98;
      } else if ((modo === 'scroll' || modo === 'ambos') && t - ultimoScroll < 120 && !(modo === 'ambos' && t - pt.ultimo < 200)) {
        const x = cw * (.5 + .33 * Math.sin(sy / 310)), y = ch * (.52 + .14 * Math.cos(sy / 470));
        if (!pt.activo) { pt.sx = x; pt.sy = y; }
        pt.x = x; pt.y = y; pt.activo = true; pt.auto = true;
      } else if (pt.auto) { pt.activo = false; pt.auto = false; }
    }
    // Inercia: el pincel persigue al puntero.
    const ax = pt.sx, ay = pt.sy - dy;
    const k = 1 - Math.exp(-dt / .085);
    pt.sx += (pt.x - pt.sx) * k; pt.sy += (pt.y - pt.sy) * k;
    const pintando = pt.activo && !fijo;
    const asentado = pintando && !pt.auto && Math.abs(pt.x - pt.sx) + Math.abs(pt.y - pt.sy) < .5 && t - pt.ultimo > (P.duracion + 1) * 1000;   // cursor quieto: la imagen ya no cambia
    if (pintando && !asentado) pt.vivo = t;

    bajaAcum += dt / P.duracion; const pasos = Math.floor(bajaAcum * 255); bajaAcum -= pasos / 255;

    gl.disable(gl.BLEND);
    // 1) máscara
    const [a, b] = fbo;
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, mw, mh); gl.useProgram(progM);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a.t); gl.uniform1i(locM.uPrev, 0);
    gl.uniform2f(locM.uRes, cw, ch); gl.uniform1f(locM.uDy, dy); gl.uniform1f(locM.uBaja, pasos / 255);
    gl.uniform1f(locM.uRadio, radio); gl.uniform1f(locM.uTinta, pintando ? Math.min(1, dt * (pt.auto ? 14 : 6)) : 0);
    gl.uniform4f(locM.uSeg, ax, ay, pt.sx, pt.sy);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    fbo.reverse();
    // 2) pared
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.useProgram(progP);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texRel); gl.uniform1i(locP.uRel, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, b.t); gl.uniform1i(locP.uMask, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texRuido); gl.uniform1i(locP.uRuido, 2);
    const tile = Math.max(cw, P.mosaicoMin);
    gl.uniform2f(locP.uRes, cw, ch); gl.uniform1f(locP.uTile, tile);
    gl.uniform2f(locP.uOff, (tile - cw) / 2 / tile, (sy / tile) % 2);   // el envolvimiento se hace aquí con doble precisión
    gl.uniform1f(locP.uFuerza, P.fuerza); gl.uniform1f(locP.uGrano, P.grano); gl.uniform1f(locP.uTodo, fijo ? .7 : 0);
    gl.uniform1f(locP.uRuidoEsc, tile / 230);
    const an = P.luzAngulo * Math.PI / 180, lz = .25 + .7 * P.luzAltura, lxy = Math.sqrt(1 - lz * lz);
    gl.uniform3f(locP.uLuz, Math.cos(an) * lxy, Math.sin(an) * lxy, lz);
    gl.uniform3fv(locP.uBase, hex(P.colorBase)); gl.uniform3fv(locP.uSombra, hex(P.colorSombra)); gl.uniform3fv(locP.uBrillo, hex(P.colorBrillo));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Calidad adaptable: si el aparato no da, baja resolución antes que cuadros.
    if (t - (pt.vivo || 0) < 500 && tPrev) { lento = (t - tPrev > 0 && tiempos[(nT - 1) % tiempos.length] > 24) ? lento + 1 : Math.max(0, lento - 1); }
    if (lento > 45 && escala > .6) { escala = Math.max(.6, escala * .85); lento = 0; medir(true); }

    // Sigue solo mientras haya algo que cambie; si no, cero trabajo.
    const vivo = !fijo && ((pintando && !asentado) || t - (pt.vivo || -1e9) < (P.duracion + .4) * 1000 || t - ultimoScroll < 200 || (t - tInicio) < 1800);
    if (vivo || (fijo && t - ultimoScroll < 200)) raf = requestAnimationFrame(cuadro);
  }

  // ---------- ciclo de vida ----------
  const ro = new ResizeObserver(() => medir(false)); ro.observe(canvas);
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) despertar(); else if (raf) { cancelAnimationFrame(raf); raf = 0; } }); io.observe(canvas);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else despertar(); });
  quieto.addEventListener('change', despertar);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); perdido = true; cancelAnimationFrame(raf); raf = 0; });
  canvas.addEventListener('webglcontextrestored', () => { perdido = false; fbo = []; iniciarGL(); despertar(); });

  iniciarGL();
  const img = new Image(); img.decoding = 'async';
  img.onload = () => { imagen = img; subirRelieve(); };
  img.onerror = () => { document.documentElement.classList.replace('con-webgl', 'sin-webgl'); };
  img.src = P.textura;

  return {
    parametros: P,
    ajustar(cambios) { Object.assign(P, cambios); if (cambios.modo) { modo = cambios.modo === 'auto' ? (hayHover ? 'puntero' : 'ambos') : cambios.modo; soltar(); } despertar(); },
    quieto(v) { forzarQuieto = v; despertar(); },
    get modo() { return modo; },
    async pedirInclinacion() {
      const D = window.DeviceOrientationEvent;
      if (!D) return 'no-disponible';
      if (typeof D.requestPermission === 'function') { try { return await D.requestPermission(); } catch { return 'denegado'; } }
      return 'granted';
    },
    reiniciarMedicion() { nT = 0; },
    estadisticas() {
      const n = Math.min(nT, tiempos.length); if (!n) return { cuadros: 0 };
      const v = Array.from(tiempos.subarray(0, n)).sort((x, y) => x - y), suma = v.reduce((x, y) => x + y, 0);
      return { cuadros: n, fps: +(1000 / (suma / n)).toFixed(1), mediana: +v[n >> 1].toFixed(2), p95: +v[Math.floor(n * .95)].toFixed(2), peor: +v[n - 1].toFixed(2), sobre20ms: v.filter(x => x > 20).length, lienzo: canvas.width + '×' + canvas.height, mascara: mw + '×' + mh, escala: +escala.toFixed(2), activo: !!raf };
    },
  };
}
