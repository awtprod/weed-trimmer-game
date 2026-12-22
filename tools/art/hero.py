"""The Denominator: a CC-BY off-roader wearing armour modelled here. hero.py <src glb dir> <out dir>

Everything below is written in the game's body space: +X left, +Y up, +Z nose, road at y = -1.06.
Armour vertex colour: pure red = body paint, pure green = trim paint, anything else is literal. Alpha = occlusion.
"""
import math, sys
from pathlib import Path
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).parent))
import vehicles as V

DROP = 1.06
P, T, D, S, K = (1, 0, 0), (0, 1, 0), (.018, .020, .020), (.10, .105, .10), (.006, .006, .006)
W = lambda x, y, z: Vector((x, -z, y + DROP))
parts = []


def add(name, bm, col, smooth=False):
    me = bpy.data.meshes.new(name); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    c = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER'); c.data.foreach_set('color', np.tile([*col, 1.0], len(me.loops)).astype(np.float32))
    for p in me.polygons: p.use_smooth = smooth
    parts.append(o); return o


def bevel(bm, r, seg=2):
    if r: bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.is_manifold and e.calc_face_angle(0) > .5], offset=r, segments=seg, affect='EDGES', profile=.6, clamp_overlap=True)


def hexa(b, t, col, r=.012):
    """Solid from a bottom ring and a top ring, with worn edges."""
    bm = bmesh.new(); v = [bm.verts.new(W(*p)) for p in (*b, *t)]
    for f in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)): bm.faces.new([v[i] for i in f])
    bevel(bm, r); return add('hexa', bm, col, False)


def box(c, s, col, r=.01, rot=(0, 0, 0)):
    x, y, z = (q / 2 for q in s); M = Matrix.Rotation(rot[1], 3, 'Y') @ Matrix.Rotation(rot[0], 3, 'X') @ Matrix.Rotation(rot[2], 3, 'Z')
    q = lambda *p: tuple(Vector(c) + M @ Vector(p))
    return hexa([q(-x, -y, -z), q(x, -y, -z), q(x, -y, z), q(-x, -y, z)], [q(-x, y, -z), q(x, y, -z), q(x, y, z), q(-x, y, z)], col, r)


def tube(pts, r, col, seg=10, bend=.09):
    """Bent pipe: straight runs with rounded corners."""
    p = [Vector(q) for q in pts]; path = [p[0]]
    for a, b, c in zip(p, p[1:], p[2:]):
        k = min(bend, (b - a).length * .45, (c - b).length * .45); s, e = b + (a - b).normalized() * k, b + (c - b).normalized() * k
        path += [s.lerp(b, t).lerp(b.lerp(e, t), t) for t in (0, .25, .5, .75, 1)]
    path.append(p[-1]); bm = bmesh.new(); rings = []; up = None
    for i, q in enumerate(path):
        d = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        if up is None: up = d.orthogonal().normalized()
        up = (up - d * up.dot(d)).normalized(); n = d.cross(up)
        rings.append([bm.verts.new(W(*(q + (up * math.cos(a) + n * math.sin(a)) * r))) for a in (2 * math.pi * k / seg for k in range(seg))])
    for a, b in zip(rings, rings[1:]):
        for k in range(seg): bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1]); return add('tube', bm, col, True)


def cyl(a, b, r, col, seg=18, r2=None):
    A, B = Vector(a), Vector(b); d = (B - A).normalized(); u = d.orthogonal().normalized(); n = d.cross(u); bm = bmesh.new()
    R = [[bm.verts.new(W(*(c + (u * math.cos(t) + n * math.sin(t)) * q))) for t in (2 * math.pi * k / seg for k in range(seg))] for c, q in ((A, r), (B, r2 or r))]
    for k in range(seg): bm.faces.new((R[0][k], R[0][(k + 1) % seg], R[1][(k + 1) % seg], R[1][k]))
    bm.faces.new(R[0]); bm.faces.new(R[1]); bevel(bm, min(r * .2, .008), 1); return add('cyl', bm, col, False)


def bolts(pts, n):
    n = Vector(n).normalized()
    for p in pts: cyl(p, tuple(Vector(p) + n * .012), .014, S, 6)


class Skin:
    """Ray casts on the truck's own bodywork."""
    def __init__(self, obs):
        vs, fs = [], []
        for o in obs:
            k = len(vs); vs += [Vector((v.co.x, v.co.z - DROP, -v.co.y)) for v in o.data.vertices]; fs += [[k + i for i in p.vertices] for p in o.data.polygons]
        self.t = BVHTree.FromPolygons(vs, fs)

    def at(self, o, d, dflt):
        h = self.t.ray_cast(Vector(o), Vector(d))[0]; return h if h else Vector(dflt)


def plate(skin, axis, sign, u0, u1, v0, v1, col, th=.028, gap=.006, n=(8, 5), cut=.06, limit=None, bolt=True, base=1.05):
    """A steel sheet laid over the bodywork. axis 'x': u = z, v = y. 'z': u = x, v = y. 'y' (hood): u = x, v = z."""
    def pt(u, v):
        if axis == 'x': h = skin.at((sign * 3, v, u), (-sign, 0, 0), (sign * base, v, u)); a = h.x * sign
        elif axis == 'z': h = skin.at((u, v, sign * 4), (0, 0, -sign), (u, v, sign * base)); a = h.z * sign
        else: h = skin.at((u, 3, v), (0, -1, 0), (u, base, v)); a = h.y
        return a
    N, Mv = n; A = np.array([[pt(u0 + (u1 - u0) * i / N, v0 + (v1 - v0) * j / Mv) for i in range(N + 1)] for j in range(Mv + 1)])
    # Sheet metal does not follow panel gaps: fit a gentle quadratic and stand proud of the highest spot.
    U, Vv = np.meshgrid(np.linspace(-1, 1, N + 1), np.linspace(-1, 1, Mv + 1)); X = np.stack([np.ones_like(U), U, Vv, Vv * Vv, U * U], -1).reshape(-1, 5)
    med = np.median(A); ok = np.abs(A - med).ravel() < .13; k = np.linalg.lstsq(X[ok], A.ravel()[ok], rcond=None)[0]; F = (X @ k).reshape(A.shape)
    F += max(0, np.percentile((A - F).ravel()[ok], 92)) + gap
    pos = lambda u, v, a: (sign * a, v, u) if axis == 'x' else (u, v, sign * a) if axis == 'z' else (u, a, v)
    bm = bmesh.new(); g = {}
    def uv(i, j):
        u, v = u0 + (u1 - u0) * i / N, v0 + (v1 - v0) * j / Mv
        # Clipped corners.
        du, dv = min(u - u0, u1 - u), min(v - v0, v1 - v); s = cut - du - dv
        if s > 0: u += (s / 2) * (1 if u - u0 < u1 - u else -1); v += (s / 2) * (1 if v - v0 < v1 - v else -1)
        return u, v
    for L, off in ((0, 0), (1, th)):
        for j in range(Mv + 1):
            for i in range(N + 1): u, v = uv(i, j); g[L, i, j] = bm.verts.new(W(*pos(u, v, F[j, i] + off)))
    for j in range(Mv):
        for i in range(N):
            for L in (0, 1): bm.faces.new([g[L, i, j], g[L, i + 1, j], g[L, i + 1, j + 1], g[L, i, j + 1]])
    for i in range(N):
        for j in (0, Mv): bm.faces.new([g[0, i, j], g[0, i + 1, j], g[1, i + 1, j], g[1, i, j]])
    for j in range(Mv):
        for i in (0, N): bm.faces.new([g[0, i, j], g[0, i, j + 1], g[1, i, j + 1], g[1, i, j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bevel(bm, .007, 1); add('plate', bm, col)
    surf = lambda u, v: (lambda a, b: float(np.dot([1, a, b, b * b, a * a], k)) + float((F - (X @ k).reshape(A.shape))[0, 0]) + th)((u - u0) / (u1 - u0) * 2 - 1, (v - v0) / (v1 - v0) * 2 - 1)
    if bolt:
        m = .045; q = []
        nu, nv = max(2, round((u1 - u0) / .2)), max(2, round((v1 - v0) / .2))
        for i in range(nu + 1):
            for v in (v0 + m, v1 - m): q.append((u0 + m + (u1 - u0 - 2 * m) * i / nu, v))
        for j in range(1, nv):
            for u in (u0 + m, u1 - m): q.append((u, v0 + m + (v1 - v0 - 2 * m) * j / nv))
        q = [(u, v) for u, v in q if min(u - u0, u1 - u) + min(v - v0, v1 - v) > cut + .03]
        bolts([pos(u, v, surf(u, v)) for u, v in q], (sign, 0, 0) if axis == 'x' else (0, 0, sign) if axis == 'z' else (0, 1, 0))
    return lambda u, v, off=0: pos(u, v, surf(u, v) + off)


def armour(skin):
    for s in (-1, 1):
        # Doors, sill to window line.
        plate(skin, 'x', s, .0, .93, -.2, .53, P); plate(skin, 'x', s, -1.02, -.07, -.2, .53, P, cut=.05)
        for z in (.12, -.86):
            box((s * 1.135, .40, z), (.035, .045, .17), D, .01); box((s * 1.12, .40, z), (.02, .075, .22), S, .006)
        # Rear side glass becomes a louvred port.
        f = plate(skin, 'x', s, -2.34, -1.12, .68, 1.14, P, n=(8, 5), cut=.09, base=1.0)
        for i in range(3):
            a, b = Vector(f(-2.1, .79 + i * .11)), Vector(f(-1.36, .79 + i * .11)); c = (a + b) / 2
            box(tuple(c), (.05, .038, (b - a).length), K, .004); box((c.x + s * .018, c.y + .03, c.z), (.055, .014, (b - a).length + .04), P, .004, (0, 0, -s * .5))
        plate(skin, 'x', s, -2.36, -1.12, .53, .66, D, n=(8, 2), cut=.02, base=1.04)
        plate(skin, 'x', s, 1.12, 2.02, .47, .6, D, n=(7, 2), cut=.02, base=1.0)
        # Rock sliders with hazard paint.
        for i in range(10): hexa([(s * 1.0, -.44, -.98 + i * .196), (s * 1.17, -.42, -.98 + i * .196), (s * 1.17, -.42, -.784 + i * .196), (s * 1.0, -.44, -.784 + i * .196)][::s], [(s * 1.0, -.3, -.90 + i * .196), (s * 1.19, -.3, -.90 + i * .196), (s * 1.19, -.3, -.704 + i * .196), (s * 1.0, -.3, -.704 + i * .196)][::s], T if i % 2 else K, .004)
        tube([(s * 1.02, -.5, 1.05), (s * 1.2, -.44, .98), (s * 1.2, -.44, -1.02), (s * 1.02, -.5, -1.1)], .036, D)
        # Outer cage.
        tube([(s * .98, .62, 1.42), (s * 1.06, .78, 1.18), (s * .93, 1.33, .52), (s * .95, 1.36, .3), (s * .95, 1.36, -2.12), (s * 1.0, 1.2, -2.42), (s * 1.09, .5, -2.60), (s * 1.09, -.2, -2.66)], .034, D, 12, .12)
        for z in (-.06, -1.08): tube([(s * .95, 1.36, z), (s * 1.07, 1.02, z), (s * 1.12, .56, z)], .028, D, 10, .1)
        for z in (.3, -.06, -1.08, -2.1): box((s * .95, 1.36, z), (.09, .09, .05), S, .012)
        # Snorkel, stack.
        if s < 0:
            tube([(-1.03, .5, 1.62), (-1.13, .72, 1.34), (-1.05, 1.28, .72), (-1.05, 1.52, .62)], .046, D, 14, .12); cyl((-1.05, 1.5, .60), (-1.05, 1.66, .66), .075, D, 18); cyl((-1.05, 1.55, .66), (-1.05, 1.64, .71), .06, K, 14)
        else:
            tube([(1.16, .1, -2.42), (1.17, .3, -2.42), (1.17, 1.62, -2.42)], .042, (.22, .21, .19), 14); cyl((1.17, .55, -2.42), (1.17, 1.2, -2.42), .066, (.13, .12, .11), 18); cyl((1.17, 1.62, -2.42), (1.17, 1.7, -2.46), .048, (.05, .04, .035), 14)
            for y in (.62, 1.1): box((1.10, y, -2.44), (.1, .035, .06), D, .006)
        # Nose hooks and bull bar.
        tube([(s * .52, -.42, 2.62), (s * .52, .0, 2.90), (s * .50, .56, 2.74), (s * .46, .62, 2.55)], .04, D, 12, .1)
        box((s * .78, -.34, 2.86), (.06, .13, .16), (.35, .02, .012), .02)
    tube([(-1.02, .12, 2.62), (-.9, .14, 2.80), (.9, .14, 2.80), (1.02, .12, 2.62)], .034, D, 12, .1); tube([(-.51, .5, 2.80), (.51, .5, 2.80)], .034, D, 12)
    # Ram nose with a slotted grille guard.
    hexa([(-1.12, -.52, 2.3), (1.12, -.52, 2.3), (.92, -.46, 2.80), (-.92, -.46, 2.80)], [(-1.14, -.1, 2.3), (1.14, -.1, 2.3), (.95, -.16, 2.72), (-.95, -.16, 2.72)], P, .02)
    bolts([(x, -.3, 2.772) for x in np.linspace(-.8, .8, 9)], (0, 0, 1))
    for i in range(5): hexa([(-.56, .05 + i * .085, 2.50 + i * -.012), (.56, .05 + i * .085, 2.50 + i * -.012), (.56, .03 + i * .085, 2.60 - i * .012), (-.56, .03 + i * .085, 2.60 - i * .012)], [(-.56, .065 + i * .085, 2.50 - i * .012), (.56, .065 + i * .085, 2.50 - i * .012), (.56, .085 + i * .085, 2.57 - i * .012), (-.56, .085 + i * .085, 2.57 - i * .012)], P, .003)
    for s in (-1, 1): box((s * .57, .22, 2.54), (.035, .47, .12), P, .008, (-.14, 0, 0))
    cyl((-.3, -.05, 2.80), (.3, -.05, 2.80), .075, (.28, .27, .25), 20); box((-.38, -.05, 2.78), (.14, .2, .2), D, .02); box((.38, -.05, 2.78), (.14, .2, .2), D, .02)
    # Bonnet plate and vents.
    f = plate(skin, 'y', 1, -.62, .62, 1.42, 2.2, P, n=(6, 6), cut=.12, base=.68)
    for i in range(4):
        for s in (-1, 1): a = Vector(f(s * .3, 1.6 + i * .12)); box((a.x, a.y - .002, a.z), (.34, .012, .055), K, .003); box((a.x, a.y + .012, a.z - .022), (.36, .008, .06), P, .003, (-.3, 0, 0))
    # Tailgate plate, window bars.
    plate(skin, 'z', -1, -.86, .80, -.06, .5, P, n=(8, 4), cut=.07, base=2.5)
    for x in np.linspace(-.62, .62, 6): tube([(x, .56, -2.52), (x, .64, -2.545), (x * .97, 1.1, -2.42), (x * .96, 1.2, -2.33)], .013, D, 8, .04)
    for y, z in ((.72, -2.545), (.96, -2.485)): tube([(-.7, y, z), (.7, y, z)], .013, D, 8)
    # Rear ram.
    hexa([(-1.14, -.56, -2.96), (1.14, -.56, -2.96), (1.14, -.56, -2.46), (-1.14, -.56, -2.46)], [(-1.16, -.14, -2.88), (1.16, -.14, -2.88), (1.16, -.14, -2.46), (-1.16, -.14, -2.46)], D, .02)
    for i in range(14):
        x = -1.1 + i * .16; k = lambda y: -2.968 + (y + .56) / .42 * .08
        hexa([(x, -.51, k(-.51) - .006), (x + .08, -.51, k(-.51) - .006), (x + .08, -.51, k(-.51) + .02), (x, -.51, k(-.51) + .02)], [(min(x + .07, 1.1), -.19, k(-.19) - .006), (min(x + .15, 1.12), -.19, k(-.19) - .006), (min(x + .15, 1.12), -.19, k(-.19) + .02), (min(x + .07, 1.1), -.19, k(-.19) + .02)], T, .002)
    box((0, -.36, -3.0), (.1, .1, .16), S, .01)
    # Ladder to the roof.
    for x in (.40, .76): tube([(x, -.08, -2.62), (x, .5, -2.66), (x, 1.14, -2.55), (x, 1.42, -2.36), (x, 1.44, -2.2)], .016, S, 8, .08)
    for i in range(6): y = .06 + i * .22; z = -2.65 if y < .56 else -2.66 + (y - .5) * .19; tube([(.40, y, z), (.76, y, z)], .014, S, 8)
    # Roof armour, rack and gear.
    hexa([(-.86, 1.25, -2.2), (.86, 1.25, -2.2), (.86, 1.23, .62), (-.86, 1.23, .62)], [(-.8, 1.30, -2.12), (.8, 1.30, -2.12), (.8, 1.28, .5), (-.8, 1.28, .5)], P, .015)
    for i in range(8): z = .2 - i * .32; tube([(-.95, 1.37, z), (.95, 1.37, z)], .014, D, 8)
    tube([(-.95, 1.36, .28), (-.7, 1.37, .42), (.7, 1.37, .42), (.95, 1.36, .28)], .026, D, 10)
    def case(c, s, col):
        box(c, s, col, .025); x, y, z = c
        for q in (-.3, .3): box((x + q * s[0], y + .02, z - s[2] / 2 - .008), (.05, .06, .02), K, .004); box((x + q * s[0], y, z), (.035, s[1] + .012, s[2] + .012), tuple(v * .7 for v in col), .004)
        box((x, y + s[1] * .22, z), (s[0] + .012, .014, s[2] + .012), tuple(v * .6 for v in col), .003)
    case((-.42, 1.50, -1.62), (.78, .23, .52), (.055, .075, .05)); case((.45, 1.48, -1.66), (.6, .19, .44), (.42, .33, .2)); case((-.5, 1.47, -1.0), (.5, .17, .4), (.02, .022, .024))
    cyl((.36, 1.47, -1.2), (.78, 1.47, -1.2), .1, (.4, .03, .018), 24); cyl((.36, 1.47, -.95), (.78, 1.47, -.95), .1, (.4, .03, .018), 24)
    for z in (-1.2, -.95):
        for x in (.44, .7): cyl((x - .012, 1.47, z), (x + .012, 1.47, z), .105, K, 24)
    box((0, 1.44, .46), (1.25, .13, .1), D, .02)
    for s in (-1, 1): cyl((s * .72, 1.38, -.16), (s * .72, 1.42, -.16), .07, D, 18)
    # Centre brace on the windscreen.
    tube([(0, .74, 1.28), (0, 1.22, .72)], .02, D, 8)


def main(src, out):
    obs = V.load(src / '5cd3ea8e.glb', 5.12, 1); g = lambda k: [o for o in obs if k in o.name]
    body, glass, salon, frame = (g(k)[0] for k in ('Body', 'Glass', 'Salon', 'Frame')); wheel = g('Wheel_FL')[0]
    for o in g('Wheel'):
        if o is not wheel: bpy.data.objects.remove(o)
    lo, hi = V.bounds([wheel]); hub = Vector((lo + hi) / 2)
    armour(Skin([body, glass]))
    arm = V.join(parts, 'armour')
    # Occlusion for the steel, per corner.
    bpy.context.scene.render.engine = 'CYCLES'; bpy.context.scene.cycles.samples = 24; bpy.context.scene.render.threads_mode = 'FIXED'; bpy.context.scene.render.threads = 6
    me = arm.data; me.materials.clear(); me.materials.append(bpy.data.materials.new('armour'))
    ao = me.color_attributes.new('AO', 'FLOAT_COLOR', 'CORNER'); me.color_attributes.active_color = ao
    w = bpy.data.worlds.new('w'); bpy.context.scene.world = w; w.light_settings.distance = .6
    V.only([arm]); bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    n = len(me.loops); a, c = np.empty(n * 4, np.float32), np.empty(n * 4, np.float32); me.color_attributes['AO'].data.foreach_get('color', a); me.color_attributes['Color'].data.foreach_get('color', c)
    c = c.reshape(-1, 4); c[:, 3] = np.clip(a.reshape(-1, 4)[:, 0] * 1.15, .15, 1); me.color_attributes.remove(me.color_attributes['AO']); me.color_attributes['Color'].data.foreach_set('color', c.ravel()); me.color_attributes.active_color = me.color_attributes['Color']
    print('armour faces', len(me.polygons))
    base, ao, rough, metal = V.bake([body], 2048, None, 16)
    # Yellow paint becomes a tint mask in alpha, with its wear kept as light and dark.
    r, gr, b = base[..., 0], base[..., 1], base[..., 2]; sat = (r - b) / (r + 1e-4); mask = np.clip((sat - .52) * 6, 0, 1) * np.clip((r - .12) * 8, 0, 1) * np.clip((gr / (r + 1e-4) - .3) * 8, 0, 1)
    lum = np.clip(r / np.percentile(r[mask > .9], 70), 0, 1.15); rgb = base * (1 - mask[..., None]) + np.minimum(lum, 1)[..., None] * mask[..., None]
    srgb = lambda x: np.where(x < .0031308, x * 12.92, 1.055 * np.clip(x, 1e-6, 1) ** (1 / 2.4) - .055)
    def tex(name, a, cs):
        im = bpy.data.images.new(name, a.shape[1], a.shape[0], alpha=True); im.colorspace_settings.name = cs; im.alpha_mode = 'CHANNEL_PACKED'; im.pixels.foreach_set(np.clip(a, 0, 1).astype(np.float32).ravel()); im.pack(); return im
    m = V.material('hull', base, ao, rough, metal); t = next(n for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image.name == 'hull_c')
    t.image = tex('hull_c2', np.dstack([srgb(rgb * (.35 + .65 * ao[..., None])), mask]), 'sRGB'); m.node_tree.links.new(t.outputs[1], m.node_tree.nodes['Principled BSDF'].inputs['Alpha'])
    V.finish(body, m); body.name = 'hull'
    m2 = V.material('gear', *V.bake([frame, salon, wheel], 1024, None, 16))
    for o in (frame, salon, wheel): V.finish(o, m2)
    frame.name, salon.name, wheel.name = 'frame', 'cabin', 'wheel'; glass.name = 'glass'
    glass.data.materials.clear(); glass.data.materials.append(V.flat('glass', (.02, .03, .03), .35))
    for o in (body, glass, salon, frame, wheel):
        for a in list(o.data.color_attributes): o.data.color_attributes.remove(a)
    while glass.data.uv_layers: glass.data.uv_layers.remove(glass.data.uv_layers[0])
    wheel.data.transform(Matrix.Translation(-hub))
    for o in (body, glass, salon, frame, arm): o.data.transform(Matrix.Translation((0, 0, -DROP)))
    V.export(out / 'hero.glb', [body, glass, salon, frame, wheel, arm])
    bpy.ops.wm.save_as_mainfile(filepath=str(out / 'hero.blend'))
    print('OK hero', (out / 'hero.glb').stat().st_size / 1e6, 'hub', hub)


main(Path(sys.argv[1]), Path(sys.argv[2]).resolve())
