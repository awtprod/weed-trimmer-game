"""Packs Rocketbox motion capture into public/models/clips.bin, for any of the cast to play.

clips.py <rocketbox Assets dir> <out file>
Per frame: hip position, then one world rotation per bone, both in the game's axes. Header is JSON.
"""
import json, struct, sys
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from pathlib import Path
import bpy
import numpy as np
from mathutils import Matrix, Quaternion

sys.path.insert(0, str(Path(__file__).parent))
sys.argv, args = sys.argv[:1], sys.argv[1:]
import people as P

# name: (source, frames per second kept, first and last second or None, whether the ends need blending into a loop)
CLIPS = {
    'runM': ('m_run_neutral', 30, None, 0), 'runF': ('f_run_neutral', 30, None, 0), 'sprintM': ('m_run_fast_01', 30, None, 0), 'sprintF': ('f_run_fast_01', 30, None, 0),
    'walkM': ('m_walk_neutral', 20, None, 0), 'walkF': ('f_walk_neutral', 20, None, 0),
    'nervousM': ('m_idle_nervous_01', 10, (0, 9), 1), 'nervousF': ('f_idle_nervous_01', 10, (0, 9), 1),
    'lookM': ('m_idle_look_around_03', 10, None, .6), 'lookF': ('f_idle_look_around_01', 10, None, .6),
    'waveM': ('m_wave_01', 15, None, .5), 'waveF': ('f_wave_01', 15, None, .5), 'cheerM': ('m_cheer_01', 12, (0, 6), .6), 'cheerF': ('f_cheer_01', 12, (0, 5), .6),
    'talkM': ('m_gestic_talk_excited_01', 12, (0, 8), 1), 'talkF': ('f_gestic_talk_excited_01', 12, (0, 8), 1),
    'callM': ('m_cell_phone_talk_01', 10, (2, 9), 1), 'callF': ('f_cell_phone_talk_01', 10, (2, 9), 1),
    'photoM': ('m_take_picture', 10, None, .6), 'photoF': ('f_take_picture', 10, None, .6),
    'crouch': ('m_crouch_idle', 8, (0, 4), .8), 'point': ('m_gestic_presentation_left_01', 12, None, .6),
    'sit': ('m_sit_chair_idle_nervous_01', 12, (0, 12), 1),
    'strollM': ('m_walk_stroll_01', 20, None, 0), 'strollF': ('f_walk_stroll_01', 20, None, 0), 'staggerM': ('m_walk_drunk', 20, None, 0), 'staggerF': ('f_walk_drunk', 20, None, 0),
    'listenM': ('m_gestic_listen_nervous_01', 10, (0, 8), 1), 'listenF': ('f_gestic_listen_nervous_01', 10, (0, 8), 1), 'waitM': ('m_idle_waiting_01', 10, (0, 9), 1), 'waitF': ('f_idle_waiting_01', 10, (0, 9), 1),
    'textM': ('m_cell_phone_textmessage', 10, (2, 8), 1), 'textF': ('f_cell_phone_textmessage', 10, (2, 8), 1), 'restM': ('m_sit_chair_breathe_01', 8, (0, 5), 1), 'restF': ('f_sit_chair_breathe_01', 8, (0, 5), 1),
    'turnLM': ('m_turn_left_90', 24, None, 0), 'turnRM': ('m_turn_right_90', 24, None, 0), 'turnLF': ('f_turn_left_90', 24, None, 0), 'turnRF': ('f_turn_right_90', 24, None, 0),
}
C = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))
NAMES = list(P.BONES.values())


def read(path):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=str(path))
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); sc = bpy.context.scene
    a, b = rig.animation_data.action.frame_range; fr = range(int(a), int(b) + 1); q = np.zeros((len(fr), len(NAMES), 4), np.float32); p = np.zeros((len(fr), 3), np.float32)
    pb = [rig.pose.bones['Bip01 ' + k] for k in P.BONES]
    for i, f in enumerate(fr):
        sc.frame_set(f); W = rig.matrix_world
        for j, x in enumerate(pb):
            r = (C @ (W @ x.matrix).to_3x3().normalized()).to_quaternion(); q[i, j] = r.x, r.y, r.z, r.w
        t = C @ (W @ pb[0].matrix).to_translation(); p[i] = t
    return p, q, 30


if __name__ == '__main__':
    root, out = Path(args[0]), Path(args[1]); head = dict(bones=NAMES, clips={}, turns={}); P_, Q_ = [], []; at = 0; turns = {}
    # Reading them in is the slow part, so six at a time.
    with ProcessPoolExecutor(6, get_context('fork')) as ex: raw = dict(zip(CLIPS, ex.map(read, [next(root.glob(f'Animations/*/{c[0]}.max.fbx')) for c in CLIPS.values()])))
    for name, (src, fps, cut, blend) in CLIPS.items():
        p, q, rate = raw[name]; a, b = (int(cut[0] * rate), int(cut[1] * rate)) if cut else (0, len(p)); p, q = p[a:b], q[a:b]
        for i in range(1, len(q)): q[i] *= np.where((q[i] * q[i - 1]).sum(-1) < 0, -1, 1)[:, None]
        if blend:
            # The tail fades into the frames before the start, so the loop has no jump.
            n = int(blend * rate); k = np.linspace(0, 1, n, endpoint=False)[:, None]; k = k * k * (3 - 2 * k); L = len(p) - n; s = np.where((q[:n] * q[L:L + n]).sum(-1) < 0, -1, 1)[..., None]
            q[:n] = q[L:L + n] * s * (1 - k[..., None]) + q[:n] * k[..., None]; p[:n] = p[L:L + n] * (1 - k) + p[:n] * k; p, q = p[:L], q[:L]
        if not blend and (1 - abs((q[0] * q[-1]).sum(-1))).max() < 2e-4: p, q = p[:-1], q[:-1]
        # Gaits carry the body forward. Take that out and keep it as the speed to move at, so feet do not skate.
        x = np.arange(len(p)); pace = 0.
        if name[:3] in ('run', 'spr', 'wal', 'str', 'sta'):
            step = np.polyfit(x, p[:, [0, 2]], 1)[0]; p[:, [0, 2]] -= x[:, None] * step; pace = float(step[1] * rate)
        if name[:4] == 'turn':
            # Turning on the spot: how far round the hips have got is taken out and kept, so the game can turn the body by just that much at just that moment.
            f = np.stack([2 * (q[:, 0, 0] * q[:, 0, 2] + q[:, 0, 3] * q[:, 0, 1]), 1 - 2 * (q[:, 0, 0] ** 2 + q[:, 0, 1] ** 2)], -1)  # where the hips' own z points, seen from above
            y = np.unwrap(np.arctan2(f[:, 0], f[:, 1])); y = np.convolve(np.pad(y, 3, 'edge'), np.ones(7) / 7, 'valid'); y -= y[0]
            c, z = np.cos(-y / 2), np.sin(-y / 2); a, b, k, w = [q[..., i].copy() for i in range(4)]; c, z = c[:, None], z[:, None]
            q[..., 0], q[..., 1], q[..., 2], q[..., 3] = c * a + z * k, c * b + z * w, c * k - z * a, c * w - z * b
            mid = np.linspace(p[0, [0, 2]], p[-1, [0, 2]], len(p)); d = p[:, [0, 2]] - mid; p[:, 0] = d[:, 0] * np.cos(y) - d[:, 1] * np.sin(y); p[:, 2] = d[:, 0] * np.sin(y) + d[:, 1] * np.cos(y)
            turns[name] = y
        # In place: the hips stay over the origin on average.
        p[:, [0, 2]] -= p[:, [0, 2]].mean(0)
        m = max(2, round(len(p) / rate * fps)); x = np.arange(m) * len(p) / m; i = x.astype(int); f = (x - i)[:, None]; j = (i + 1) % len(p); s = np.where((q[i] * q[j]).sum(-1) < 0, -1, 1)[..., None]
        p, q = p[i] * (1 - f) + p[j] * f, q[i] * (1 - f[..., None]) + q[j] * s * f[..., None]; q /= np.linalg.norm(q, axis=-1, keepdims=True)
        head['clips'][name] = [at, m, round(m / fps, 3), round(pace, 3)]; at += m
        if name in turns: head['turns'][name] = np.interp(np.linspace(0, len(p) - 1, m), np.arange(len(turns[name])), turns[name]).round(3).tolist()
        P_.append(p); Q_.append(q); print(name, m, 'frames', round(pace, 2), 'm/s', 'hip', p.mean(0).round(3), p[:, 1].min().round(3), flush=True)
    p, q = np.concatenate(P_), np.concatenate(Q_); head['frames'] = at; h = json.dumps(head).encode(); h += b' ' * (-len(h) % 4)
    out.write_bytes(struct.pack('<I', len(h)) + h + (np.clip(p, -4, 4) * 8000).astype('<i2').tobytes() + b'\0' * (-(at * 6) % 4) + (q * 32767).round().astype('<i2').tobytes()); print(at, 'frames', out.stat().st_size // 1024, 'KB')
