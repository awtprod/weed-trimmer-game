"""Builds the cast with MPFB (MakeHuman for Blender, all assets CC0). Needs bpy with MPFB and its asset packs.

people.py <out dir> [name ...]     names: weed driver folk0..folk7
Leads keep separate materials, a full rig, and a small set of face shapes. Bystanders are one light mesh with one atlas.
"""
import glob, logging, math, os, re, sys
from pathlib import Path
import bpy
import numpy as np
import addon_utils
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).parent))
import vehicles as V

bpy.ops.wm.read_factory_settings(use_empty=True)
addon_utils.enable('bl_ext.user_default.mpfb', default_set=True)
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
from bl_ext.user_default.mpfb.services.faceservice import FaceService
from bl_ext.user_default.mpfb.services.exportservice import ExportService
from bl_ext.user_default.mpfb.services.locationservice import LocationService
DATA = Path(LocationService.get_user_data())

C, AF, AS = (0, 0, 1), (0, 1, 0), (1, 0, 0)
M = dict(gender=1, muscle=.55, weight=.5, height=.55)
F = dict(gender=0, muscle=.5, weight=.5, height=.5)
CAST = {
    'weed': dict(ph=dict(M, age=.68, weight=.52, height=.6), race=C, skin='middleage_caucasian_male', suit='male_casualsuit05', shoes='shoes03', hair='short02', hat='toigo_maga_hat', brow='eyebrow010', lead=True, stubble=.55),
    'driver': dict(ph=dict(M, age=.52, weight=.6, height=.55), race=AF, skin='middleage_african_male', suit='male_casualsuit01', shoes='shoes01', hair='short04', brow='eyebrow006', lead=True),
    'folk0': dict(ph=dict(M, age=.6, weight=.75), race=C, skin='middleage_caucasian_male', suit='male_worksuit01', shoes='shoes03', hair='short02', hat='toigo_maga_hat', cap=(.05, .16, .08)),
    'folk1': dict(ph=dict(F, age=.5), race=C, skin='middleage_caucasian_female', suit='female_casualsuit01', shoes='shoes01', hair='ponytail01'),
    'folk2': dict(ph=dict(M, age=.45), race=AF, skin='young_african_male', suit='male_casualsuit04', shoes='shoes04', hair='short04', hue=.33),
    'folk3': dict(ph=dict(F, age=.55, weight=.6), race=AF, skin='middleage_african_female', suit='female_casualsuit02', shoes='shoes01', hair='bob01', hue=.86),
    'folk4': dict(ph=dict(M, age=.75, weight=.65), race=C, skin='old_caucasian_male', suit='male_casualsuit03', shoes='shoes02', hair='short01', grey=True),
    'folk5': dict(ph=dict(M, age=.48), race=AS, skin='middleage_asian_male', suit='male_casualsuit06', shoes='shoes05', hair='short03'),
    'folk6': dict(ph=dict(F, age=.72, weight=.62), race=AS, skin='old_asian_female', suit='female_casualsuit01', shoes='shoes01', hair='bob02', hue=.55),
    'folk7': dict(ph=dict(M, age=.5, weight=.42, height=.7), race=C, skin='toigo_light_skin_male_ginger', suit='male_casualsuit02', shoes='shoes06', hair='short02', hue=.12),
}
# Our few face shapes, each a mix of ARKit units.
SHAPES = {
    'jaw': dict(jawOpen=1),
    'scream': dict(mouthStretchLeft=.55, mouthStretchRight=.55, mouthUpperUpLeft=.8, mouthUpperUpRight=.8, mouthLowerDownLeft=.8, mouthLowerDownRight=.8, noseSneerLeft=.4, noseSneerRight=.4),
    'round': dict(mouthFunnel=1),
    'smile': dict(mouthSmileLeft=1, mouthSmileRight=1, cheekSquintLeft=.5, cheekSquintRight=.5),
    'blink': dict(eyeBlinkLeft=1, eyeBlinkRight=1),
    'wide': dict(eyeWideLeft=1, eyeWideRight=1),
    'browUp': dict(browInnerUp=1, browOuterUpLeft=1, browOuterUpRight=1),
    'lookL': dict(eyeLookOutLeft=1, eyeLookInRight=1),
    'lookR': dict(eyeLookInLeft=1, eyeLookOutRight=1),
    'browDown': dict(browDownLeft=1, browDownRight=1),
}


def asset(kind, name):
    return str(next((DATA / kind / name).glob('*.mhclo')))


def human(c):
    ph = TargetService.get_default_macro_info_dict(); ph.update(c['ph'])
    ph['race'] = dict(zip(('asian', 'african', 'caucasian'), c['race']))
    b = HumanService.create_human(macro_detail_dict=ph, scale=.1)
    HumanService.add_builtin_rig(b, 'game_engine')
    if c.get('lead'):
        FaceService.load_targets(b, load_microsoft_visemes=False, load_arkit_faceunits=True)
    wear = [('eyes', 'high-poly', 'Eyes'), ('eyebrows', c.get('brow', 'eyebrow006'), 'Eyebrows'), ('hair', c['hair'], 'Hair'), ('clothes', c['suit'], 'Clothes'), ('clothes', c['shoes'], 'Clothes')]
    if c.get('lead'):
        wear += [('eyelashes', 'eyelashes02', 'Eyelashes'), ('teeth', 'teeth_base', 'Teeth'), ('tongue', 'tongue01', 'Tongue')]
    if c.get('hat'):
        wear.append(('clothes', c['hat'], 'Clothes'))
    for k, n, t in wear:
        HumanService.add_mhclo_asset(asset(k, n), b, asset_type=t, subdiv_levels=0, material_type='MAKESKIN')
    HumanService.set_character_skin(str(next((DATA / 'skins' / c['skin']).glob('*.mhmat'))), b, skin_type='MAKESKIN')
    if c.get('lead'):
        FaceService.interpolate_targets(b)
    return b


def kind_of(o):
    n = (o.name + ' ' + ' '.join(m.name for m in o.data.materials if m)).lower()
    for k in ('maga_hat', 'eyebrow', 'eyelash', 'teeth', 'tongue', 'shoes', 'suit'):
        if k in n:
            return {'maga_hat': 'cap', 'eyebrow': 'brow', 'eyelash': 'lash'}.get(k, k)
    if 'poly' in n or 'eyes' in n: return 'eyes'
    if re.search('short0|bob0|ponytail|long01|afro', n): return 'hair'
    return 'skin'


def px(im, size=None):
    im = im.copy()
    if size and im.size[0] > size:
        im.scale(size, int(size * im.size[1] / im.size[0]))
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)


def image(name, a, cs='sRGB'):
    im = bpy.data.images.new(name, a.shape[1], a.shape[0], alpha=True); im.colorspace_settings.name = cs
    im.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel()); im.pack(); return im


def hue_shift(a, h):
    """Turns saturated cloth to another hue and leaves whites, greys and denim shading alone."""
    r = a[..., :3]; mx, mn = r.max(-1), r.min(-1); s = (mx - mn) / (mx + 1e-5)
    i = np.array([[abs((h + k) % 1 * 6 - 3) - 1] for k in (0, 2 / 3, 1 / 3)]).clip(0, 1).ravel()
    new = mx[..., None] * (1 - s[..., None] * .62 * (1 - i)) * .72
    k = np.clip((s - .5) * 6, 0, 1)[..., None]
    a[..., :3] = r * (1 - k) + new * k
    return a


def simple(o, kind, c):
    """One clean glTF-friendly material per part, with our own changes painted into the textures."""
    src = o.data.materials[0]
    ims = [n.image for n in src.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image]
    nrm = next((i for i in ims if re.search('norm', i.name, re.I)), None)
    dif = next((i for i in ims if not re.search('norm|spec|bump|rough|disp|ao|trans', i.name, re.I)), ims[0] if ims else None)
    a = px(dif, {'skin': 2048, 'suit': 1024}.get(kind, 512)) if dif else np.ones((8, 8, 4), np.float32) * [.8, .7, .6, 1]
    if kind == 'suit' and 'hue' in c: a = hue_shift(a, c['hue'])
    if kind == 'hair' and c.get('grey'): a[..., :3] = a[..., :3].mean(-1, keepdims=True) * 1.5 + .25
    if kind == 'cap':
        col = np.array(c.get('cap', (.80, .52, .06)))
        g = a[..., :3].max(-1, keepdims=True); a[..., :3] = np.where(g > .75, .92, 1) * col * (.86 + .14 * np.clip(g, 0, 1)); a[..., 3] = 1
    m = bpy.data.materials.new(f'{kind}'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = image(f'{kind}_c', a); nt.links.new(t.outputs[0], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = {'skin': .52, 'eyes': .08, 'teeth': .25, 'tongue': .35, 'hair': .5, 'brow': .8, 'shoes': .6}.get(kind, .9)
    if kind in ('hair', 'brow', 'lash') or (kind == 'eyes'):
        nt.links.new(t.outputs[1], b.inputs['Alpha'])
    if nrm and c.get('lead') and kind in ('suit', 'skin'):
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = image(f'{kind}_n', px(nrm, 1024), 'Non-Color'); nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(n.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], b.inputs['Normal'])
    o.data.materials.clear(); o.data.materials.append(m)
    for p in o.data.polygons: p.material_index = 0
    return a


def stubble(o, amt):
    """Paints a day of beard on the jaw, working from where each skin pixel sits on the head."""
    me = o.data; im = next(n.image for n in me.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE' and n.image.name.startswith('skin_c'))
    W = im.size[0]; a = px(im)
    e = next(q for q in bpy.data.objects if q.get('kind') == 'eyes' or q.type == 'MESH' and 'poly' in q.name.lower())
    lo, hi = V.bounds([e]); ez = (lo[2] + hi[2]) / 2
    co = np.array([v.co for v in me.vertices]); uv = me.uv_layers[0].data
    # Texel mask through a coarse splat of vertices.
    N = 256; acc = np.zeros((N, N)); wt = np.zeros((N, N)); yf = co[abs(co[:, 2] - ez + .06) < .03][:, 1].min()
    for p in me.polygons:
        for li in p.loop_indices:
            q = co[me.loops[li].vertex_index]; h = ez - q[2]; d = q[1] - yf
            # Upper edge sits under the nose and climbs toward the sideburns.
            v = np.clip((h - .048 + d * .35) * 90, 0, 1) * np.clip((.115 - d) * 40, 0, 1) * np.clip((.165 - h) * 40, 0, 1) if h > 0 else 0.0
            u = uv[li].uv; i, j = int(np.clip(u[1], 0, .999) * N), int(np.clip(u[0], 0, .999) * N)
            acc[i, j] += v; wt[i, j] += 1
    for _ in range(14):
        for r in ((0, 1), (0, -1), (1, 1), (1, -1)):
            acc += .4 * np.roll(acc, r[1], r[0]); wt += .4 * np.roll(wt, r[1], r[0])
        acc /= 2.6; wt /= 2.6
    k = np.repeat(np.repeat(np.where(wt > 1e-6, acc / np.maximum(wt, 1e-6), 0), W // N, 0), W // N, 1)
    rng = np.random.default_rng(3); n = rng.random((W, W)); n = (n + np.roll(n, 1, 0)) / 2
    dots = np.clip((n - .5) * 5, 0, 1); f = np.clip(k, 0, 1) * amt * (.45 + .55 * dots)
    lum = a[..., :3].mean(-1); red = a[..., 0] - a[..., 1]
    f *= np.clip((.42 - red) * 8, 0, 1) * np.clip(lum * 4 - .6, 0, 1)
    a[..., :3] = a[..., :3] * (1 - f[..., None]) + np.array([.16, .11, .085]) * f[..., None]
    im.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel()); im.pack()


def face_shapes(o):
    """Folds the ARKit units into our own shapes."""
    ks = o.data.shape_keys
    if not ks: return
    if o.data.shape_keys.animation_data: o.data.shape_keys.animation_data_clear()
    n = len(o.data.vertices); get = lambda k: (lambda a: (k.data.foreach_get('co', a), a)[1])(np.empty(n * 3, np.float32))
    units = {re.sub(r'^.*?([a-z]+[A-Za-z]*)$', r'\1', k.name): k for k in ks.key_blocks[1:]}
    base = get(ks.key_blocks[0]); cur = base.copy()
    for k in ks.key_blocks[1:]:
        if k.value and not any(u == k for u in units.values() if u.name.startswith('!ex')): cur += (get(k) - base) * k.value
    new = {s: cur + sum(((get(units[u]) - base) * w for u, w in mix.items() if u in units), np.zeros_like(cur)) for s, mix in SHAPES.items()}
    o.shape_key_clear(); o.data.vertices.foreach_set('co', cur)
    if not any(np.abs(v - cur).max() > 1e-5 for v in new.values()): return
    o.shape_key_add(name='Basis', from_mix=False)
    for s, v in new.items():
        k = o.shape_key_add(name=s, from_mix=False); k.data.foreach_set('co', v); k.value = 0


def under_cap(hair, cap):
    """Deletes hair the cap would cover, so none pokes through."""
    from mathutils.bvhtree import BVHTree
    import bmesh
    lo, hi = V.bounds([cap]); c = Vector(((lo[0] + hi[0]) / 2, hi[1] - .1, lo[2] + .035))
    t = BVHTree.FromPolygons([v.co for v in cap.data.vertices], [list(p.vertices) for p in cap.data.polygons])
    bm = bmesh.new(); bm.from_mesh(hair.data)
    bad = [v for v in bm.verts if t.ray_cast(c, (v.co - c).normalized())[0] is not None or v.co.z > hi[2] - .045]
    bmesh.ops.delete(bm, geom=bad, context='VERTS'); bm.to_mesh(hair.data); bm.free()


def patch(cap, text):
    """A sewn-on patch that follows the crown of the cap."""
    from PIL import Image, ImageDraw, ImageFont
    im = Image.new('RGB', (512, 288), (246, 240, 224)); d = ImageDraw.Draw(im); f = ImageFont.truetype(os.environ.get('PATCH_FONT', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'), 128)
    d.rounded_rectangle((10, 10, 501, 277), 22, outline=(150, 34, 26), width=8)
    for i, w in enumerate(text): d.text((256, 82 + i * 122), w, font=f, fill=(150, 34, 26), anchor='mm')
    a = np.asarray(im, np.float32)[::-1] / 255; a = np.dstack([a, np.ones(a.shape[:2], np.float32)])
    lo, hi = V.bounds([cap]); from mathutils.bvhtree import BVHTree
    t = BVHTree.FromPolygons([v.co for v in cap.data.vertices], [list(p.vertices) for p in cap.data.polygons])
    X, Z, w, h = 12, 8, .078, .044; z0 = hi[2] - .078; vs = []
    for j in range(Z + 1):
        for i in range(X + 1):
            x, z = (i / X - .5) * w, z0 + j / Z * h; q = t.ray_cast(Vector((x, lo[1] - .1, z)), Vector((0, 1, 0)))[0]; vs.append((x, (q.y if q else lo[1]) - .0022, z))
    me = bpy.data.meshes.new('patch'); me.from_pydata(vs, [], [(j * (X + 1) + i, j * (X + 1) + i + 1, (j + 1) * (X + 1) + i + 1, (j + 1) * (X + 1) + i) for j in range(Z) for i in range(X)])
    u = me.uv_layers.new(name='UVMap')
    for l in me.loops: u.data[l.index].uv = ((l.vertex_index % (X + 1)) / X, (l.vertex_index // (X + 1)) / Z)
    o = bpy.data.objects.new('patch', me); bpy.context.scene.collection.objects.link(o); o.parent = cap.parent; o['kind'] = 'patch'
    m = bpy.data.materials.new('patch'); m.use_nodes = True; nt = m.node_tree; n = nt.nodes.new('ShaderNodeTexImage'); n.image = image('patch_c', a); nt.links.new(n.outputs[0], nt.nodes['Principled BSDF'].inputs[0]); nt.nodes['Principled BSDF'].inputs['Roughness'].default_value = .9; me.materials.append(m)
    o.vertex_groups.new(name='head').add(list(range(len(vs))), 1, 'REPLACE'); o.modifiers.new('arm', 'ARMATURE').object = cap.parent
    for p in me.polygons: p.use_smooth = True
    return o


def bake_human(b):
    """Freezes body shape, hides skin under clothes, drops helper geometry."""
    if b.data.shape_keys:
        for k in b.data.shape_keys.key_blocks:
            if k.name.startswith('!ex'): k.value = 0
    ExportService.bake_modifiers_remove_helpers(b, bake_masks=True, bake_subdiv=False, remove_helpers=True, also_proxy=False)


def build(name, out):
    c = CAST[name]
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    b = human(c); rig = b.parent
    bake_human(b)
    obs = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in obs:
        if o is not b:
            for md in list(o.modifiers):
                if md.type != 'ARMATURE': o.modifiers.remove(md)
        kd = kind_of(o); o['kind'] = kd; simple(o, kd, c); face_shapes(o)
        if c.get('stubble') and kd == 'skin': stubble(o, c['stubble'])
        o.name = o.data.name = kd
        for a in list(o.data.color_attributes): o.data.color_attributes.remove(a)
        for p in o.data.polygons: p.use_smooth = True
    parts = {o['kind']: o for o in obs}
    if 'cap' in parts:
        under_cap(parts['hair'], parts['cap'])
        if c.get('lead'): obs.append(patch(parts['cap'], ('BACK', 'UP')))
    sel = obs + [rig]; rig.name = 'rig'
    if not c.get('lead'):
        only = V.only
        for o in obs:
            if o.data.shape_keys: o.shape_key_clear()
        V.decimate(next(o for o in obs if o['kind'] == 'suit'), 3200)
        for o in obs:
            lim = dict(skin=2600, hair=1500, shoes=420, cap=300, brow=60, eyes=120).get(o['kind'])
            if lim: V.decimate(o, lim)
        arm = obs[0].modifiers and next(m.object for m in obs[0].modifiers if m.type == 'ARMATURE')
        j = V.join(sorted(obs, key=lambda o: o['kind'] != 'skin'), 'folk')
        base, alpha = bake_atlas(j, 1024)
        im = image('folk_c', np.dstack([base, alpha])); m = bpy.data.materials.new('folk'); m.use_nodes = True; nt = m.node_tree; p = nt.nodes['Principled BSDF']
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; nt.links.new(t.outputs[0], p.inputs['Base Color']); nt.links.new(t.outputs[1], p.inputs['Alpha']); p.inputs['Roughness'].default_value = .85
        V.finish(j, m); sel = [j, rig]
    V.only(sel)
    bpy.ops.export_scene.gltf(filepath=str(out / f'{name}.glb'), export_format='GLB', use_selection=True, export_yup=True, export_image_format='WEBP', export_image_quality=84,
                              export_animations=False, export_morph=True, export_morph_normal=False, export_skins=True, export_def_bones=False, export_apply=False, export_vertex_color='NONE')
    print('OK', name, {o.name: len(o.data.polygons) for o in sel if o.type == 'MESH'}, f"{(out / f'{name}.glb').stat().st_size / 1e6:.2f} MB", flush=True)


def bake_atlas(o, size):
    mats = [s.material for s in o.material_slots]
    uv0 = o.data.uv_layers.active
    for m in mats:
        nt = m.node_tree; t = next(n for n in nt.nodes if n.type == 'TEX_IMAGE'); u = nt.nodes.new('ShaderNodeUVMap'); u.uv_map = uv0.name; nt.links.new(u.outputs[0], t.inputs[0])
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 1; sc.render.threads_mode = 'FIXED'; sc.render.threads = 4
    V.only([o]); uv = o.data.uv_layers.new(name='atlas'); o.data.uv_layers.active = uv
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0); bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    # Faces matter more than trousers: give the head three times the texels.
    hz = [g.index for g in o.vertex_groups if g.name in ('head',)]
    head = {v.index for v in o.data.vertices if any(g.group in hz and g.weight > .5 for g in v.groups)}
    a = np.empty(len(o.data.loops) * 2, np.float32); uv = o.data.uv_layers['atlas']; uv.data.foreach_get('uv', a); a = a.reshape(-1, 2)
    li = np.array([l.vertex_index in head for l in o.data.loops]); a[li] *= 2.2; a[li, 0] += 3; uv.data.foreach_set('uv', a.ravel())
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(margin=1.5 / size, rotate=True); bpy.ops.object.mode_set(mode='OBJECT')
    ctl = [V.sources(m, None) for m in mats]; nodes = []
    for m in mats: nodes.append((m, m.node_tree.nodes.new('ShaderNodeTexImage')))
    r = []
    for ch in ('Base Color', 'Alpha'):
        im = bpy.data.images.new(ch, size, size, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
        for m, n in nodes: n.image = im; m.node_tree.nodes.active = n
        for u, _ in ctl: u(ch)
        bpy.ops.object.bake(type='EMIT', margin=3); q = np.empty(size * size * 4, np.float32); im.pixels.foreach_get(q); r.append(q.reshape(size, size, 4)[..., :3])
    lin = np.clip(r[0], 1e-6, 1); return np.where(lin < .0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - .055), r[1][..., 0]


if __name__ == '__main__':
    out = Path(sys.argv[1]).resolve(); out.mkdir(parents=True, exist_ok=True)
    for n in sys.argv[2:] or CAST:
        try: build(n, out)
        except Exception as e:
            import traceback; traceback.print_exc(); print('FAIL', n, e, flush=True)
