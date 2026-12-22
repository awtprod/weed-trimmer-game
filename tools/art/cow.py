"""Holstein, scaled and lightened. cow.py <src glb dir> <out dir>"""
import sys
from pathlib import Path
import bpy
import numpy as np
sys.path.insert(0, str(Path(__file__).parent))
import vehicles as V

src, out = Path(sys.argv[1]), Path(sys.argv[2]).resolve()
o = V.join(V.load(src / 'dfa314a5.glb', 2.55, 1), 'cow')
co = np.array([v.co for v in o.data.vertices]); top = co[co[:, 2] > np.percentile(co[:, 2], 98)][:, 1].mean()
if top > 0:  # Head end is the tallest, and it must point along -Y (glTF +Z).
    o = V.join(V.load(src / 'dfa314a5.glb', 2.55, -1), 'cow')
V.decimate(o, 5200)
m = o.data.materials[0]; b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'); im = b.inputs['Base Color'].links[0].from_node.image
n = bpy.data.materials.new('cow'); n.use_nodes = True; t = n.node_tree.nodes.new('ShaderNodeTexImage'); t.image = im; n.node_tree.links.new(t.outputs[0], n.node_tree.nodes['Principled BSDF'].inputs[0]); n.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = .8
o.data.materials.clear(); o.data.materials.append(n)
V.export(out / 'cow.glb', [o])
lo, hi = V.bounds([o]); print('OK cow', len(o.data.polygons), lo.round(2), hi.round(2))
