// The scripted driver the play tests share: picks the clearer lane, follows the road, does the mission's job. Sets bu.input.poll.
window.drive = (bot = 'good') => {
  const g = bu.game, i = bu.input, R = bu.world.land.roads;
  i.poll = () => {
    Object.assign(i, { back: 1, brake: 0, steer: 0, boost: false, hand: false, anchor: false, glance: false });
    if (bot === 'idle') { i.back = 0; return; }
    // Sees nothing but the arrow on the screen, a quarter of a second late.
    if (bot === 'arrow') { (window.cues ??= []).push(g.hud.cue?.side ?? null); const c = window.cues.at(-16); i.steer = c === 'left' ? -1 : c === 'right' ? 1 : 0; if (g.mission.kind === 'finale' && g.stage) Object.assign(i, { back: 0, brake: 1, anchor: true }); return; }
    const tr = g.truck;
    const f = tr.forward(new bu.THREE.Vector3());
    const m = g.mission;
    const look = 9 + tr.speed * 0.75;
    const s = g.s + m.dir * look;
    const a = R.at(g.road, s);
    let lat = 0;
    const gap = g.tornado.gapTo(tr.p.x, tr.p.z);
    // Pick the clearer lane.
    const lanes = [-g.road.half / 2, g.road.half / 2, 0].map((l) => {
      let c = Math.abs(l - (window.lane ?? 2.4)) * 0.3;
      for (const q of g.traffic.cars) {
        if (!q.on) continue;
        const along = ((q.p.x - tr.p.x) * -f.x + (q.p.z - tr.p.z) * -f.z);
        const r = R.at(g.road, g.s + m.dir * along);
        const ql = -(q.p.x - r.x) * r.tz + (q.p.z - r.z) * r.tx;
        // How much of the road it takes up, for one parked across it.
        const wide = (q.yaw ? (Math.abs(Math.sin(q.yaw)) * q.model.len) / 2 : 1) + 1.55;
        if (along > -3 && along < (q.yaw ? 130 : 85) && Math.abs(ql - l) < wide) c += (q.yaw ? 150 : 90) - along;
      }
      for (const d of g.drops) c -= 0;
      return [c, l];
    }).sort((x, y) => x[0] - y[0]);
    lat = window.lane = lanes[0][1];
    let tx = a.x - a.tz * lat, tz = a.z + a.tx * lat;
    if (m.kind === 'cows' && g.drops[0]) {
      const d = g.drops[0];
      tx = a.x - a.tz * d.lat; tz = a.z + a.tx * d.lat;
    }
    const dx = tx - tr.p.x, dz = tz - tr.p.z;
    const lx = dx * f.z - dz * f.x, d2 = dx * dx + dz * dz;
    let st = (2 * lx * 3.4) / d2 / (0.62 / (1 + tr.speed * 0.066));
    if (m.kind === 'trailer') { st = 0; const ta = g.trailer; const hd = ta.group.rotation.y; const b2 = R.at(g.road, g.s + 24); const e = Math.atan2(ta.pos.x - b2.x, ta.pos.z - b2.z); const want = Math.max(-0.4, Math.min(0.4, -Math.atan2(Math.sin(e - hd), Math.cos(e - hd)) * 1.3 - ta.angle * 0.5)); st = want / 0.36; st = Math.abs(st) < 0.12 ? 0 : bot === 'sloppy' ? Math.sign(st) : st; }
    i.steer = Math.max(-1, Math.min(1, -st));
    if (bot === 'sloppy') { i.steer = Math.abs(i.steer) > 0.22 ? Math.sign(i.steer) : 0; i.back = Math.sin(g.t * 0.7) > -0.8 ? 1 : 0; }
    i.boost = gap < 60 && g.scream > 0.3;
    if (m.kind === 'probes') {
      if (gap < 150) window.want = 1;
      if (g.probes.every((q) => q.done || Math.hypot(q.x - tr.p.x, q.z - tr.p.z) > 60) || 0 && g.probes.length - g.probes.filter((q) => q.done).length < 2) g.action('use');
    }
    if (m.kind === 'finale' && g.stage >= 1) { i.back = 0; i.steer = 0; i.brake = tr.speed > 1 ? 1 : 0; i.anchor = true; if (g.stage === 2) { i.steer = Math.max(-1, Math.min(1, -(g.strain * 3 + g.strainV * 1.6))); if (g.insideT > 14) g.action('use'); } }
  };
};
