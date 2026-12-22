"""Leaf pictures for the trees, from ez-tree (MIT). leaves.py <ez-tree package> <public/tex>. Colour bleeds past the leaf edge so distant leaves have no halo."""
import sys
import numpy as np
from PIL import Image, ImageFilter
S, O = sys.argv[1:3]
W = Image.new('RGBA', (1024, 1024))
for i, n in enumerate(['ash', 'aspen', 'oak', 'pine']):
    im = Image.open(f'{S}/src/lib/assets/leaves/{n}_color.png').convert('RGBA')
    x0, y0, x1, y1 = im.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox()
    im = im.crop((x0, y0, x1, y1)).resize((496, 504), Image.LANCZOS)
    a = np.asarray(im, float); rgb, al = a[..., :3], a[..., 3:] / 255
    if n == 'aspen':  # autumn picture, spring game
        l = rgb.mean(2, keepdims=True); rgb = l * np.array([0.66, 0.92, 0.36]) + 6
    acc, w = rgb * al, al.copy()
    for r in (2, 5, 12, 40):
        f = lambda z: np.asarray(Image.fromarray(np.clip(z, 0, 255).astype('uint8')).filter(ImageFilter.GaussianBlur(r)), float)
        b, bw = f(acc), f(np.repeat(w, 3, 2) * 255) / 255
        fill = b / np.maximum(bw, 1e-3); m = np.clip(1 - w, 0, 1)
        acc, w = acc + fill * m * (bw > 0.02), np.clip(w + m * (bw[..., :1] > 0.02), 0, 1)
    c = np.dstack([np.clip(acc, 0, 255), al[..., 0] * 255]).astype('uint8')
    W.paste(Image.fromarray(c), (i % 2 * 512 + 8, i // 2 * 512 + 4))
W.save(f'{O}/leaves.webp', quality=80, exact=True, method=6)
