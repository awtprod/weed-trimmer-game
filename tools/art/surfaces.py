"""Packs CC0 photo surfaces from ambientCG into tintable game textures.

surfaces.py <dir of unpacked ambientCG 1K-JPG folders> <public/tex>

Colour is stored as a multiplier around 1 (sqrt(x / 2)), so any surface can take any paint colour. The second image is one
tall grey strip: normal x, normal y, roughness, height. Grey WebP keeps full detail, which colour WebP would smear.
"""
import os, sys
import numpy as np
from PIL import Image, ImageFilter

SRC, OUT = sys.argv[1:3]
# name: (asset, colour kept 0-1, evening out of large blotches 0-1, contrast)
SETS = {
    'clapboard': ('WoodSiding009', 0.15, 0.5, 1.2), 'shingle': ('RoofingTiles003', 0.4, 0.6, 0.8), 'brick': ('Bricks085', 0.9, 0.5, 1.0),
    'steel': ('CorrugatedSteel005', 0.5, 0.5, 0.9), 'barn': ('Planks002', 0.45, 0.4, 1.0), 'concrete': ('Concrete047A', 0.5, 0.5, 1.15),
    'rust': ('Rust009', 0.8, 0.2, 1.0), 'hay': ('ThatchedRoof001A', 0.6, 0.6, 1.5), 'bark': ('Bark014', 0.5, 0.5, 0.9), 'stucco': ('Plaster003', 0.3, 0.6, 1.0),
    'grass': ('Grass004', 0.7, 0.7, 0.9), 'weeds': ('Ground003', 1.0, 0.5, 1.0), 'dirt': ('Ground103', 0.8, 0.6, 1.1), 'gravel': ('Ground110', 0.8, 0.5, 0.8),
    'asphalt': ('Asphalt031', 0.5, 0.8, 1.0), 'soil': ('Ground048', 0.6, 0.6, 0.8),
}

def blur(a, r):
    t = np.tile(a, (3, 3)); h, w = a.shape
    im = Image.fromarray((np.clip(t, 0, 4) * 63).astype('uint8')).filter(ImageFilter.GaussianBlur(r))
    return np.asarray(im, float)[h:2 * h, w:2 * w] / 63

os.makedirs(OUT, exist_ok=True)
total = 0
for name, (a, sat, even, con) in SETS.items():
    p = f'{SRC}/{a}/{a}_1K-JPG_'
    s = np.asarray(Image.open(p + 'Color.jpg').convert('RGB'), float) / 255
    lin = np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)
    m = lin / lin.mean((0, 1))
    g = m @ np.array([0.3, 0.55, 0.15])
    m = g[..., None] + (m - g[..., None]) * sat
    m /= (1 - even + even * blur(g, 70))[..., None]
    m = np.clip(m, 1e-3, 9) ** con
    m /= m.mean()
    Image.fromarray((np.sqrt(np.clip(m / 2, 0, 1)) * 255 + 0.5).astype('uint8')).save(f'{OUT}/{name}.webp', quality=72, method=6)
    n = Image.open(p + 'NormalGL.jpg').convert('RGB').resize((512, 512), Image.LANCZOS)
    r = Image.open(p + 'Roughness.jpg').convert('L').resize((512, 512), Image.LANCZOS)
    d = np.asarray(Image.open(p + 'Displacement.jpg').convert('L').resize((512, 512), Image.LANCZOS), float)
    lo, hi = np.percentile(d, [1, 99]); d = np.clip((d - lo) / max(hi - lo, 1), 0, 1) * 255
    N = np.asarray(n)
    Image.fromarray(np.vstack([N[..., 0], N[..., 1], np.asarray(r), d.astype('uint8')])).save(f'{OUT}/{name}_n.webp', quality=78, method=6)
    k = [os.path.getsize(f'{OUT}/{name}{x}.webp') // 1024 for x in ('', '_n')]; total += sum(k)
    print(name, k, 'normal spread', round(float(N[..., :2].std()), 1), 'rough', round(float(np.asarray(r).mean() / 255), 2))
print('total KB', total)
