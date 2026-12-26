"""Leafy twigs and clumps of grass, built leaf by leaf from photographed leaves (ambientCG, CC0) and photographed flat, for tree and grass cards.
sprays.py <tex/src> <out folder> [name…]   needs bpy, scipy. Writes <name>_c.png (colour, alpha) and <name>_n.png (which way each leaf faces). atlas.py packs them."""
import sys, math, os
import numpy as np, bpy
from PIL import Image
from scipy import ndimage
from mathutils import Vector, Matrix
SRC, OUT, *WANT = sys.argv[1:]
R = np.random.default_rng(7)
os.makedirs(OUT, exist_ok=True)

def sprites(name, blade=False, flip=False):
    """Every leaf in a photo set: four picture corners (foot left, foot right, tip right, tip left), width over length."""
    f = f'{SRC}/{name}/{name}_1K-PNG_'
    a = np.asarray(Image.open(f + 'Opacity.png').convert('L'), float) / 255
    H, W = a.shape
    lab, n = ndimage.label(ndimage.binary_dilation(a > 0.3, iterations=2)); out = []
    for i in range(1, n + 1):
        y, x = np.nonzero((lab == i) & (a > 0.3))
        if len(x) < 0.0025 * W * H: continue
        P = np.stack([x, y], 1).astype(float); c = P.mean(0); w, v = np.linalg.eigh(np.cov((P - c).T)); ax = v[:, 1]
        t = (P - c) @ ax; s = (P - c) @ np.array([-ax[1], ax[0]]); lo, hi = t.min(), t.max(); L = hi - lo
        wid = lambda m: np.ptp(s[m]) if m.sum() > 3 else 0
        foot_lo = ax[1] < 0 if blade else wid(t < lo + 0.16 * L) < wid(t > hi - 0.16 * L)  # the stalk end is the thin one; blades stand foot down
        if flip: foot_lo = not foot_lo
        if not foot_lo: ax = -ax; t = -t; s = -s; lo, hi = t.min(), t.max()
        nx = np.array([-ax[1], ax[0]]); s0, s1 = s.min() - 1.5, s.max() + 1.5
        q = [c + ax * lo + nx * s1, c + ax * lo + nx * s0, c + ax * hi + nx * s0, c + ax * hi + nx * s1]
        out.append(([(p[0] / W, 1 - p[1] / H) for p in q], (s1 - s0) / L, len(x)))
    return f, out

class Build:
    def __init__(s): s.sets = {}; s.stick = ([], [], [])
    def leaf(s, name, k, base, along, face, length, tint, curl=0.25, wide=1.0, seg=3, blade=False, flip=False):
        """One leaf: foot at base, running along, its top side toward face, bending back by curl."""
        if name not in s.sets: f, sp = sprites(name, blade, flip); s.sets[name] = (f, sp, [], [], [], [])
        f, sp, V, F, UV, C = s.sets[name]; q, asp, _ = sp[k % len(sp)]
        along = Vector(along).normalized(); face = Vector(face); face = (face - along * face.dot(along)).normalized(); side = along.cross(face)
        w = length * asp * wide * 0.5; o = len(V); p = Vector(base); d = along.copy(); q = [np.array(z) for z in q]
        for i in range(seg + 1):
            t = i / seg
            V.append(p + side * w + face * w * 0.22); V.append(p - side * w + face * w * 0.22)
            UV.append(q[0] * (1 - t) + q[3] * t); UV.append(q[1] * (1 - t) + q[2] * t); C.append(tint); C.append(tint)
            if i < seg: F.append((o + i * 2, o + i * 2 + 1, o + i * 2 + 3, o + i * 2 + 2)); d = (Matrix.Rotation(-curl / seg, 3, side) @ d); p = p + d * (length / seg)
    def rod(s, pts, r0, r1, col):
        V, F, C = s.stick; n = 5; o = len(V)
        for i, p in enumerate(pts):
            p = Vector(p); a = Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)]); a.normalize(); u = a.cross(Vector((0.3, 0.2, 1))).normalized(); v = a.cross(u); r = r0 + (r1 - r0) * i / (len(pts) - 1)
            for k in range(n): an = k / n * 6.2832; V.append(p + (u * math.cos(an) + v * math.sin(an)) * r); C.append(col)
        for i in range(len(pts) - 1):
            for k in range(n): F.append((o + i * n + k, o + i * n + (k + 1) % n, o + (i + 1) * n + (k + 1) % n, o + (i + 1) * n + k))
    def shoot(s, name, size=512, w=1.0, h=1.0, ao=0.12, dark=0.35):
        bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
        sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = False; sc.cycles.transparent_max_bounces = 64; sc.render.film_transparent = True
        sc.render.resolution_x = sc.render.resolution_y = size; sc.view_settings.view_transform = 'Raw'; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.color_depth = '8'
        sc.cycles.pixel_filter_type = 'BOX'; sc.cycles.filter_width = 1.0
        mats = []
        def obj(V, F, C, UV, img):
            me = bpy.data.meshes.new('m'); me.from_pydata([tuple(v) for v in V], [], F); at = me.color_attributes.new('tint', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', np.array([(*c, 1) for c in C], 'f').ravel())
            if UV: ul = me.uv_layers.new(name='uv'); ul.data.foreach_set('uv', np.array([UV[l.vertex_index] for l in me.loops], 'f').ravel())
            ob = bpy.data.objects.new('o', me); sc.collection.objects.link(ob); m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; N.clear(); L = nt.links
            out = N.new('ShaderNodeOutputMaterial'); em = N.new('ShaderNodeEmission'); mix = N.new('ShaderNodeMixShader'); tr = N.new('ShaderNodeBsdfTransparent'); tint = N.new('ShaderNodeVertexColor'); tint.layer_name = 'tint'
            mul = N.new('ShaderNodeMixRGB'); mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = 1; L.new(tint.outputs[0], mul.inputs[1]); mix.inputs[0].default_value = 1
            if img:
                for part, cs in (('Color', 'Non-Color'), ('Opacity', 'Non-Color')):
                    t = N.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(img + part + '.png'); t.image.colorspace_settings.name = cs; L.new(t.outputs[0], mul.inputs[2] if part == 'Color' else mix.inputs[0])
            else: mul.inputs[2].default_value = (1, 1, 1, 1)
            a = N.new('ShaderNodeAmbientOcclusion'); a.inputs['Distance'].default_value = ao; a.samples = 8; rm = N.new('ShaderNodeMapRange'); rm.inputs['To Min'].default_value = dark; L.new(a.outputs['AO'], rm.inputs[0])
            m2 = N.new('ShaderNodeMixRGB'); m2.blend_type = 'MULTIPLY'; m2.inputs[0].default_value = 1; L.new(mul.outputs[0], m2.inputs[1]); L.new(rm.outputs[0], m2.inputs[2])
            g = N.new('ShaderNodeNewGeometry'); vt = N.new('ShaderNodeVectorMath'); vt.operation = 'MULTIPLY_ADD'; vt.inputs[1].default_value = (0.5, 0.5, 0.5); vt.inputs[2].default_value = (0.5, 0.5, 0.5); L.new(g.outputs['Normal'], vt.inputs[0])
            L.new(tr.outputs[0], mix.inputs[1]); L.new(em.outputs[0], mix.inputs[2]); L.new(mix.outputs[0], out.inputs[0]); mats.append((nt, em, m2, vt)); me.materials.append(m)
        for f, _, V, F, UV, C in s.sets.values(): obj(V, F, C, UV, f)
        if s.stick[0]: obj(*s.stick, None, None)
        cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 1; co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); co.location = (0, 0.5, 5); sc.camera = co
        for ob in sc.collection.objects:
            if ob.type == 'MESH': ob.scale = (1 / w, 1 / h, 1 / w)
        for part in 'cn':
            for nt, em, col, nor in mats: nt.links.new((col if part == 'c' else nor).outputs[0], em.inputs[0])
            sc.render.filepath = f'{OUT}/{name}_{part}.png'; sc.cycles.samples = 48 if part == 'c' else 24; bpy.ops.render.render(write_still=True)
        print(name, sum(len(x[3]) for x in s.sets.values()), 'faces')

def rnd(a, b): return float(R.uniform(a, b))
def tint(v=0.16, hue=0.10, base=(1, 1, 1)):
    k = 1 + rnd(-v, v); h = rnd(-hue, hue); return (base[0] * k * (1 + h), base[1] * k, base[2] * k * (1 - h))
def path(p, d, L, n=6, droop=0.0, wob=0.06):
    p, d = Vector(p), Vector(d).normalized(); out = [p.copy()]
    for _ in range(n): d = (d + Vector((rnd(-wob, wob), rnd(-wob, wob) - droop / n, rnd(-wob, wob)))).normalized(); p = p + d * (L / n); out.append(p.copy())
    return out
def at(pts, t): i = min(int(t * (len(pts) - 1)), len(pts) - 2); f = t * (len(pts) - 1) - i; return pts[i].lerp(pts[i + 1], f), (pts[i + 1] - pts[i]).normalized()

def broad(name, leafset, length, side_n, base, spread=0.9, flip=False, gap=0.05, wide=1.0):
    b = Build(); bark = (0.33, 0.28, 0.22); main = path((0, -0.02, 0), (rnd(-0.1, 0.1), 1, 0), 0.86, 8); b.rod(main, 0.011, 0.003, bark); twigs = [(main, 0.35)]
    for i in range(side_n):
        t = 0.10 + 0.82 * i / side_n; p, d = at(main, t); s = 1 if i % 2 else -1; L = (0.48 - 0.26 * abs(t - 0.35)) * rnd(0.8, 1.15) * (1 - 0.45 * t)
        tw = path(p, (s * spread, 0.62 + 0.3 * t, rnd(-0.55, 0.55)), L, 6, 0.12); b.rod(tw, 0.006, 0.002, bark); twigs.append((tw, 0.0))
        for j in range(3):
            q, e = at(tw, 0.3 + 0.22 * j); s2 = 1 if j % 2 else -1; sub = path(q, (e + Vector((-e.y * s2, e.x * s2, rnd(-0.6, 0.6))) * 0.9), L * rnd(0.3, 0.5), 4, 0.1); b.rod(sub, 0.0035, 0.0015, bark); twigs.append((sub, 0.0))
    for pts, t0 in twigs:
        L = sum((pts[i + 1] - pts[i]).length for i in range(len(pts) - 1)); n = max(3, int(L * (1 - t0) / gap)); k = int(R.integers(0, 99))
        for i in range(n + 1):
            t = t0 + (1 - t0) * i / n; p, d = at(pts, min(t, 0.999)); s = 1 if (i + k) % 2 else -1; end = i == n
            al = d if end else (d * rnd(0.3, 0.9) + Vector((-d.y * s, d.x * s, rnd(-0.4, 0.7))) * rnd(0.6, 1.0)); al.y -= rnd(0, 0.35)
            face = Vector((rnd(-0.75, 0.75), rnd(-0.1, 0.95), 1)); depth = 0.80 + 0.35 * max(-0.6, min(0.6, p.z * 3)); b.leaf(leafset, int(R.integers(0, 99)), p, al, face, length * rnd(0.7, 1.15), tuple(c * depth for c in tint(base=base)), rnd(0.1, 0.8), wide, flip=flip)
    b.shoot(name)

def cedar(name):
    b = Build(); bark = (0.30, 0.22, 0.16); main = path((0, -0.02, 0), (rnd(-0.1, 0.1), 1, 0), 0.8, 8); b.rod(main, 0.011, 0.004, bark)
    for i in range(20):
        t = 0.06 + 0.90 * i / 20; p, d = at(main, t); s = 1 if i % 2 else -1; L = (0.44 - 0.22 * t) * rnd(0.8, 1.15); tw = path(p, (s * 0.85, 0.75, rnd(-0.5, 0.5)), L, 5, 0.05); b.rod(tw, 0.005, 0.002, bark)
        for j in range(9):
            q, e = at(tw, 0.12 + 0.87 * j / 9); s2 = 1 if j % 2 else -1; al = e + Vector((-e.y * s2, e.x * s2, rnd(-0.6, 0.6))) * rnd(0.2, 0.8)
            b.leaf('LeafSet019', int(R.integers(0, 9)), q, al, (rnd(-0.6, 0.6), rnd(-0.2, 0.6), 1), rnd(0.13, 0.24), tint(0.2, 0.12, (0.88, 0.80, 0.42)), rnd(-0.3, 0.5), 0.85)
    b.shoot(name, dark=0.25)

def pine(name):
    """Loblolly: long needles in bundles, in a separate brush at the end of every twig, with bare twig and sky between the brushes. Drawn a little coarse, or it turns to a flat blob at 30 m."""
    global R; R = np.random.default_rng(sum(map(ord, name)))
    b = Build(); bark = (0.17, 0.14, 0.11); main = path((0, -0.02, 0), (rnd(-0.12, 0.12), 1, 0), 0.76, 8, -0.1, 0.1); b.rod(main, 0.011, 0.005, bark); tips = [(main, 1.1)]
    for i in range(9):
        t = 0.08 + 0.78 * (i + rnd(-0.2, 0.2)) / 9; p, d = at(main, max(t, 0.05)); s = 1 if i % 2 else -1
        tw = path(p, (s * rnd(0.85, 1.2), 0.5 + 0.35 * t, rnd(-0.7, 0.7)), (0.43 - 0.22 * t) * rnd(0.8, 1.15), 5, -0.3); b.rod(tw, 0.007, 0.004, bark); tips.append((tw, rnd(0.85, 1.1)))
        if t < 0.55: q, e = at(tw, rnd(0.4, 0.6)); sub = path(q, e + Vector((-e.y * s, e.x * s, 0)) * rnd(0.7, 1.1), rnd(0.10, 0.17), 4, -0.2); b.rod(sub, 0.005, 0.003, bark); tips.append((sub, rnd(0.7, 0.9)))
    V, F, C = b.stick
    for pts, size in tips:
        own = tint(0.16, 0.08, (0.25, 0.35, 0.135)); (tip, d) = at(pts, 0.999)
        for _ in range(int(62 * size)):
            back = rnd(0, 1) ** 1.6 * 0.13 * size; p = tip - d * back; u = Vector((rnd(-1, 1), rnd(-1, 1), rnd(-1, 1))); u = (u - d * u.dot(d)).normalized(); fan = (d * (rnd(0.15, 1.7) if back > 0.02 else rnd(0.5, 3)) + u).normalized(); L = rnd(0.10, 0.155) * size
            for _ in range(3):
                al = (fan + Vector((rnd(-1, 1), rnd(-1, 1), rnd(-1, 1))) * 0.09).normalized(); sd = al.cross(Vector((rnd(-0.5, 0.5), rnd(-0.5, 0.5), 1))).normalized() * 0.0021
                o = len(V); q = p + al * L * 0.55 + Vector((0, -0.003, 0)); e = p + al * L + Vector((0, -0.014, 0)); V += [p - sd, p + sd, q + sd, q - sd, e]
                k = 0.62 + 0.55 * max(0, min(1, 0.5 + 2.2 * al.y * 0.5 + 1.6 * p.z)); c0 = tuple(x * k * rnd(0.86, 1.14) for x in own); C += [c0, c0, c0, c0, tuple(x * 1.25 for x in c0)]; F += [(o, o + 1, o + 2, o + 3), (o + 3, o + 2, o + 4)]
    b.shoot(name, ao=0.05, dark=0.45)

GRASS = (0.92, 1.0, 0.72)
def clump(name, n, h, w, lean, heads=0, head='Foliage002', dry=0.25, wide=1.0, spread=0.36, headlen=(0.55, 0.9), leaves=0, flowers=0, blades=('Foliage006', 'Foliage001')):
    """Grass seen from the side. Colours are kept near one brightness, for the game to tint to the place."""
    b = Build()
    for i in range(n):
        x = float(np.clip(R.normal(0, spread * 0.6), -spread, spread)); a = rnd(-1, 1); L = h * rnd(0.45, 1.0) * (1 - 0.5 * (abs(x) / 0.5) ** 2); z = rnd(-0.12, 0.12)
        nm = blades[0] if R.random() < 0.6 else blades[-1]; old = R.random() < dry; k = 0.75 + 0.35 * (z + 0.12) / 0.24
        c = tuple(q * k for q in (tint(0.15, 0.1, (1.5, 1.05, 1.15)) if old else tint(0.18, 0.14, GRASS)))
        b.leaf(nm, int(R.integers(1, 9)), (x, -0.02, z), (a * lean * (1 - abs(x) / spread * 0.6) + x * 0.35, 1, rnd(-0.3, 0.3)), (rnd(-0.6, 0.6), 0, 1), L, c, rnd(0.0, 1.5) * (1 if R.random() < 0.7 else -1), wide * rnd(0.8, 1.3), 6, blade=True)
    for i in range(heads):
        x = rnd(-spread, spread) * 0.9; b.leaf(head, int(R.integers(0, 9)), (x, -0.01, rnd(-0.02, 0.13)), (rnd(-0.25, 0.25) + x * 0.5, 1, 0), (0, 0, 1), rnd(*headlen), tint(0.12, 0.06, (1.0, 0.93, 0.78)), rnd(-0.5, 0.5), 1.0, 6)
    for i in range(leaves):
        x = rnd(-0.3, 0.3); a = rnd(-1.3, 1.3); b.leaf('LeafSet020', int(R.integers(0, 9)), (x, rnd(0, 0.16), rnd(-0.02, 0.14)), (math.sin(a), math.cos(a) * 0.9 + 0.1, 0.3), (0, 0.4, 1), rnd(0.2, 0.36), tint(0.15, 0.1, (0.85, 1, 0.8)), rnd(0.2, 1.0), 1.1)
    b.shoot(name, ao=0.10, dark=0.30)

def wheat(name):
    b = Build()
    for i in range(64):
        x = rnd(-0.44, 0.44); z = rnd(-0.12, 0.12); k = 0.8 + 0.3 * (z + 0.12) / 0.24; L = rnd(0.60, 0.78); st = path((x, -0.02, z), (rnd(-0.08, 0.08), 1, 0), L, 6, 0, 0.03); b.rod(st, 0.0045, 0.003, tuple(k * q for q in (0.42, 0.36, 0.22)))
        p, d = at(st, 0.99); b.leaf('Foliage004', int(R.integers(0, 10)), p - d * 0.03, d + Vector((rnd(-0.3, 0.3), 0, 0)), (0, 0, 1), rnd(0.20, 0.25), tuple(k * q for q in tint(0.1, 0.05, (1.45, 1.25, 1.0))), rnd(-0.9, 0.9), 1.5, 5)
        for j in range(2): q, e = at(st, rnd(0.1, 0.7)); a = rnd(-1, 1); b.leaf('Foliage006', int(R.integers(1, 9)), q, (a, 0.9, 0), (0, 0, 1), rnd(0.2, 0.34), tuple(k * v for v in tint(0.15, 0.05, (1.7, 1.15, 1.2))), rnd(0.6, 2.2) * (1 if a > 0 else -1), 0.8, 6, blade=True)
    b.shoot(name, ao=0.08, dark=0.3)

def corn(name):
    """One plant, half as wide as it is tall."""
    b = Build()
    for px, pz in ((0.0, 0.05), (rnd(-0.16, -0.1), -0.08), (rnd(0.1, 0.16), -0.06)):
        k = 1.0 if pz > 0 else 0.72; H = rnd(0.84, 0.93); st = path((px, -0.02, pz), (rnd(-0.03, 0.03), 1, 0), H, 8, 0, 0.012); b.rod(st, 0.0065, 0.003, tuple(k * q for q in (0.26, 0.33, 0.13)))
        for i in range(13):
            t = 0.08 + 0.82 * i / 13; p, d = at(st, t); s = 1 if i % 2 else -1; z = rnd(-0.6, 0.6); L = (0.20 + 0.20 * math.sin(3.0 * min(t + 0.1, 1))) * rnd(0.85, 1.1); old = t < 0.25
            b.leaf('Foliage005' if False else 'Foliage001', int(R.integers(0, 8)), p, (s * 0.62, 0.9, z), (-s * 0.5, 0.5, 0.75), L * 1.2, tuple(k * v for v in tint(0.12, 0.08, (1.6, 1.05, 1.0) if old else (0.92, 1.0, 0.75))), rnd(1.5, 2.7), 2.3, 9, blade=True)
        p, d = at(st, 0.99)
        for a in np.linspace(-0.6, 0.6, 7): b.leaf('Foliage002', int(R.integers(0, 9)), p, (a, 1, rnd(-0.3, 0.3)), (0, 0, 1), rnd(0.10, 0.15), tuple(k * v for v in (0.95, 0.85, 0.55)), 0.3 * a, 0.7, 4)
        q, e = at(st, 0.5); s = R.choice([-1, 1]); b.rod([q, q + Vector((s * 0.018, 0.06, 0.012)), q + Vector((s * 0.026, 0.11, 0.012))], 0.014, 0.006, tuple(k * v for v in (0.40, 0.44, 0.18)))
    b.shoot(name, w=0.60, ao=0.10, dark=0.32)

JOBS = {
    'oak1': lambda: broad('oak1', 'LeafSet016', 0.098, 16, (0.52, 0.62, 0.50)), 'oak2': lambda: broad('oak2', 'LeafSet016', 0.09, 18, (0.50, 0.60, 0.46), 1.1),
    'elm1': lambda: broad('elm1', 'LeafSet024', 0.088, 15, (0.86, 0.88, 0.62), gap=0.042), 'elm2': lambda: broad('elm2', 'LeafSet024', 0.082, 17, (0.80, 0.86, 0.60), 1.1, gap=0.042),
    'cot1': lambda: broad('cot1', 'LeafSet004', 0.092, 16, (1.25, 1.15, 1.35), gap=0.043), 'cot2': lambda: broad('cot2', 'LeafSet004', 0.086, 18, (1.2, 1.12, 1.3), 1.05, gap=0.041),
    'shr1': lambda: broad('shr1', 'LeafSet002', 0.13, 14, (0.72, 0.78, 0.66), gap=0.06), 'shr2': lambda: broad('shr2', 'LeafSet002', 0.12, 15, (0.74, 0.78, 0.66), 1.15, gap=0.06),
    'ced1': lambda: cedar('ced1'), 'ced2': lambda: cedar('ced2'), 'pin1': lambda: pine('pin1'), 'pin2': lambda: pine('pin2'),
    'turf1': lambda: clump('turf1', 95, 0.80, 1, 0.55, dry=0.30, spread=0.42, wide=0.55), 'turf2': lambda: clump('turf2', 85, 0.85, 1, 0.65, dry=0.4, spread=0.42, wide=0.5, leaves=5),
    'tall1': lambda: clump('tall1', 80, 0.82, 1, 0.30, heads=9, dry=0.35, spread=0.36, wide=0.45), 'tall2': lambda: clump('tall2', 72, 0.74, 1, 0.35, heads=12, head='Foliage004', dry=0.45, spread=0.38, wide=0.42, headlen=(0.7, 0.95)),
    'whe1': lambda: wheat('whe1'), 'whe2': lambda: wheat('whe2'), 'crn1': lambda: corn('crn1'), 'crn2': lambda: corn('crn2'),
}
for k in WANT or JOBS: JOBS[k]()
