"""Packs the twigs and grass from sprays.py into public/tex. atlas.py <spray folder> <public/tex>
twigs.webp / twigs_n.webp: real colours, 4 x 3. blades.webp: 4 x 2, a multiplier around 1 for the game to tint. Colour bleeds past every edge, so distant leaves have no halo."""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
S, O = sys.argv[1:3]
blur = lambda z, r: gaussian_filter(z, (r, r, 0), truncate=3)
def bleed(rgb, al):
    acc, w = rgb * al, al.copy()
    for r in (1.5, 4, 10, 30, 80):
        b, bw = blur(acc, r), blur(w, r); m = np.clip(1 - w, 0, 1) * (bw > 0.004); acc = acc + b / np.maximum(bw, 1e-4) * m; w = np.clip(w + m, 0, 1)
    return acc
def load(n, part): a = np.asarray(Image.open(f'{S}/{n}_{part}.png').convert('RGBA'), float) / 255; return a[..., :3], a[..., 3:]
def pack(names, cols, part, fix=None):
    rows = len(names) // cols; W = np.zeros((rows * 512, cols * 512, 4))
    for i, n in enumerate(names):
        rgb, al = load(n, part); al = load(n, 'c')[1] if part == 'n' else al
        if fix: rgb = fix(rgb, al)
        W[i // cols * 512:(i // cols + 1) * 512, i % cols * 512:(i % cols + 1) * 512] = np.dstack([bleed(rgb, al), al])
    return Image.fromarray((np.clip(W, 0, 1) * 255 + 0.5).astype('uint8'))
T = ['oak1', 'oak2', 'elm1', 'elm2', 'cot1', 'cot2', 'shr1', 'shr2', 'ced1', 'ced2', 'pin1', 'pin2']
G = ['turf1', 'turf2', 'tall1', 'tall2', 'whe1', 'whe2', 'crn1', 'crn2']
def level(rgb, al):
    lin = rgb ** 2.2; m = (lin * al).sum((0, 1)) / al.sum(); g = m.mean(); m = m * 0.75 + g * 0.25
    return np.sqrt(np.clip(lin / m, 0, 2) / 2)
pack(T, 4, 'c').save(f'{O}/twigs.webp', quality=84, exact=True, method=6)
pack(T, 4, 'n').convert('RGB').resize((1024, 768), Image.LANCZOS).save(f'{O}/twigs_n.webp', quality=80, method=6)
pack(G, 4, 'c', level).save(f'{O}/blades.webp', quality=82, exact=True, method=6)
