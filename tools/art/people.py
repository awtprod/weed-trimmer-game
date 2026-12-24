"""Builds the cast from Microsoft Rocketbox avatars (MIT). Needs bpy, numpy and Pillow, nothing else.

people.py <rocketbox Assets dir> <out dir> [name ...]     names: weed driver folk0..folk15
Leads keep separate parts, finger bones, ten face shapes and a baked shade channel. Bystanders are one near and one far mesh on one atlas.
"""
import math, os, sys
from pathlib import Path
import bpy, bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import vehicles as V

SRC = None
CALM = dict(BrowInnerUp=.35, EyeWideLeft=.25, EyeWideRight=.25)
AWE = dict(BrowInnerUp=.8, BrowOuterUpLeft=.6, BrowOuterUpRight=.6, EyeWideLeft=.6, EyeWideRight=.6, JawOpen=.28, MouthFunnel=.15)
GRIN = dict(MouthSmileLeft=.7, MouthSmileRight=.7, CheekSquintLeft=.5, CheekSquintRight=.5, JawOpen=.1, BrowInnerUp=.4)
CAST = {
    'weed': dict(body='Male_Adult_05', head='Male_Adult_13', cap='Wood_Male_01'),
    'driver': dict(body='Male_Adult_12', head='Male_Adult_12'),
    'folk0': dict(body='Wood_Male_01', face=CALM),
    'folk1': dict(body='Female_Adult_01', face=AWE),
    'folk2': dict(body='Male_Adult_04', face=GRIN),
    'folk3': dict(body='Business_Female_01', face=CALM),
    'folk4': dict(body='Gardener_Male_01', face=CALM),
    'folk5': dict(body='Male_Adult_10', face=AWE),
    'folk6': dict(body='Female_Adult_03', face=AWE),
    'folk7': dict(body='Delivery_Male_01', face=GRIN),
    'folk8': dict(body='Male_Adult_18', face=AWE),
    'folk9': dict(body='Female_Adult_08', face=GRIN),
    'folk10': dict(body='Male_Adult_14', face=AWE),
    'folk11': dict(body='Female_Adult_09', face=AWE),
    'folk12': dict(body='Security_Male_01', face=CALM),
    'folk13': dict(body='Fire_Male_06', face=CALM),
    'folk14': dict(body='Male_Adult_09', face=GRIN),
    'folk15': dict(body='Female_Adult_12', face=AWE),
}
# Our few face shapes, each a mix of ARKit units.
SHAPES = {
    'jaw': dict(JawOpen=1),
    'scream': dict(MouthStretchLeft=.5, MouthStretchRight=.5, MouthUpperUpLeft=.7, MouthUpperUpRight=.7, MouthLowerDownLeft=.7, MouthLowerDownRight=.7, NoseSneerLeft=.5, NoseSneerRight=.5),
    'round': dict(MouthFunnel=1),
    'smile': dict(MouthSmileLeft=1, MouthSmileRight=1, CheekSquintLeft=.5, CheekSquintRight=.5),
    'blink': dict(EyeBlinkLeft=1, EyeBlinkRight=1),
    'wide': dict(EyeWideLeft=1, EyeWideRight=1),
    'browUp': dict(BrowInnerUp=1, BrowOuterUpLeft=1, BrowOuterUpRight=1),
    'browDown': dict(BrowDownLeft=1, BrowDownRight=1),
    'lookL': dict(EyeLookOutLeft=1, EyeLookInRight=1),
    'lookR': dict(EyeLookInLeft=1, EyeLookOutRight=1),
}
BONES = {'Pelvis': 'pelvis', 'Spine': 'spine_01', 'Spine1': 'spine_02', 'Spine2': 'spine_03', 'Neck': 'neck_01', 'Head': 'head'}
for S, s in (('L', 'l'), ('R', 'r')):
    BONES.update({f'{S} {a}': f'{b}_{s}' for a, b in dict(Clavicle='clavicle', UpperArm='upperarm', Forearm='lowerarm', Hand='hand', Thigh='thigh', Calf='calf', Foot='foot', Toe0='ball').items()})
    for i, f in enumerate(('thumb', 'index', 'middle', 'ring', 'pinky')):
        for j in range(3): BONES[f'{S} Finger{i}{j or ""}'] = f'{f}_0{j + 1}_{s}'


def where(name): return next(SRC.glob(f'Avatars/*/{name}'))


def tex(name, tile, ch):
    """A source texture as floats, or None. Tiles go by material name, less the body number."""
    f = next(iter((where(name) / 'Textures').glob(f'*_{tile}_{ch}.tga')), None)
    return Image.open(f) if f else None


def load(name):
    """One avatar at real size with our bone names, a tidy hierarchy and face bones folded into the head."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=str(where(name) / 'Export' / f'{name}_facial.fbx'))
    new = [o for o in bpy.data.objects if o not in before]
    rig = next(o for o in new if o.type == 'ARMATURE'); o = next(o for o in new if o.type == 'MESH')
    for q in new:
        if q.animation_data: q.animation_data_clear()
        if q not in (rig, o): bpy.data.objects.remove(q)
    for b in rig.pose.bones: b.matrix_basis.identity()
    n = len(o.data.vertices); ks = o.data.shape_keys; get = lambda k: (lambda a: (k.data.foreach_get('co', a), a)[1])(np.empty(n * 3, np.float32)).reshape(-1, 3)
    base = get(ks.key_blocks[0]); unit = {k.name.split('_', 2)[2]: get(k) - base for k in ks.key_blocks if k.name.startswith('AK_')}
    if ks.animation_data: ks.animation_data_clear()
    o.shape_key_clear(); o.data.vertices.foreach_set('co', base.ravel())
    M = np.array(o.matrix_world); unit = {k: v @ M[:3, :3].T for k, v in unit.items()}
    mw = o.matrix_world.copy(); o.parent = None; o.data.transform(mw); o.matrix_world.identity()
    V.only([rig]); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Merge face bones into the head, then name and re-hang the rest the way a body bends.
    hg = o.vertex_groups['Bip01 Head'].index; keep = {o.vertex_groups[f'Bip01 {k}'].index for k in BONES if f'Bip01 {k}' in o.vertex_groups}
    for v in o.data.vertices:
        t = sum(g.weight for g in v.groups if g.group not in keep)
        if t:
            w = next((g.weight for g in v.groups if g.group == hg), 0); o.vertex_groups[hg].add([v.index], t + w, 'REPLACE')
    for g in list(o.vertex_groups):
        if g.index not in keep and g.name[6:] not in BONES: o.vertex_groups.remove(g)
        else: g.name = BONES[g.name[6:]]
    bpy.ops.object.mode_set(mode='EDIT'); eb = rig.data.edit_bones
    for b in list(eb):
        if b.name[6:] in BONES: b.name = BONES[b.name[6:]]
        else: eb.remove(b)
    for s in 'lr':
        for c, p in (('thigh', 'pelvis'), ('clavicle', 'spine_03')):
            eb[f'{c}_{s}'].use_connect = False; eb[f'{c}_{s}'].parent = eb[p]
    bpy.ops.object.mode_set(mode='OBJECT')
    for md in list(o.modifiers): o.modifiers.remove(md)
    rig.name = 'rig'; o['src'] = name
    return rig, o, unit


def coords(o):
    a = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)


def mixed(unit, mix, n): return sum((unit[u] * w for u, w in mix.items()), np.zeros((n, 3), np.float32))


def tile_of(m): return m.name.split('.')[0].split('_', 1)[1]


def uvs(me):
    a = np.empty(len(me.loops) * 2, np.float32); me.uv_layers[0].data.foreach_get('uv', a); return a.reshape(-1, 2)


def image(name, a, cs='sRGB'):
    im = bpy.data.images.new(name, a.shape[1], a.shape[0], alpha=True); im.colorspace_settings.name = cs; im.alpha_mode = 'CHANNEL_PACKED'
    im.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel()); im.pack(); return im


def material(name, col, nrm=None, alpha=False, rough=.8):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = rough
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = image(f'{name}_c', col) if isinstance(col, np.ndarray) else col; nt.links.new(t.outputs[0], b.inputs['Base Color'])
    if alpha: nt.links.new(t.outputs[1], b.inputs['Alpha'])
    if nrm is not None:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = image(f'{name}_n', nrm, 'Non-Color'); q = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t.outputs[0], q.inputs['Color']); nt.links.new(q.outputs[0], b.inputs['Normal'])
    return m


def arr(im, size, mode='RGB'):
    a = np.asarray(im.convert(mode).resize(size, Image.LANCZOS), np.float32)[::-1] / 255
    return a if mode == 'RGBA' else np.dstack([a, np.ones(a.shape[:2], np.float32)])


def packed_normal(n, s, size):
    """Red and green keep the slope. Blue carries shine, because the third axis can be worked out."""
    a = arr(n, size); g = arr(s, size)[..., :3].max(-1) if s else np.zeros(a.shape[:2]); a[..., 2] = np.clip(g * 1.6, 0, 1); return a


# ---- bystanders

def folk(name, c, out):
    rig, o, unit = load(c['body']); me = o.data
    co = coords(o) + mixed(unit, c['face'], len(me.vertices)); me.vertices.foreach_set('co', co.ravel())
    # Body on the left, head top right, hair or gear under it.
    W, H = 2048, 1024; box = {'body': (0, 0, 1024, 1024), 'head': (1024, 0, 1024, 704)}
    col = np.zeros((H, W, 4), np.float32); nrm = np.zeros((H // 2, W // 2, 4), np.float32); nrm[..., :2] = .5; nrm[..., 3] = 1
    uv = uvs(me); mi = np.repeat([p.material_index for p in me.polygons], [p.loop_total for p in me.polygons])
    for i, m in enumerate(me.materials):
        t = tile_of(m); x, y, w, h = box.get(t, (1024, 704, 1024, 320)); src = tex(c['body'], t, 'color'); solid = t != 'opacity'
        a = arr(src, (w, h), 'RGB' if solid else 'RGBA')
        if not solid: a = bleed(a)
        col[H - y - h:H - y, x:x + w] = a
        n = tex(c['body'], t, 'normal')
        if n: nrm[(H - y - h) // 2:(H - y) // 2, x // 2:(x + w) // 2] = packed_normal(n, tex(c['body'], t, 'specular'), (w // 2, h // 2))
        k = mi == i; uv[k] = np.stack([(x + np.clip(uv[k, 0], 0, 1) * w) / W, (H - y - h + np.clip(uv[k, 1], 0, 1) * h) / H], 1)
    me.uv_layers[0].data.foreach_set('uv', uv.ravel()); me.uv_layers[0].name = 'UVMap'
    mat = material('folk', col, nrm, alpha=True); me.materials.clear(); me.materials.append(mat); me.polygons.foreach_set('material_index', np.zeros(len(me.polygons), np.int32))
    for p in me.polygons: p.use_smooth = True
    o.name = me.name = 'near'; far = o.copy(); far.data = me.copy(); bpy.context.scene.collection.objects.link(far); far.name = far.data.name = 'far'
    V.decimate(far, 1300)
    # Fingers only matter up close.
    for g in [g.name for g in far.vertex_groups if g.name[:-5] in ('thumb', 'index', 'middle', 'ring', 'pinky')]: fold(far, g, 'hand_' + g[-1])
    for q in (o, far): hang(q, rig)
    export([rig, o, far], out / f'{name}.glb')


def bleed(a):
    """Runs hair colour out past its edges so the cut-out has no dark rim."""
    c, w = a[..., :3] * a[..., 3:], a[..., 3].copy(); k, kw = c.copy(), w.copy()
    for r in (1, 2, 4, 8, 16):
        for ax in (0, 1):
            for s in (-r, r): k = k + np.roll(c, s, ax); kw = kw + np.roll(w, s, ax)
        c, w = k, kw
    a[..., :3] = np.where(a[..., 3:] > .6, a[..., :3], k / np.maximum(kw, 1e-4)[..., None]); return a


def fold(o, g, into):
    a, b = o.vertex_groups[g], o.vertex_groups[into]
    for v in o.data.vertices:
        w = next((q.weight for q in v.groups if q.group == a.index), 0)
        if w: b.add([v.index], w, 'ADD')
    o.vertex_groups.remove(a)


def hang(o, rig):
    o.parent = rig
    if not any(m.type == 'ARMATURE' for m in o.modifiers): o.modifiers.new('arm', 'ARMATURE').object = rig


def export(sel, f, **k):
    V.only(sel)
    bpy.ops.export_scene.gltf(filepath=str(f), export_format='GLB', use_selection=True, export_yup=True, export_image_format='WEBP', export_image_quality=86, export_animations=False, export_morph=True, export_morph_normal=True, export_skins=True, export_def_bones=False, export_apply=False, **{'export_vertex_color': 'NONE', **k})
    print('OK', f.stem, {o.name: len(o.data.polygons) for o in sel if o.type == 'MESH'}, f'{f.stat().st_size / 1e6:.2f} MB', flush=True)


# ---- the two in the truck

def pick(o, name, face):
    """A copy of `o` with only the polygons that pass, and which vertices they came from."""
    q = o.copy(); q.data = o.data.copy(); bpy.context.scene.collection.objects.link(q); q.name = q.data.name = name
    at = q.data.attributes.get('was') or q.data.attributes.new('was', 'INT', 'POINT'); at.data.foreach_set('value', np.arange(len(q.data.vertices), dtype=np.int32))
    keep = face(q.data); bm = bmesh.new(); bm.from_mesh(q.data); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep[f.index]], context='FACES'); bm.to_mesh(q.data); bm.free()
    a = np.empty(len(q.data.vertices), np.int32); q.data.attributes['was'].data.foreach_get('value', a); q.data.attributes.remove(q.data.attributes['was']); return q, a


def centre_uv(me): return np.array([uvs(me)[list(p.loop_indices)].mean(0) for p in me.polygons]) if len(me.polygons) < 50 else _cuv(me)
def _cuv(me):
    u = uvs(me); s = np.array([p.loop_start for p in me.polygons]); t = np.array([p.loop_total for p in me.polygons]); return np.add.reduceat(u, s) / t[:, None]
def mats(me): return np.array([tile_of(me.materials[p.material_index]) for p in me.polygons])


def quads(o):
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.join_triangles(bm, faces=bm.faces, cmp_uvs=True, cmp_seam=False, cmp_sharp=False, cmp_materials=True, angle_face_threshold=.9, angle_shape_threshold=.9); bm.to_mesh(o.data); bm.free()


def smooth(o, shapes):
    """One round of subdivision, carried through every face shape."""
    base = coords(o); md = o.modifiers.new('s', 'SUBSURF'); md.levels = 1; md.uv_smooth = 'PRESERVE_BOUNDARIES'; md.boundary_smooth = 'PRESERVE_CORNERS'; res = {}
    for k, d in [*shapes.items(), (None, np.zeros_like(base))]:
        o.data.vertices.foreach_set('co', (base + d).ravel()); o.data.update()
        dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg); m = bpy.data.meshes.new_from_object(e, preserve_all_data_layers=True, depsgraph=dg); a = np.empty(len(m.vertices) * 3, np.float32); m.vertices.foreach_get('co', a); res[k] = a.reshape(-1, 3)
        if k: bpy.data.meshes.remove(m)
    o.modifiers.remove(md); o.data = m; b = res.pop(None); return {k: v - b for k, v in res.items()}


def shade(o, tree, inside=None):
    """How much open sky each point sees, for creases that no lamp in the game would find."""
    me = o.data; no = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('normal', no); no = no.reshape(-1, 3); co = coords(o)
    rng = np.random.default_rng(1); d = rng.normal(size=(72, 3)); d /= np.linalg.norm(d, axis=1)[:, None]; ao = np.ones(len(co))
    for i, (p, n) in enumerate(zip(co, no)):
        v = d + n * 1.02; v /= np.linalg.norm(v, axis=1)[:, None]; s = 0
        for q in v:
            h = tree.ray_cast(Vector(p + n * .0012), Vector(q), .22)[3]
            s += 1 if h is None else min(1, h / .22) ** .7
        ao[i] = s / len(v)
    if inside is not None: ao = np.where(inside >= 0, inside, ao)
    at = me.color_attributes.new('ao', 'BYTE_COLOR', 'POINT'); a = np.ones((len(co), 4), np.float32); a[:, :3] = ao[:, None]; at.data.foreach_set('color', a.ravel()); me.color_attributes.active_color = at


def patch(cap, text, rig):
    """A sewn-on patch that follows the crown of the cap."""
    from PIL import ImageDraw, ImageFont
    im = Image.new('RGB', (1024, 576), (240, 233, 214)); d = ImageDraw.Draw(im); f = ImageFont.truetype(os.environ.get('PATCH_FONT', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'), 246)
    for i, w in enumerate(text): d.text((512, 166 + i * 244), w, font=f, fill=(140, 30, 24), anchor='mm')
    a = np.asarray(im, np.float32) / 255; h, w = a.shape[:2]; y, x = np.mgrid[:h, :w]
    # Satin stitch inside the letters, twill in the cloth, and a merrowed edge.
    red = a[..., 0] - a[..., 2] > .2; e = np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y)); rim = e < 34
    a = np.where(rim[..., None], np.array([.50, .10, .08]), a)
    k = np.where(red, .82 + .18 * np.sin(y * 1.1 + np.sin(x * .05) * 2), np.where(rim, .72 + .28 * np.sin((x + y) * .55), .93 + .07 * np.sin((x - y) * .9)))
    a = a * k[..., None] * (1 - .35 * np.exp(-((e - 38) / 7.) ** 2)[..., None]); a = np.dstack([a, np.ones((h, w))])[::-1].astype(np.float32)
    lo, hi = V.bounds([cap]); t = BVHTree.FromPolygons([v.co for v in cap.data.vertices], [list(p.vertices) for p in cap.data.polygons]); X, Z, W, H = 14, 9, .078, .042
    # Sits where the crown rises straight from the brim.
    z0 = os.environ.get('PATCH_Z'); z0 = float(z0) if z0 else hi[2] - .077; vs = []
    for j in range(Z + 1):
        for i in range(X + 1):
            px, z = (i / X - .5) * W, z0 + j / Z * H; q = t.ray_cast(Vector((px, lo[1] - .1, z)), Vector((0, 1, 0)))[0]; vs.append((px, (q.y if q else lo[1]) - .0016, z))
    me = bpy.data.meshes.new('patch'); me.from_pydata(vs, [], [(j * (X + 1) + i, j * (X + 1) + i + 1, (j + 1) * (X + 1) + i + 1, (j + 1) * (X + 1) + i) for j in range(Z) for i in range(X)])
    u = me.uv_layers.new(name='UVMap')
    for l in me.loops: u.data[l.index].uv = ((l.vertex_index % (X + 1)) / X, (l.vertex_index // (X + 1)) / Z)
    o = bpy.data.objects.new('patch', me); bpy.context.scene.collection.objects.link(o); me.materials.append(material('patch', a, rough=.9)); o.vertex_groups.new(name='head').add(list(range(len(vs))), 1, 'REPLACE')
    for p in me.polygons: p.use_smooth = True
    return o


def weather(a, skin):
    """A chaser's face: less studio flush, darker brows, and two days of beard. Painted from where each patch of skin sits on the head."""
    from PIL import ImageDraw, ImageFilter
    r = a[..., :3]; m = r.mean(-1, keepdims=True); a[..., :3] = np.clip(m + (r - m) * np.array([.82, .92, .92]), 0, 1)
    me = skin.data; co = coords(skin); u = uvs(me); S = 512; beard, brow = Image.new('L', (S, S)), Image.new('L', (S, S)); db, dw = ImageDraw.Draw(beard), ImageDraw.Draw(brow); ramp = lambda x, lo, hi: float(np.clip((x - lo) / (hi - lo), 0, 1))
    for p in me.polygons:
        q = [tuple(u[l] * S) for l in p.loop_indices]; q = [(x, S - y) for x, y in q]
        if max(y for _, y in q) > S * .8: continue
        x, y, z = co[list(p.vertices)].mean(0); x = abs(x)
        # Eyes are at 1.686, nose at 1.65, mouth at 1.615, chin at 1.565.
        top = 1.632 + ramp(x, .03, .07) * .035; v = ramp(z, top + .008, top - .008) * ramp(z, 1.525, 1.555) * ramp(y, -.02, -.045); db.polygon(q, fill=int(255 * v))
    beard = np.asarray(beard.filter(ImageFilter.GaussianBlur(5)).resize(a.shape[1::-1], Image.BICUBIC), np.float32)[::-1] / 255
    rng = np.random.default_rng(3); n = rng.random(a.shape[:2]); n = (n + np.roll(n, 1, 0) + np.roll(n, 2, 0)) / 3; dots = np.clip((n - .5) * 5, 0, 1); lum = a[..., :3].mean(-1); red = a[..., 0] - a[..., 1]
    f = beard * (.16 + .5 * dots) * np.clip((.38 - red) * 7, 0, 1) * np.clip(lum * 4 - .6, 0, 1)
    a[..., :3] = a[..., :3] * (1 - f[..., None]) + np.array([.20, .145, .11]) * f[..., None]
    # Brows: whatever is already darker than the skin round it, in the band above the eyes.
    H, W = a.shape[:2]; y0, y1 = int(H * (1 - .272)), int(H * (1 - .235)); lum = Image.fromarray((np.clip(a[..., :3].mean(-1), 0, 1) * 255).astype(np.uint8)); wide = np.asarray(lum.filter(ImageFilter.GaussianBlur(40)), np.float32) / 255; near = np.asarray(lum.filter(ImageFilter.GaussianBlur(2)), np.float32) / 255
    yy, xx = np.mgrid[:H, :W]; band = np.clip(1 - np.abs(yy / H - .755) / .030, 0, 1) ** .5 * np.clip((.115 - np.abs(xx / W - .5)) / .02, 0, 1) * np.clip((np.abs(xx / W - .5) - .018) / .012, 0, 1)
    k = np.clip((wide - near) * 9 + .12, 0, 1) * band * (.55 + .45 * dots); a[..., :3] = a[..., :3] * (1 - .5 * k[..., None]) + np.array([.17, .115, .08]) * .5 * k[..., None]
    return a


def lead(name, c, out):
    rig, o, unit = load(c['body'])
    hrig, ho, hunit = (rig, o, unit) if c['head'] == c['body'] else load(c['head'])
    hu = lambda n: {s: mixed(hunit, m, n) for s, m in SHAPES.items()}
    ball = lambda me: (lambda u: (u[:, 0] > .2) & (u[:, 0] < .33) & (u[:, 1] < .14))(centre_uv(me))
    skin, was = pick(ho, 'skin', lambda me: (mats(me) == 'head') & ~ball(me)); sh = {k: v[was] for k, v in hu(len(ho.data.vertices)).items()}
    eyes, ew = pick(ho, 'eyes', lambda me: (mats(me) == 'head') & ball(me)); eh = {k: v[ew] for k, v in hu(len(ho.data.vertices)).items()}
    suit, _ = pick(o, 'suit', lambda me: mats(me) == 'body')
    parts = [skin, eyes, suit]
    quads(skin); sh = smooth(skin, sh); eh = smooth(eyes, eh)
    quads(suit); smooth(suit, {}); V.decimate(suit, 11000)
    if c.get('cap'):
        crig, co_, _ = load(c['cap'])
        def is_cap(me):
            u = centre_uv(me); return (mats(me) == 'head') & (((u[:, 0] > .2) & (u[:, 1] < .29) & ~((u[:, 0] < .26) & (u[:, 1] > .2))) | ((u[:, 1] > .77) & ((u[:, 0] < .335) | (u[:, 0] > .645))))
        cap, _ = pick(co_, 'cap', is_cap); quads(cap); smooth(cap, {}); parts.append(cap)
        # Hair under the crown is pressed flat so none pokes through.
        t = BVHTree.FromPolygons([v.co for v in cap.data.vertices], [list(p.vertices) for p in cap.data.polygons]); lo, hi = V.bounds([cap]); a = coords(skin); mid = Vector(((lo[0] + hi[0]) / 2, a[:, 1].mean(), lo[2] + .03))
        for i, p in enumerate(a):
            if p[2] < mid.z - .02: continue
            d = Vector(p) - mid; h = t.ray_cast(mid, d.normalized())
            if h[0] is not None and h[3] < d.length + .006: a[i] = mid + d.normalized() * (h[3] - .006)
            elif p[2] > hi[2] - .06 and h[0] is None: a[i] = mid + d * .9
        # Same under the jumper, whose neck is higher than the one this head came with.
        t = BVHTree.FromPolygons([v.co for v in suit.data.vertices], [list(p.vertices) for p in suit.data.polygons])
        for i, p in enumerate(a):
            if p[2] > 1.545: continue
            mid = Vector((0, .03, p[2])); d = Vector(p) - mid; h = t.ray_cast(mid, d.normalized())
            if h[0] is not None and h[3] < d.length + .012: a[i] = mid + d.normalized() * max(.01, h[3] - .012)
        skin.data.vertices.foreach_set('co', a.ravel()); skin.data.update()
        g = arr(tex(c['cap'], 'head', 'color'), (1024, 1024)); l = g[..., :3].mean(-1, keepdims=True); l = l / .62
        g[..., :3] = np.where(l < .22, g[..., :3], np.clip(np.array([.93, .60, .085]) * (.36 + .64 * l), 0, 1))
        cap.data.materials.clear(); cap.data.materials.append(material('cap', g, packed_normal(tex(c['cap'], 'head', 'normal'), None, (1024, 1024)), rough=.9)); parts.append(patch(cap, ('BACK', 'UP'), rig))
    S = 2048 if name == 'weed' else 1024; head = arr(tex(c['head'], 'head', 'color'), (S, S))
    if name == 'weed': head = weather(head, skin)
    m = material('skin', head, packed_normal(tex(c['head'], 'head', 'normal'), tex(c['head'], 'head', 'specular'), (S, S)), rough=.5)
    for q in (skin, eyes): q.data.materials.clear(); q.data.materials.append(m)
    e = arr(tex(c['head'], 'head', 'color').crop((int(2048 * .19), int(2048 * .84), int(2048 * .36), 2048)), (512, 482)); me = eyes.data; u = uvs(me); u = np.stack([(u[:, 0] - .19) / .17, u[:, 1] / .16], 1); me.uv_layers[0].data.foreach_set('uv', u.ravel())
    eyes.data.materials.clear(); eyes.data.materials.append(material('eyes', e, rough=.08))
    b = arr(tex(c['body'], 'body', 'color'), (2048, 2048) if name == 'weed' else (1024, 1024)); suit.data.materials.clear(); suit.data.materials.append(material('suit', b, packed_normal(tex(c['body'], 'body', 'normal'), tex(c['body'], 'body', 'specular'), (1024, 1024)), rough=.85))
    # Shade from everything together, and the mouth darker toward the throat, since the lips are shut while baking.
    vs, fs, n = [], [], 0
    for q in parts:
        vs += [v.co.copy() for v in q.data.vertices]; fs += [[i + n for i in p.vertices] for p in q.data.polygons]; n = len(vs)
    t = BVHTree.FromPolygons(vs, fs); u = uvs(skin.data); li = np.array([l.vertex_index for l in skin.data.loops]); a = coords(skin)
    inm = np.zeros(len(a), bool); inm[li[(u[:, 0] < .225) & (u[:, 1] < .41)]] = 1; y0 = a[inm][:, 1].min() if inm.any() else 0
    ins = np.where(inm, np.clip(1 - (a[:, 1] - y0) / .11, .4, 1), -1.)
    for q in parts: shade(q, t, ins if q is skin else None)
    for q, s in ((skin, sh), (eyes, eh)):
        s = {k: v for k, v in s.items() if np.abs(v).max() > 1e-4}
        if not s: continue
        base = coords(q); q.shape_key_add(name='Basis', from_mix=False)
        for k, v in s.items(): b = q.shape_key_add(name=k, from_mix=False); b.data.foreach_set('co', (base + v).ravel()); b.value = 0
    for q in parts:
        hang(q, rig); q.data.uv_layers[0].name = 'UVMap'
        for g in [g.name for g in q.vertex_groups if g.name not in rig.data.bones]: q.vertex_groups.remove(q.vertex_groups[g])
        for p in q.data.polygons: p.use_smooth = True
    export([rig, *parts], out / f'{name}.glb', export_vertex_color='ACTIVE')


if __name__ == '__main__':
    SRC = Path(sys.argv[1]).resolve(); out = Path(sys.argv[2]).resolve(); out.mkdir(parents=True, exist_ok=True)
    for n in sys.argv[3:] or CAST:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        try: (folk if n.startswith('folk') else lead)(n, CAST[n], out)
        except Exception as e:
            import traceback; traceback.print_exc(); print('FAIL', n, e, flush=True)
