# Prepara una escultura (GLB) para el motor: la acuesta, la comprime en profundidad como un bajorrelieve
# (conservando los vacíos de abajo), reduce triángulos, conserva el detalle fino en las normales,
# hornea la oclusión en los vértices y exporta binarios crudos que luego comprime empacar.mjs.
#
# Uso: blender -b --python herramientas/preparar_blender.py -- <entrada.glb> <salida_sin_extension> [triangulos=120000] [profundidad=0.16]
import bpy, bmesh, sys, json, struct, math
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index('--') + 1:]
opc = [a for a in args if a.startswith('--')]; args = [a for a in args if not a.startswith('--')]
entrada, salida = args[0], args[1]
TRIS = int(args[2]) if len(args) > 2 else 120000
PROF = float(args[3]) if len(args) > 3 else 0.16   # altura máxima relativa al lado mayor

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=entrada)
mallas = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in mallas: o.select_set(True)
bpy.context.view_layer.objects.active = mallas[0]
if len(mallas) > 1: bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = ob.data
for m in list(me.materials): me.materials.pop()

# Acostar: el eje más delgado pasa a ser Z (profundidad).
def caja():
    xs = [v.co for v in me.vertices]
    mn = Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs)))
    mx = Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs)))
    return mn, mx
mn, mx = caja(); ext = mx - mn
val = lambda n, d: next((a.split('=')[1] for a in opc if a.startswith('--' + n + '=')), d)
# --cortar=0.2 quita la parte de abajo (una maceta, una base) antes de acostar la pieza.
corte = float(val('cortar', 0))
if corte > 0:
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < mn.z + corte * ext.z], context='VERTS')
    bm.to_mesh(me); bm.free(); me.update(); mn, mx = caja(); ext = mx - mn
# --frente=y: la pieza se mira de frente (queda parada); sin eso, el eje más delgado es la profundidad.
if val('frente', '') == 'y': me.transform(Matrix.Rotation(math.radians(-90), 4, 'X'))
elif val('frente', '') == 'x': me.transform(Matrix.Rotation(math.radians(-90), 4, 'X') @ Matrix.Rotation(math.radians(-90), 4, 'Z'))
else:
    eje = min(range(3), key=lambda i: ext[i])
    if eje == 0: me.transform(Matrix.Rotation(math.radians(-90), 4, 'Y'))
    elif eje == 1: me.transform(Matrix.Rotation(math.radians(90), 4, 'X'))
if '--voltear' in opc: me.transform(Matrix.Rotation(math.radians(180), 4, 'Y'))
mn, mx = caja(); ext = mx - mn
lado = max(ext.x, ext.y)
centro = (mn + mx) / 2
# --marco=<otra.json>: usa el encuadre de otra pieza ya preparada (una parte suelta que va encima, como un hilo dorado).
MARCO = val('marco', '')
if MARCO:
    mj = json.load(open(MARCO)); centro = Vector((mj['marco'][0], mj['marco'][1], 0)); mn.z = mj['marco'][2]; lado = mj['marco'][3]; ext.z = mj['marco'][4]
marco = [centro.x, centro.y, mn.z, lado, ext.z]
# Centrar en XY, apoyar en Z=0, escalar a lado 1, y comprimir la profundidad.
me.transform(Matrix.Translation((-centro.x, -centro.y, -mn.z)))
me.transform(Matrix.Diagonal((1 / lado, 1 / lado, PROF / max(ext.z, 1e-9), 1)))
me.update()
caras0 = len(me.polygons)

# Copia de alta resolución para transferir normales y hornear.
alta = ob.copy(); alta.data = me.copy(); bpy.context.collection.objects.link(alta)
for p in alta.data.polygons: p.use_smooth = True

# Reducir triángulos.
bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=1e-5); bpy.ops.mesh.quads_convert_to_tris(); bpy.ops.object.mode_set(mode='OBJECT')
tri0 = len(me.polygons)
if tri0 > TRIS:
    d = ob.modifiers.new('dec', 'DECIMATE'); d.ratio = TRIS / tri0
    bpy.ops.object.modifier_apply(modifier='dec')
# Sin triángulos largos: el motor decide la etapa de cada vértice, así que una losa plana necesita rejilla pareja.
LARGO = float(val('rejilla', 0.02))
for _ in range(6):
    bm = bmesh.new(); bm.from_mesh(me); largas = [e for e in bm.edges if e.calc_length() > LARGO]
    if not largas: bm.free(); break
    bmesh.ops.subdivide_edges(bm, edges=largas, cuts=1); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(me); bm.free(); me.update()
for p in me.polygons: p.use_smooth = True

# Nivel de la pared: si la pieza trae su propia losa (relieve hundido), es la altura que más se repite.
import numpy as np
# Se mide por área de caras planas, no por número de vértices: la losa puede venir en pocas caras grandes.
planas = [(p.center.z, p.area) for p in alta.data.polygons if p.normal.z > 0.999]
cuenta, bordes = np.histogram([z for z, a in planas], bins=240, range=(0, PROF), weights=[a for z, a in planas]) if planas else (np.zeros(240), np.linspace(0, PROF, 241))
k = int(cuenta.argmax()); PARED = float((bordes[k] + bordes[k + 1]) / 2) if cuenta[k] > 0.2 * ext.x * ext.y / (lado * lado) and k > 2 else 0.0
if MARCO: PARED = mj.get('pared', 0.0)
if val('pared', '') != '': PARED = float(val('pared', 0))

# Normales del modelo de alta sobre la malla reducida (el detalle fino queda en la luz).
dt = ob.modifiers.new('nor', 'DATA_TRANSFER'); dt.object = alta
dt.use_loop_data = True; dt.data_types_loops = {'CUSTOM_NORMAL'}; dt.loop_mapping = 'POLYINTERP_NEAREST'
try: me.use_auto_smooth = True
except Exception: pass
bpy.ops.object.modifier_apply(modifier='nor')

# Oclusión horneada por vértice, con la pared debajo.
bpy.ops.mesh.primitive_plane_add(size=6, location=(0, 0, -0.0005)); pared = bpy.context.active_object
alta.hide_render = True
bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.device = 'CPU'
try: sc.world = bpy.data.worlds.new('w'); sc.world.light_settings.distance = 0.12
except Exception: pass
mat = bpy.data.materials.new('m'); mat.use_nodes = True; me.materials.append(mat)
col = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT'); me.color_attributes.active_color = col
ao_ok = True
try:
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
except Exception as e:
    ao_ok = False; print('AO falló:', e)

me.calc_loop_triangles()
try: me.calc_normals_split()
except Exception: pass
# Un vértice de salida por (vértice, normal) distinto.
mapa, pos, nor, ao, idx = {}, [], [], [], []
colores = me.color_attributes['ao'].data if ao_ok else None
try: normales = me.corner_normals
except Exception: normales = None
for t in me.loop_triangles:
    for li in t.loops:
        l = me.loops[li]; n = normales[li].vector if normales else l.normal
        k = (l.vertex_index, round(n.x, 2), round(n.y, 2), round(n.z, 2))
        i = mapa.get(k)
        if i is None:
            i = len(pos) // 3; mapa[k] = i
            c = me.vertices[l.vertex_index].co; pos += [c.x, c.y, c.z]; nor += [n.x, n.y, n.z]
            ao.append(colores[l.vertex_index].color[0] if colores else 1.0)
        idx.append(i)
nv = len(pos) // 3
open(salida + '.pos', 'wb').write(struct.pack('<%df' % len(pos), *pos))
open(salida + '.nor', 'wb').write(struct.pack('<%df' % len(nor), *nor))
open(salida + '.ao', 'wb').write(struct.pack('<%df' % len(ao), *ao))
open(salida + '.idx', 'wb').write(struct.pack('<%dI' % len(idx), *idx))
mn, mx = caja()
json.dump({'vertices': nv, 'triangulos': len(idx) // 3, 'carasOriginales': caras0, 'min': list(mn), 'max': list(mx), 'profundidad': PROF, 'pared': PARED, 'marco': marco, 'ao': ao_ok}, open(salida + '.json', 'w'))
print('PARED', round(PARED, 5)); print('LISTO', nv, 'vértices', len(idx) // 3, 'triángulos; original', caras0, 'caras; AO', ao_ok)
