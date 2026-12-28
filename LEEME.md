# Motor de relieve — prototipo 2 (volumen real)

> **Estado (23 dic 2026):** el prototipo 1 (relieve como mapa de altura) quedó en `plano.html` + `relieve.js`.
> La página principal (`index.html` + `relieve3d.js`) usa ahora **esculturas con volumen real**. Lo de abajo de
> la línea «Prototipo 1» describe la versión anterior y su formato de mapa de altura, que **ya no es el entregable**.

## Método (pedido por Webb, 23 dic): del dibujo a la escultura, paso a paso

1. **Dibujo 2D** del arabesco, que Webb aprueba. Están en `dibujo/` (elegidos: `arabesco-a.png` y `ronda2-d.png`;
   otras opciones en `dibujo/reserva/`).
2. **Relieve a partir del dibujo:** `node herramientas/dibujo_a_malla.mjs dibujo/x.png /tmp/x` rellena las formas
   cerradas, les da perfil redondeado, graba las líneas interiores como venas y saca la malla; luego `empacar.mjs`.
   **Aquí estamos.** Todavía no hay capas ni vacío debajo: todo sube desde la pared.
3. Grabar más detalle y dar capas (qué pasa por encima de qué, hojas despegadas).
4. Afinar cómo reacciona al cursor.

Cada panel son dos archivos: la malla (`.malla`, ~820 KB, ~145 mil triángulos: volumen, sombra y paralaje) y una
textura de detalle (`.webp`, ~1,2 MB, gris, tres columnas de 1080×4080: normal x, normal y, oclusión). La página cubre toda la pared con
columnas de paneles (3 en escritorio, 1 en teléfono), alternados, espejados y desfasados; cada archivo se
descarga cuando su panel está por entrar en pantalla.

```
node herramientas/dibujo_a_malla.mjs dibujo/x.png /tmp/x assets/x.webp
MODULOS=/ruta/a/node_modules node herramientas/empacar.mjs /tmp/x assets/x.malla
```

### Para montar el motor en otra página

Archivos: `relieve3d.js`, `vendor/meshopt_decoder.module.js` y las mallas de `assets/`. El módulo exporta
`crearRelieve(canvas, opciones)`; `opciones.piezas` es una lista (o una función `(ancho, alto) => lista`) de
`{ malla, textura, x, y, tam, rot, espejo }` en píxeles de página, donde `tam` es el alto del panel y `textura`
es opcional. Devuelve
`{ parametros, ajustar(), quieto(), estadisticas(), costoPorCuadro() }`, o `null` si no hay WebGL 2.

## Qué cambió y por qué

La referencia (immersive-g.com) no usa mapas de altura: revisé su archivo y son esculturas reales (80–100 mil
triángulos por panel, con 10–32 % de caras mirando hacia abajo, es decir, con vacío debajo de hojas y pétalos).
Un mapa de altura no puede tener nada por debajo, así que el motor nuevo dibuja mallas.

## Cómo funciona

- **Pieza:** una malla acostada sobre la pared, con la profundidad comprimida como bajorrelieve pero conservando los vacíos.
- **Etapas por vértice**, según una máscara que sigue al puntero: pared lisa → papel marcado (se insinúan pliegues y
  rayas finas, sin altura) → se levanta por capas (lo más alto de último) → volumen pleno. Al irse el puntero recorre
  las mismas etapas al revés y la pared queda limpia.
- **Luz:** el mismo yeso para pared y piezas (aplastada, la pieza es indistinguible de la pared). Sombra proyectada
  sobre la pared y entre partes de la pieza; oclusión horneada en los vértices.
- **Sin librería de escena:** WebGL 2 directo (8,5 KB comprimido) + decodificador de mallas meshoptimizer (7,7 KB).
- Igual que antes: scroll del navegador, texto HTML, cero cuadros en reposo, respeta «reducir movimiento»
  (muestra las piezas ya levantadas, quietas), respaldo sin WebGL.

## Formato de entrega de esculturas (para la sesión de modelos)

- **GLB con geometría real** (no mapa de altura). Sin texturas ni materiales: solo la forma.
- Una pieza por archivo, pensada para verse **de frente** (como un bajorrelieve). Puede tener hojas y pétalos
  sueltos de la base: el vacío de abajo es justo lo que se busca.
- Detalle: entre 150 mil y 1 millón de triángulos en el original; el preparador lo baja a ~120 mil y guarda el
  detalle fino en las normales.
- Partes delgadas con algo de grosor (no láminas de una sola cara) y sin piso ni pedestal.
- **Orientación:** la pieza parada, con el frente mirando hacia −Y de Blender (lo que se ve desde la vista frontal)
  y +Z hacia arriba. La cara que va contra la pared es la de +Y: no hay que marcarla, el preparador apoya el punto
  más profundo en la pared (`--frente=y`). Si viene acostada (frente hacia +Z), no hace falta opción.
- **Tope por pieza ya preparada:** 120 mil triángulos (~600 KB). El sitio de prelanzamiento lleva entre cuatro y
  seis piezas; cada malla se descarga sola cuando su pieza está a menos de pantalla y media, así que la primera
  carga solo trae la primera.

Preparar y empacar:

```
blender -b --python herramientas/preparar_blender.py -- pieza.glb /tmp/pieza 120000 0.13 [--frente=y] [--cortar=0.2] [--voltear]
MODULOS=/ruta/a/node_modules node herramientas/empacar.mjs /tmp/pieza assets/pieza.malla
```

(`empacar.mjs` necesita el paquete `meshoptimizer` de npm.) En la página, cada pieza se coloca con
`{ malla, x, y, tam, rot, espejo }` en píxeles de página.

## Medido (23 dic 2026, Chrome, GPU Apple M1 Pro)

- Pieza de prueba: orquídea *Lycaste virginalis* escaneada por el Smithsonian (CC0), 114 506 triángulos → **584 KB** (513 KB con gzip).
- Primera carga total: ~605 KB (malla + página + motor + decodificador).
- Costo de dibujar un cuadro con dos piezas levantadas (229 mil triángulos, dos pasadas): **3,1 ms** a 2880×1800;
  3,0–3,2 ms en teléfono emulado con CPU 4× más lenta (hay 16,7 ms disponibles).
- Teléfono emulado 390×844: 60 cuadros/s, 0 de 336 cuadros por encima de 20 ms.
- La Mac estaba con batería baja y Chrome limitaba el escritorio a 30 cuadros/s (también a la página vieja), por
  eso el dato de escritorio es el costo por cuadro y no los cuadros por segundo.

## Sin probar

- Teléfono real (la emulación no frena la GPU), Safari, Firefox e iOS.
- Varias piezas distintas a la vez (hoy es una sola malla repetida).
- El borde de la revelación se ve dentado cuando corta una hoja grande a la mitad.

---

# Prototipo 1

# Motor de relieve — prototipo (desechable)

Demuestra el efecto de immersive-g.com (un bajorrelieve que emerge alrededor del cursor) con otra ingeniería:
scroll nativo, texto en HTML real y sin geometría 3D. Hecho el 23 de diciembre de 2026.

## Cómo verlo

```bash
node herramientas/servidor.mjs 4317
```

Abrir `http://localhost:4317/`. Variantes: `?modo=scroll|dedo|ambos|inclinacion|puntero`, `?quieto` (simula «reducir movimiento»),
`?sinwebgl` (imagen fija de respaldo), `?dpr=1.5` (tope de densidad). El «Panel de prueba» cambia luz, fuerza, material y modo en vivo.

## Cómo funciona

- **Sin librería.** WebGL 1 puro: un triángulo que cubre la pantalla y dos programas. `relieve.js` pesa 7 KB comprimido.
  Three.js (más de 150 KB) u OGL (unos 13 KB) no aportan nada aquí: no hay escena, cámara ni mallas.
- **El relieve es una textura**, no geometría: R y G guardan la normal, B la altura. Se ilumina en el fragment shader con luz
  rasante, sombra proyectada (2 muestras hacia la luz) y oclusión (la altura desenfocada sale gratis del mipmap).
- **La revelación** es una máscara de 1/6 de la pantalla (240×150 en escritorio) que va y viene entre dos texturas: el pincel sigue al
  puntero con inercia, la máscara se desvanece en `duracion` segundos y se desplaza con el scroll, así lo revelado queda pegado a la pared.
  El borde se rompe con ruido generado en el navegador (0 bytes de descarga).
- **Scroll nativo.** El lienzo es `position: fixed` y mide `100lvh` (no se redimensiona cuando el teléfono esconde su barra).
  El texto es DOM por encima.
- **Descansa.** Si nada cambia (cursor quieto, máscara apagada, pestaña oculta) no dibuja ningún cuadro.
- **Respaldos.** `prefers-reduced-motion`: relieve fijo al 70 %, sin animación, se redibuja solo al hacer scroll.
  Sin WebGL (o solo por software): `assets/relieve_respaldo.jpg` como fondo CSS. Si el aparato no da, baja resolución (hasta 0,6×) antes que cuadros.
  Pérdida de contexto WebGL: se reconstruye.

## Parámetros (los define dirección de arte)

`crearRelieve(canvas, { ... })` en `relieve.js`, y `ajustar({...})` en vivo:
`colorBase`, `colorSombra`, `colorBrillo`, `luzAngulo`, `luzAltura`, `profundidad`, `fuerza`, `grano`, `radio`, `duracion`, `dprMax`, `mosaicoMin`, `modo`, `textura`.

## FORMATO DE LOS RELIEVES (para la sesión de modelos 3D)

Entregar en `web/modelos/salida/` **mapas de altura**, uno por mosaico:

| | |
|---|---|
| Archivo | PNG, escala de grises, **16 bits**, un solo canal, sin alfa |
| Tamaño | **2048 × 2048 px** (cuadrado). Si sale a 4096, también sirve: el horneado lo reduce |
| Valores | Negro (0) = plano de la pared. Blanco (65535) = el punto más alto. **Lineal**, sin gamma ni curvas |
| Fondo | Exactamente 0 donde no hay relieve (cualquier ruido en el fondo se ve como grumos en la pared) |
| Contenido | Solo altura: nada de luz, sombra ni color horneados |
| Bordes | Formas con borde redondeado. Las paredes verticales (salto brusco de 0 a alto) se ven como recortes de cartón |
| Detalle | El detalle más fino útil es de unos 3 px; más fino se pierde |
| Repetición | El motor repite el mosaico **en espejo** hacia abajo y a los lados, así que no hace falta que sea repetible, pero lo que toque un borde se verá duplicado en espejo. Mejor dejar 40 px libres en los bordes laterales |
| Composición | En escritorio se ve el mosaico completo a lo ancho. En teléfono se ve la franja central (un 43 % del ancho): lo importante va al centro |
| Densidad | El provisional quedó ralo: hay zonas donde el cursor no revela nada. Apuntar a que cualquier círculo de 500 px tenga algo |

Por qué 16 bits: con 8 bits la altura tiene 256 escalones y la luz rasante los delata como terrazas. El navegador no puede leer PNG de
16 bits, por eso hay un paso de horneado que calcula las normales con toda la precisión y entrega una textura de 8 bits ya lista:

```bash
node herramientas/hornear.mjs ../modelos/salida/mi_relieve.png mi_relieve   # → assets/mi_relieve.webp y assets/mi_relieve_respaldo.jpg
# opciones: --prof=60 (altura máxima en px a 2048; más = relieve más pronunciado) --q=90 --lado=2048
```

Medido con el provisional (2048 px): WebP calidad 90 = **138 KB**, error medio de la normal 1,06°. Calidad 80 = 92 KB (1,19°).
Sin pérdida = 648 KB (no vale la pena). A 1024 px = 63 KB pero el error sube a 1,59° y se pierde filo.
Necesita `ffmpeg` y `cwebp` instalados.

## Medidas reales (23 dic 2026)

Chrome real sin ventana, GPU Apple M1 Pro (Metal), con `herramientas/medir.mjs`. Datos crudos en `capturas/medicion-2026-12-23.json`.

| Prueba | Lienzo | Cuadros/s | Mediana | p99 | Peor cuadro | Cuadros > 20 ms |
|---|---|---|---|---|---|---|
| Escritorio 1440×900 @2x, cursor | 2880×1800 | 60,0 | 16,7 ms | 16,8 ms | 16,8 ms | 0 de 556 |
| Escritorio, scroll + cursor | 2880×1800 | 60,0 | 16,7 ms | 16,8 ms | 16,8 ms | 0 de 362 |
| Teléfono 390×844 @3x, CPU 4× lenta, modo scroll | 780×1688 | 60,0 | 16,7 ms | 16,8 ms | 16,8 ms | 0 de 442 |
| Teléfono, modo dedo | 780×1688 | 60,0 | 16,7 ms | 16,8 ms | 16,8 ms | 0 de 442 |
| Teléfono, modo scroll + dedo | 780×1688 | 60,0 | 16,7 ms | 16,8 ms | 16,8 ms | 0 de 442 |

**Peso de la primera carga: 148,7 KB** (presupuesto: 1 500 KB): textura 138 KB, `relieve.js` 6,9 KB, HTML 3,6 KB. Sin fuentes web.
En reposo: 0 cuadros dibujados (comprobado). Al cargar con CPU 4× lenta hay dos tareas largas de unos 60 y 100 ms (generar el ruido y compilar shaders); ninguna durante el uso.

### Lo que estas medidas NO prueban

- La emulación frena la CPU, **no la GPU**. La GPU de un teléfono de gama media es mucho más débil que la de esta Mac. El trabajo por píxel
  es bajo (unas 11 lecturas de textura, 1,3 megapíxeles con el tope de DPR 2), pero hay que medirlo en un teléfono de verdad.
- No se probó en Safari ni en Firefox, ni en iOS.
- El modo inclinación no se pudo probar: necesita un teléfono real, y en iPhone además HTTPS y un permiso.
- En teléfonos el scroll lo mueve el sistema y el lienzo se entera un cuadro después: el relieve puede ir un cuadro atrasado respecto al texto.
  No se nota mientras el relieve no tenga que calzar con un elemento HTML; si un día tiene que calzar, hay que resolverlo.

## Archivos

- `index.html` — página de prueba. `relieve.js` — el motor.
- `herramientas/provisional.mjs` — genera el arabesco provisional → `fuente/provisional_altura16.png`.
- `herramientas/hornear.mjs` — mapa de altura → textura del motor. `herramientas/servidor.mjs` — servidor local. `herramientas/medir.mjs` — mediciones.
- `capturas/` — capturas y datos de la medición.

## Piezas con relieve hundido (tallado hacia adentro)

Si el modelo trae su propia losa en el plano de la pared, `preparar_blender.py` detecta el nivel de esa losa (la altura que más se repite) y lo guarda como `pared`; `empacar.mjs` lo pasa a la cabecera de la `.malla` como `zpared` y el motor mide la altura desde ahí: lo que queda por debajo se hunde y lo que queda por encima sobresale. Se puede forzar con `--pared=<altura>`. El preparador también subdivide las aristas largas (`--rejilla=0.02`) para que una losa plana se revele pareja bajo el cursor; eso sube el número de triángulos por encima del tope pedido.

## Piezas con material propio (hilo dorado)

Una pieza de la lista puede llevar `color` (y, si se quiere, `colorSombra`, `colorBrillo`, `metal` de 0 a 1): `{ malla, x, y, tam, color: '#c9a15a' }`. El color solo aparece conforme la pieza se revela; aplastada es yeso como todo lo demás. Para que una parte suelta calce sobre otra pieza, se prepara con el encuadre de la pieza base: `preparar_blender.py -- hilo.glb salida 20000 0.07 --frente=y --marco=<base>.json`, y se monta con los mismos `x`, `y` y `tam`.

## Valores predeterminados y profundidad

Los valores de fábrica son los que Webb aprobó en el panel: luz a 100°, altura 0.44, grano 2, duración 4.8 s, perspectiva 0, sombra `#cdc7c1`. `profundidad` (1 por defecto, de 0.3 a 2.5 en el panel) multiplica la altura del relieve y lo marcado de sus surcos; la altura de la luz se sigue ajustando con `luzAltura`.

## Carga sin bloquear y textura chica para teléfono

Las mallas se descomprimen en un trabajador aparte (el descompresor lo crea él mismo desde un `blob:`; si la política de seguridad del sitio lo impide, cae al hilo principal sin fallar) y las texturas se descomprimen con `createImageBitmap`. Medido en teléfono simulado con procesador 4× más lento: de 1240 ms de bloqueo (tareas de 542 y 525 ms) a unos 220 ms (la mayor, 80 ms).

Una pieza puede llevar `texturaChica` además de `textura`; se usa cuando el lienzo mide menos de 700 px de ancho. Para el arabesco: `assets/arabesco_a_chica.webp` y `arabesco_d_chica.webp` (2160×2720, unos 670 KB cada una en vez de 1,2 MB). Se generan con `cwebp -q 92 -m 6 -resize 2160 2720 arabesco_a.webp -o arabesco_a_chica.webp`.

## Capas en el arabesco (paso 3)

`dibujo_a_malla.mjs` separa ahora el dibujo en piezas cerradas por líneas (unas 300 por panel) y le da a cada una su nivel: lo ancho arriba, lo delgado abajo, con una inclinación leve para montarse sobre la vecina. Se apaga con `--capas=0` y se exagera con `--capas=1.5`. Resultado medido con capturas (`capturas/v2/capas-antes-despues.jpg`, profundidad 2): el cambio casi no se nota con la luz suave aprobada; lo que el ojo lee es el borde exterior y la sombra sobre la pared, no los escalones internos.
