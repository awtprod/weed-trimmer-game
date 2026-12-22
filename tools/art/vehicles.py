"""Turns downloaded CC-BY vehicles into light game models (run with a Python that has bpy).

vehicles.py <src glb dir> <out dir> [name ...]
Each output has a `body`, an optional `glass`, and one `wheel` centred on its hub. Everything opaque is
baked to a single 1k atlas (colour, and occlusion/roughness/metal). Vertex colour says what a face is:
red = takes the car's paint colour, green = head lamp, blue = tail lamp. +Z is forward, metres, ground at 0.
"""
import json, logging, math, re, sys
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix, Vector

logging.disable(logging.CRITICAL)
# front: which way the source faces in Blender axes. paint: materials that take the tint.
CARS = {
    'sedan':  dict(src='892b2684', length=5.0, paint='bodycolour'),
    'sedan2': dict(src='7fd6e157', length=4.5, paint='solar_body$'),
    'police': dict(src='61766c1e', length=5.0, paint=None),
    'pickup': dict(src='67beae18', length=5.0, paint='krmlghtbdy85_body'),
    'pickup2': dict(src='6c48c94b', length=5.2, paint='^body'),
    'suv':    dict(src='22015d18', length=4.8, paint='^Bodycolor'),
    'wagon':  dict(src='aa0becb6', length=5.1, paint='^Body'),
    'van':    dict(src='09d718c9', length=5.6, paint='^Body'),
    'tractor': dict(src='e9e844f2', length=4.6, paint=None, faces=26000, big_only=True),
    'semi':   dict(src='37b10f9c', length=7.6, paint=None, faces=24000, front=-1, split=['Object_24', 'Object_13']),
}
GLASS = re.compile(r'glass(?!.*light)', re.I)
LAMP = re.compile(r'light', re.I)


def bounds(obs):
    lo, hi = [], []
    for o in obs:
        a = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', a)
        M = np.array(o.matrix_world); a = a.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
        lo.append(a.min(0)); hi.append(a.max(0))
    return np.min(lo, 0).astype(float), np.max(hi, 0).astype(float)


def only(obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def join(obs, name):
    only(obs)
    if len(obs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o


def load(path, length, front=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    obs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    only(obs)
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    for o in list(bpy.context.scene.objects):
        if o.type != 'MESH':
            bpy.data.objects.remove(o)
    lo, hi = bounds(obs)
    mid, size = (lo + hi) / 2, hi - lo
    ax = int(size[1] > size[0])
    if front is None:
        vote = 0.0
        for o in obs:
            a, b = bounds([o])
            c = ((a + b) / 2 - mid)[ax] / size[ax]
            n = o.name.lower()
            if re.search(r'head ?-?_?light|hood|grill|capot|engine|bonnet|windshield|steering', n):
                vote += c
            if re.search(r'tail|stoplight|trunk|rear|exhaust', n):
                vote -= c
        front = 1 if vote >= 0 else -1
    d = Vector((0, 0, 0)); d[ax] = front
    yaw = Vector((0, -1, 0)).to_2d().angle_signed(d.to_2d())
    k = length / size[ax]
    M = Matrix.Scale(k, 4) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Translation(-Vector((mid[0], mid[1], lo[2])))
    for o in obs:
        o.data.transform(M @ o.matrix_world)
        o.matrix_world = Matrix()
    bpy.context.view_layer.update()
    return obs


def split_wheels(obs, L, force=()):
    """Finds round things near the ground and everything concentric with them."""
    hubs = []
    for o in list(obs):
        a, b = bounds([o])
        n = o.name + ' '.join(m.name for m in o.data.materials if m)
        if o.name in force or re.search(r'whe+l|ti(re|er)|jante|pneu|brake(?!light)', n, re.I) and not re.search('steer|light', n, re.I) and b[1] - a[1] > .45 * L or o.name.startswith('polySurface') and b[1] - a[1] > .45 * L:
            only([o]); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=1e-4)
            bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
            obs += [q for q in bpy.context.selected_objects if q not in obs]
    for o in obs:
        a, b = bounds([o]); s, c = b - a, (a + b) / 2
        d = max(s[1], s[2])
        if 0.09 * L < d < 0.42 * L and abs(s[1] - s[2]) < 0.09 * d and s[0] < 0.75 * d and a[2] < 0.07 * L and abs(c[0]) > 0.08 * L:
            if not any(np.linalg.norm(c[1:] - h[0][1:]) < 0.3 * d and np.sign(c[0]) == np.sign(h[0][0]) for h in hubs):
                hubs.append([c, d])
            else:
                for h in hubs:
                    if np.linalg.norm(c[1:] - h[0][1:]) < 0.3 * d and np.sign(c[0]) == np.sign(h[0][0]) and d > h[1]:
                        h[0], h[1] = c, d
    parts = [[] for _ in hubs]; rest = []
    for o in obs:
        a, b = bounds([o]); s, c = b - a, (a + b) / 2
        for i, (h, d) in enumerate(hubs):
            if np.linalg.norm(c[1:] - h[1:]) < 0.12 * d and abs(c[0] - h[0]) < 0.45 * d and max(s) < 1.03 * d:
                parts[i].append(o); break
        else:
            rest.append(o)
    return hubs, parts, rest


def paint_faces(o, paint, glassy=False):
    me = o.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    kinds = []
    for s in o.material_slots:
        n = s.material.name if s.material else ''
        kinds.append('paint' if paint and re.search(paint, n, re.I) else 'lamp' if LAMP.search(n) else '')
    col = np.zeros((len(me.loops), 4), np.float32); col[:, 3] = 1
    ys = [p.center.y for p in me.polygons]; ymid = (min(ys) + max(ys)) / 2
    for p in me.polygons:
        k = kinds[p.material_index] if kinds else ''
        if k == 'paint':
            col[p.loop_start:p.loop_start + p.loop_total, 0] = 1
        elif k == 'lamp':
            col[p.loop_start:p.loop_start + p.loop_total, 1 if p.center.y < ymid else 2] = 1
    c = me.color_attributes.new('Color', 'BYTE_COLOR', 'CORNER')
    c.data.foreach_set('color', col.ravel())
    me.color_attributes.active_color = c


def sources(mat, paint):
    """Rewires a glTF-imported material so any channel can be baked through emission."""
    nt = mat.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(em.outputs[0], out.inputs[0])
    white = bool(paint and re.search(paint, mat.name, re.I))

    def use(ch):
        for l in list(em.inputs[0].links):
            nt.links.remove(l)
        s = b.inputs[ch]
        if ch == 'Base Color' and white and not s.is_linked:
            em.inputs[0].default_value = (1, 1, 1, 1)
        elif s.is_linked:
            nt.links.new(s.links[0].from_socket, em.inputs[0])
        else:
            v = s.default_value
            em.inputs[0].default_value = tuple(v) if hasattr(v, '__len__') else (v, v, v, 1)
    def done():
        nt.links.new(b.outputs[0], out.inputs[0]); nt.nodes.remove(em)
    return use, done


def bake(obs, size, paint, ao_samples=24, extra=()):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.render.threads_mode = 'FIXED'; sc.render.threads = 5
    only(obs)
    for o in obs:
        uv = o.data.uv_layers.new(name='atlas'); o.data.uv_layers.active = uv
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0, area_weight=0.6)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=2.5 / size, rotate=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    mats = {s.material for o in obs for s in o.material_slots if s.material}
    ctl, nodes = [], []
    for m in mats:
        m.use_nodes = True
        ctl.append(sources(m, paint)); n = m.node_tree.nodes.new('ShaderNodeTexImage'); nodes.append((m, n))
    def run(kind, ch, samples, cs):
        im = bpy.data.images.new(kind, size, size, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
        for m, n in nodes:
            n.image = im; m.node_tree.nodes.active = n
        sc.cycles.samples = samples
        if ch:
            for u, _ in ctl:
                u(ch)
        bpy.ops.object.bake(type='EMIT' if ch else 'AO', margin=4)
        a = np.empty(size * size * 4, np.float32); im.pixels.foreach_get(a)
        return a.reshape(size, size, 4)[..., :3]
    base = run('b', 'Base Color', 1, 0); rough = run('r', 'Roughness', 1, 0)[..., 1]; metal = run('m', 'Metallic', 1, 0)[..., 2]
    for _, d in ctl:
        d()
    w = sc.world or bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = 1.2
    ao = run('ao', None, ao_samples, 0)[..., 0]
    for m, n in nodes:
        m.node_tree.nodes.remove(n)
    return base, ao, rough, metal


def material(name, base, ao, rough, metal):
    size = base.shape[0]
    srgb = lambda x: np.where(x < .0031308, x * 12.92, 1.055 * np.clip(x, 1e-6, 1) ** (1 / 2.4) - .055)
    def img(n, rgb, cs):
        im = bpy.data.images.new(n, size, size); im.colorspace_settings.name = cs
        im.pixels.foreach_set(np.dstack([np.clip(rgb, 0, 1), np.ones((size, size), np.float32)]).astype(np.float32).ravel()); im.pack(); return im
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(name + '_c', srgb(base * (0.35 + 0.65 * ao[..., None])), 'sRGB'); nt.links.new(t.outputs[0], b.inputs['Base Color'])
    o = nt.nodes.new('ShaderNodeTexImage'); o.image = img(name + '_orm', np.dstack([ao, rough, metal]), 'Non-Color')
    s = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(o.outputs[0], s.inputs[0])
    nt.links.new(s.outputs[1], b.inputs['Roughness']); nt.links.new(s.outputs[2], b.inputs['Metallic'])
    return m


def finish(o, mat):
    me = o.data
    while len(me.uv_layers) > 1:
        me.uv_layers.remove(next(u for u in me.uv_layers if u.name != 'atlas'))
    me.materials.clear(); me.materials.append(mat)
    me.polygons.foreach_set('material_index', [0] * len(me.polygons))


def flat(name, color, alpha):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = .05; b.inputs['Alpha'].default_value = alpha
    return m


def decimate(o, faces):
    n = len(o.data.polygons)
    if n > faces:
        only([o]); md = o.modifiers.new('d', 'DECIMATE'); md.ratio = faces / n; bpy.ops.object.modifier_apply(modifier='d')


def split_glass(obs):
    """Moves glass faces to their own objects."""
    glass, solid = [], []
    for o in obs:
        g = [i for i, s in enumerate(o.material_slots) if s.material and GLASS.search(s.material.name)]
        if not g: solid.append(o)
        elif len(g) == len(o.material_slots): glass.append(o)
        else:
            solid.append(o)
    return glass, solid


def export(path, obs):
    only(obs)
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_image_format='WEBP',
                              export_image_quality=82, export_vertex_color='ACTIVE', export_extras=True, export_animations=False, export_morph=False)


def car(name, cfg, src, out):
    obs = load(src / f"{cfg['src']}.glb", cfg['length'], cfg.get('front'))
    hubs, parts, rest = split_wheels(obs, cfg['length'], cfg.get('split', ()))
    if cfg.get('big_only'):  # Tractor: the small front wheels stay part of the body.
        m = max(h[1] for h in hubs)
        rest += [o for h, p in zip(hubs, parts) if h[1] < .85 * m for o in p]
        hubs, parts = map(list, zip(*[(h, p) for h, p in zip(hubs, parts) if h[1] >= .85 * m]))
    glass, solid = split_glass(rest)
    if len(hubs) < 4 or not any(h[0][0] > 0 for h in hubs):
        print('HUBS', [([round(float(v), 2) for v in h[0]], round(float(h[1]), 2)) for h in hubs], [(o.name, [round(float(v), 2) for v in np.concatenate(bounds([o]))]) for o in rest][:60])
    # Front wheels are sometimes modelled mid-turn, so take the straightest of the biggest.
    big = max(h[1] for h in hubs)
    thick = lambda i: np.ptp(np.array(bounds(parts[i]))[:, 0])
    keep = min((i for i, h in enumerate(hubs) if h[0][0] > 0 and h[1] > .85 * big), key=thick)
    drop = [o for i, p in enumerate(parts) for o in p if i != keep]
    hub = hubs[keep]
    wheels = [[round(float(v), 3) for v in (h[0][0], h[0][2], -h[0][1], h[1] / 2)] for h in hubs]
    for o in drop:
        bpy.data.objects.remove(o)
    for o in solid + parts[keep]:
        paint_faces(o, cfg['paint'])
    body = join(solid, 'body'); wheel = join(parts[keep], 'wheel')
    decimate(body, cfg.get('faces', 22000)); decimate(wheel, 2600)
    g = join(glass, 'glass') if glass else None
    if g: g.hide_render = True
    mat = material('car', *bake([body, wheel], 1024, cfg['paint']))
    for o in (body, wheel): finish(o, mat)
    wheel.data.transform(Matrix.Translation(-Vector(hub[0])))
    obs = [body, wheel]
    if g:
        while g.data.uv_layers: g.data.uv_layers.remove(g.data.uv_layers[0])
        g.data.materials.clear(); g.data.materials.append(flat('glass', (.02, .03, .03), .7)); g.data.polygons.foreach_set('material_index', [0] * len(g.data.polygons)); g.hide_render = False
        for a in list(g.data.color_attributes): g.data.color_attributes.remove(a)
        obs.append(g)
    lo, hi = bounds([body])
    body['wheels'] = json.dumps(wheels); body['len'] = float(hi[1] - lo[1]); body['wid'] = float(hi[0] - lo[0]) / 2; body['hgt'] = float(hi[2])
    export(out / f'{name}.glb', obs)
    print(f"OK {name}: body {len(body.data.polygons)} wheel {len(wheel.data.polygons)} glass {len(g.data.polygons) if g else 0} size {[round(float(v),2) for v in hi-lo]} wheels {wheels}", flush=True)


if __name__ == '__main__':
    src, out = Path(sys.argv[1]), Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    for n in sys.argv[3:] or CARS:
        try: car(n, CARS[n], src, out)
        except Exception as e:
            import traceback; traceback.print_exc(); print('FAIL', n, e, flush=True)
