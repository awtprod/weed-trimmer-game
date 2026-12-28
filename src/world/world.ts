import * as THREE from 'three';
import { pose, settle } from '../render/pose';
import { clamp, hash2, hypot, noise2, Rng, smooth, SpatialHash } from '../core/math';
import { U } from '../storm/shared';
import type { Broken } from './broken';
import { block, type Block } from './clash';
import { Debris, windAt } from './debris';
import { Timber } from './timber';
import { Forest, Grass, Tree } from './flora';
import type { Lit } from './flock';
import * as Kit from './kit';
import * as Marks from './marks';
import * as Country from './country';
import { paletteOf, Place, PlaceId, PLACES } from './places';
import { Field, Land } from './land';
import { BUILDINGS, Panel, panelsOf } from './panels';
import { Builder, Collider, Door, Part, PartField, partMaterial, Prim, Structure } from './parts';
import { HALF, paved, Road, RoadSample } from './roads';
import { BILLBOARDS, SHOPS, Sign, Signs } from './signs';
import { Orbit } from './orbit';
import { kerbAt, Posts } from './posts';
import { Sway } from './sway';
import { Verge } from './verge';
import { Wires } from './wires';
import { buildRiver, buildRoads, TerrainMesh } from './terrain';
import { bakeSurfaces, Surfaces, Tex } from './textures';

/** A place a car stands: its heading, and how far above the ground if on a slab. */
export interface Spot { x: number; z: number; h: number; up: number; /** For a tractor standing in a field: its colours. */ farm?: { paint: string; rim: string; dead: boolean } }
export interface BreakEvent { kind: string; x: number; y: number; z: number; by: 'storm' | 'car'; /** How high it stood, and how far it reached to each side. */ tall?: number; wide?: number; /** Of a pole: whether there was current on its wires, and whether it carried a transformer. */ live?: boolean; can?: boolean }

const _w = new THREE.Vector3();
const _d = new THREE.Vector3();
const _w2 = new THREE.Vector3();
const _q2 = new THREE.Quaternion(), _e2 = new THREE.Euler();
const _o = new THREE.Vector3();
const _e = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _iq = new THREE.Quaternion();
const _brick = new THREE.Color(), _white = new THREE.Color(1, 1, 1);
const AXES = ['x', 'y', 'z'] as const;
/** What lies about in yards until it blows. */
const LITTER: [Prim, number, number, number, Tex, string][] = [
  ['box', 0.46, 0.34, 0.36, Tex.Plain, '#a07c50'], ['box', 0.6, 0.42, 0.4, Tex.Plain, '#a98a62'], ['box', 0.15, 0.03, 1.7, Tex.BarnWood, '#9a8262'], ['box', 0.12, 0.05, 1.1, Tex.BarnWood, '#7c6a50'], ['box', 0.85, 0.02, 1.5, Tex.Corrugated, '#b3b8b5'],
  ['box', 1.15, 0.02, 1.2, Tex.BarnWood, '#b3935f'], ['cyl', 0.56, 0.8, 0.56, Tex.Plain, '#2c557c'], ['cyl', 0.52, 0.7, 0.52, Tex.Plain, '#3b4a3c'], ['box', 0.7, 0.02, 0.45, Tex.Plain, '#d9d6cc'], ['box', 0.9, 0.05, 0.42, Tex.Plain, '#cfd2cd'],
];

/** Drawing size in pixels, for lines that must not get thinner than one. */
/** The whole of Mulch County: ground, roads, everything built on it, and how it comes apart. */
export class World {
  readonly scene = new THREE.Scene();
  /** Where all of this is. */
  place!: Place;
  land!: Land;
  forest!: Forest;
  /** Where the sun's shadow picture is, for the trees that throw one. */
  lit?: Lit;
  debris!: Debris;
  timber!: Timber;
  signs!: Signs;
  structures: Structure[] = [];
  colliders = new SpatialHash<Collider>(24);
  onBreak: (e: BreakEvent) => void = () => {};
  /** An arc on the power lines, see storm/arcs.ts. */
  onArc: Wires['onArc'] = () => {};
  /** Whether one is due, see there. */
  arcDue: Wires['due'] = () => true;
  private field!: PartField;
  private terrain!: TerrainMesh;
  private grass!: Grass;
  private verge!: Verge;
  private orbit: Orbit;
  private readonly surf: Surfaces;
  private readonly mat: THREE.Material;
  /** Everything that belongs to one location, and what the last one left to be thrown away once this one has been drawn. */
  private all = new THREE.Group();
  private old: THREE.Group | null = null;
  private waste: THREE.Texture[] = [];
  private near = new SpatialHash<Structure>(64);
  private treeHash = new SpatialHash<Tree>(48);
  private buildings = new SpatialHash<Structure>(24);
  private seen = new Map<Structure, number>();
  private visit = 0;
  /** Pieces about to drop because what held them up is gone. */
  private falling: { s: Structure; p: Part; t: number }[] = [];
  private signAt = new Map<Structure, Sign>();
  /** The town's name, painted round its water tower for as long as the ball stands. */
  private belt!: { ball: Part; mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> };
  /** Spots off the road where somebody keeps a car. */
  drives: Spot[] = [];
  /** Where tractors stand in the fields. */
  tractors: Spot[] = [];
  /** Where people stand, and their ways to safety. */
  posts!: Posts;
  private occupied = new SpatialHash<{ x: number; z: number; r: number }>(64);
  wires!: Wires;
  /** How far everything built is out of true in the wind. */
  sway!: Sway;
  private wakeT = 0;
  private gustT = 0;
  private litterT = 0;
  private waited = 0;
  /** Share of the grass to draw. */
  lush = 1;
  private oldParts: THREE.InstancedMesh[] = [];
  private swayed: THREE.Texture[] = [];
  destroyed = 0;
  /** Gas station on Highway 9 where the first mission ends, and other named places. */
  places: Record<string, { x: number; z: number }> = {};

  private readonly low: boolean;

  constructor(private renderer: THREE.WebGLRenderer, private grassDensity: number, texSize: number, private detail: number, first: PlaceId = 'mulch') {
    this.low = texSize <= 512;
    this.surf = bakeSurfaces(renderer, texSize);
    this.mat = partMaterial(this.surf, this.low);
    this.orbit = new Orbit(this.surf, detail);
    this.scene.add(this.orbit.group);
    this.load(first);
  }

  /** Builds a location in place of the last one. Takes a second or two. */
  load(id: PlaceId) {
    this.sweep();
    if (this.place) {
      this.old = this.all;
      this.oldParts = this.field.meshes;
      this.waste = [this.land.heightTex, this.land.landTex, this.signs.tex, this.belt.mesh.material.map!];
    }
    this.waited = 0;
    this.place = PLACES[id];
    this.structures = [];
    this.colliders = new SpatialHash<Collider>(24);
    this.near = new SpatialHash<Structure>(64);
    this.treeHash = new SpatialHash<Tree>(48);
    this.buildings = new SpatialHash<Structure>(24);
    this.seen.clear();
    this.falling = [];
    this.torn.clear();
    this.signAt.clear();
    this.occupied = new SpatialHash<{ x: number; z: number; r: number }>(64);
    this.drives = [];
    this.tractors = [];
    this.destroyed = 0;
    this.signs = new Signs();
    this.land = new Land(this.place);
    this.sway = new Sway();
    this.wires = new Wires(this.land, this.sway);
    this.wires.onArc = (...a) => this.onArc(...a);
    this.wires.due = (...a) => this.arcDue(...a);
    this.forest = new Forest(this.detail, this.land.heightTex, this.low);
    this.field = new PartField(this.mat, this.low);
    this.town();
    this.farms();
    this.landmarks();
    this.country();
    this.roadside();
    this.vegetation();
    this.shelters();
    this.posts = new Posts(this);
    this.land.commit();
    this.waste.push(...this.swayed);
    this.swayed = this.sway.build(this.structures);
    this.field.build();
    this.forest.build(this.renderer);
    this.signs.build();
    this.wires.build();
    this.terrain = new TerrainMesh(this.land, this.surf, this.low);
    this.grass = new Grass(this.land, this.grassDensity, this.low);
    this.verge = new Verge(this.land, Math.min(1.4, this.grassDensity));
    this.debris = new Debris(this.land, this.mat);
    this.timber = new Timber(this.land, this.forest, this.surf, { tree: (x, z, r, f) => this.treeHash.query(x, z, r, (t) => t.alive && f(t)), block: (x, z, r, f) => this.blocksNear(x, z, r, f) });
    this.timber.onCrack = (x, y, z, k, leaf) => this.onCrack(x, y, z, k, leaf);
    paletteOf(this.place.pal).forEach((c, i) => U.uPal.value[i].set(...c));
    U.uGrow.value = [...this.place.grow];
    U.uVeg.value.set(...this.place.veg);
    if (this.old) this.scene.remove(this.old);
    this.all = new THREE.Group();
    this.all.add(this.terrain.group, buildRoads(this.land, this.surf, this.low), buildRiver(this.land), this.field.group, this.forest.group, this.signs.mesh, this.belt.mesh, this.grass.group, this.verge.group, this.debris.group, this.timber.group, this.wires.mesh);
    // None of it moves as a whole: pieces are written straight into the batches. Only the ground's rings follow the camera.
    for (const o of this.all.children) if (o !== this.terrain.group) settle(o);
    this.scene.add(this.all);
  }
  /** Frees the last location. Its shaders are the same as this one's, so this waits until they are in use again. */
  sweep() {
    const old = this.old;
    if (!old) return;
    this.old = null;
    for (const t of this.waste) t.dispose();
    this.waste = [];
    const kept = new Set<unknown>([this.mat]);
    const drop = (o: THREE.Object3D) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const q of [m.material, m.customDepthMaterial].flat()) {
        if (!q || kept.has(q)) continue;
        kept.add(q);
        q.dispose();
      }
      if ((m as unknown as THREE.InstancedMesh).isInstancedMesh) (m as unknown as THREE.InstancedMesh).dispose();
    };
    // Batches out of sight are not in the scene, so they are named one by one.
    this.oldParts.forEach(drop);
    this.oldParts = [];
    old.traverse((o) => { if (o.parent) drop(o); });
  }

  get partCount() {
    return this.field.count;
  }

  private addOccupied(x: number, z: number, r: number) {
    this.occupied.add(x, z, { x, z, r }, r);
  }
  private reg(s: Structure, pad = 0) {
    this.structures.push(s);
    this.near.add(s.x, s.z, s);
    // Buildings are met wall by wall. Everything else is one simple shape.
    if (BUILDINGS.has(s.kind)) this.buildings.add(s.x, s.z, s, s.r + 3);
    else for (const c of s.colliders) this.colliders.add(c.x, c.z, c, hypot(c.hx, c.hz));
    if (pad) this.addOccupied(s.x, s.z, pad);
    return s;
  }
  private hang(s: Structure, g: Sign) {
    g.on = s;
    this.signAt.set(s, g);
  }
  private free(x: number, z: number, r: number) {
    if (Math.abs(x) >= HALF - 60 || Math.abs(z) >= HALF - 60) return false;
    let ok = true;
    this.occupied.query(x, z, r, (o) => {
      if (!ok) return;
      const dx = o.x - x, dz = o.z - z, s = o.r + r;
      if (dx * dx + dz * dz <= s * s) ok = false;
    });
    return ok;
  }
  private clearOfRoad(x: number, z: number, r: number) {
    const h = this.land.roads.nearest(x, z, r + 8);
    return !h || h.dist > r + h.road.half;
  }

  private town() {
    const r = new Rng(2024 + this.place.id.length * 13 * (this.place.id === 'mulch' ? 0 : 1)), east = this.place.flip[0];
    const L = this.land;
    const f = this.field;
    const gy = (x: number, z: number) => L.terrain(x, z);
    // Main Street storefronts, shoulder to shoulder.
    for (const side of [-1, 1]) {
      // Half the list on from the other side of the street, so no shop faces its own twin.
      let si = side > 0 ? SHOPS.length / 2 : 0;
      for (const [a, b] of [[-228, -131], [-109, -13], [13, 109], [131, 228]]) {
        let x = a;
        while (x < b - 7) {
          const w = Math.min(b - x, r.range(9, 14));
          const d = r.range(14, 19);
          const cx = x + w / 2;
          const z = side * (12.4 + d / 2);
          const y = gy(cx, side * 14);
          const rot = side > 0 ? Math.PI : 0;
          const s = this.reg(Kit.shop(f, r, cx, y, z, rot, w - 0.15, d), 10);
          const [name, bg, fg] = SHOPS[si++ % SHOPS.length];
          this.hang(s, this.signs.shop(cx, y + 3.95, side * 12.05, rot, name.replace(/Mulch(?! Ado)/, this.place.town), bg, fg, Math.min(w - 1.2, 8)));
          x += w;
        }
      }
    }
    // Nobody puts a bench or a board in front of a shop door: such a thing goes to the nearest free spot beside it.
    const doors = this.structures.flatMap((s) => (s.kind === 'shop' && s.door ? [s.door.way[0]] : []));
    const aside = (x: number, z: number, w: number) => {
      for (let k = 0; k < 24; k++) { const q = x + (k % 2 ? -0.35 : 0.35) * Math.ceil(k / 2); if (!doors.some((d) => d.z * z > 0 && Math.abs(d.x - q) < w + 0.65) && this.clear(q, z, w)) return q; }
      return x;
    };
    // Pavements, lamps, benches and bins.
    for (const side of [-1, 1])
      for (const [a, b] of [[-228, -127], [-113, -8], [8, 113], [127, 228]]) {
        const w = b - a;
        const n = Math.round(w / 8);
        const bd = new Builder(f, 'pavement', (a + b) / 2, gy((a + b) / 2, side * 9), side * 9.05, 0, 60);
        for (let i = 0; i < n; i++) bd.box(-w / 2 + ((i + 0.5) / n) * w, 0.1, 0, w / n - 0.03, 0.22, 7, Tex.Concrete, '#aca79b', { hold: 400 });
        // Kerb face and gutter, down at the level of the road.
        for (let i = 0; i < n; i++) bd.box(-w / 2 + ((i + 0.5) / n) * w, 0.025, -side * 4.0, w / n - 0.02, 0.17, 0.9, Tex.Concrete, '#8f8b82', { hold: 400 });
        for (let i = 0; i < n * 2; i++) bd.box(-w / 2 + ((i + 0.5) / n / 2) * w, 0.1, -side * 3.54, w / n / 2 - 0.015, 0.26, 0.16, Tex.Concrete, '#c1bdb2', { hold: 400 });
        this.reg(bd.st);
        for (let i = 0; i < 3; i++) this.reg(Kit.streetLight(f, a + 14 + i * 34, gy(a + 14 + i * 34, side * 7) + 0.2, side * 6.9, side > 0 ? Math.PI : 0));
        for (const x of [a + 24, a + 60]) { const q = aside(x, side * 11.2, 0.8); this.reg(Kit.bench(f, q, gy(q, side * 10) + 0.2, side * 11.2, side > 0 ? Math.PI : 0)); }
        const top = (x: number, z: number) => gy(x, z) + 0.2;
        for (let x = a + 7, k = 0; x < b - 5; x += 6.4, k++) {
          const cz = side * 6.7, wz = side * 10.9;
          if (k % 3 === 0) {
            this.reg(Kit.planter(f, x, top(x, cz) - 0.02, side * 7.3, 0));
            this.forest.plant(x, top(x, cz) + 0.1, side * 7.3, r.pick([0, 0, 1]), r.range(0.42, 0.58), r.range(0, 6));
          } else this.reg(Kit.meter(f, x, top(x, cz), side * 6.1, side > 0 ? Math.PI : 0));
          if (k % 5 === 2) this.reg(Kit.newsBoxes(f, r, x + 2.4, top(x + 2.4, cz), cz, side > 0 ? Math.PI : 0));
          if (k % 7 === 3) this.reg(Kit.hydrant(f, x + 1.6, top(x, cz), side * 6.2));
          if (r.chance(0.3)) { const q = aside(x + r.range(-1, 1), wz, 0.4); this.reg(Kit.aBoard(f, r, q, top(q, wz), wz, r.range(-0.3, 0.3))); }
        }
        this.reg(Kit.parkedDumpster(f, a + 40, gy(a + 40, side * 38), side * 39, 0));
      }
    for (let x = -250; x <= 250; x += 5) for (const z of [-8, 8]) L.paint(x, z, 6, Field.Yard, 0.9);
    // Houses on the back streets.
    for (const z of [-250, -125, 125, 250])
      for (const side of [-1, 1])
        for (let x = -222; x <= 222; x += 27) {
          if (Math.min(...[-240, -120, 0, 120, 240].map((q) => Math.abs(q - x))) < 15) continue;
          const zz = z + side * 21;
          if (Math.abs(zz) < 62 || !this.free(x, zz, 12) || r.chance(0.1)) continue;
          const y = gy(x, zz);
          const rot = side > 0 ? Math.PI : 0;
          const low = r.chance(0.55);
          this.reg(low ? Kit.ranch(f, r, x, y, zz, rot) : Kit.farmhouse(f, r, x, y, zz, rot), 11);
          const side2 = low ? -4.4 : 7.4, sl = low ? 7.4 : 1.5, h = Math.round(x * 7 + zz * 3) & 7;
          if (h > 1) this.drives.push({ x: x + side2 * Math.cos(rot) + sl * Math.sin(rot), z: zz - side2 * Math.sin(rot) + sl * Math.cos(rot), h: rot + (h & 1 ? Math.PI : 0), up: low ? 0.12 : 0 });
          this.garden(x, zz, rot, low ? [[3.0, 5], [4.0, 5], [5.1, 5], [6.2, 5]] : [[-3.7, 7.5], [-2.5, 7.6], [2.5, 7.6], [3.7, 7.5]], Math.round(x * 31 + zz));
          this.reg(Kit.mailbox(f, r, x + 5, gy(x + 5, z + side * 6), z + side * 5.6, rot));
          if (r.chance(0.5)) this.forest.plant(x + r.range(9, 13), gy(x + 11, zz + side * 6), zz + side * r.range(2, 9), r.pick([0, 0, 1, 2]), r.range(0.6, 1.05), r.range(0, 6));
          if (r.chance(0.4)) this.forest.plant(x - 7, gy(x - 7, z + side * 9), z + side * 9.4, r.pick([0, 2]), r.range(0.5, 0.8), r.range(0, 6));
        }
    this.reg(Kit.church(f, -60, gy(-60, 62), 66, 0), 18);
    const tower = this.reg(Kit.waterTower(f, -182, gy(-182, -62), -62), 10), ball = tower.parts.find((p) => p.prim === 'ball')!;
    this.belt = { ball, mesh: this.signs.belt(this.place.town.toUpperCase(), tower, ball.pos, ball.size.x / 2, ball.size.y / 2) };
    this.reg(Kit.elevator(f, 330, gy(330, 78), 78, 0.05), 34);
    this.reg(Kit.gasStation(f, 306 * east, gy(306 * east, -34), -36, 0), 24);
    this.land.paint(306 * east, -34, 21, Field.Yard, 0.8);
    this.places.gas = { x: 306 * east, z: -30 };
    this.places.town = { x: 0, z: 0 };
    // Trailer park on the west edge.
    for (let i = 0; i < 12; i++) {
      const x = -330 - (i % 3) * 26;
      const z = 60 + Math.floor(i / 3) * 24;
      this.reg(Kit.mobileHome(f, r, x, gy(x, z), z, 0.12), 9);
      this.reg(Kit.propane(f, x + 3, gy(x + 3, z - 5), z - 5, 0));
      this.land.paint(x, z, 13, Field.Yard, 0.35);
    }
    {
      const y = gy(-305, 46), b = new Builder(f, 'sign', -305, y, 46, Math.PI, 2);
      for (const q of [-1.3, 1.3]) b.box(q, 1.1, -0.08, 0.14, 2.5, 0.14, Tex.BarnWood, '#6b4a30', { hold: 42 });
      b.collide(0, 0, 1.5, 0.15, 2.4, 80);
      this.hang(this.reg(b.st), this.signs.highway(-305, y + 1.8, 46, Math.PI, ['Whispering Winds', 'Mobile Estates'], '#7b4a2a', '#ffeec9', 1.3));
    }
  }

  /** Storm cellars beside the houses that have one, and one big one for a trailer park, wherever there is room next to the house. */
  private shelters() {
    const L = this.land, homes = this.structures.filter((s) => s.kind === 'house' || s.kind === 'trailer'), r = new Rng(907);
    const dig = (s: Structure, spots: [number, number][], big = false) => {
      const c = Math.cos(s.rot), n = Math.sin(s.rot);
      for (const [a, b] of spots) {
        const x = s.x + a * c + b * n, z = s.z - a * n + b * c, y = L.terrain(x, z), out = (d: number, q = 0) => [x + n * d + c * q, z + c * d - n * q] as const;
        // Room for it and for whoever runs up to it, on level ground.
        if (![-1.6, 0, 1.6, 3.2, 4.4].every((d) => [-1.1, 1.1].every((q) => { const [u, v] = out(d, q); return this.clear(u, v, 0.75) && Math.abs(L.terrain(u, v) - y) < 0.35 && !this.drives.some((p) => hypot(p.x - u, p.z - v) < 3.2); }))) continue;
        const road = L.roads.nearest(x, z, 14);
        if (road && road.dist < road.road.half + 6) continue;
        this.reg(Kit.cellar(this.field, r, x, y, z, s.rot, big));
        L.paint(x, z, 4.5, Field.Yard, 0.45);
        return true;
      }
      return false;
    };
    for (const s of homes) {
      const far = Math.max(Math.abs(s.x), Math.abs(s.z)) > 400;
      if (s.kind === 'house' ? far || hash2(Math.round(s.x), Math.round(s.z)) < 0.45 : far) dig(s, s.kind === 'house' ? [[-10.6, 2.5], [10.6, 2.5], [-11.8, 6], [11.8, 6], [-9.6, 9.5], [10.2, 10], [0, 13]] : [[-10.5, 2], [10.5, 2], [6, 8.5], [-7, 9], [0, 12]]);
    }
    const park = homes.filter((s) => s.kind === 'trailer' && s.x < -320 && s.x > -400 && s.z > 50 && s.z < 150);
    if (park.length) for (const k of [3, 6, 0, 9]) if (park[k] && dig(park[k], [[14, 6], [15, 2], [14, 9], [17, 6]], true)) break;
  }

  /** Stands a door `k` of the way open. */
  swing(d: Door, k: number) { for (const l of d.leaves) this.field.swing(l, k); }
  /** How high the pavement stands over the ground at a point. */
  kerb(x: number, z: number) { return kerbAt(x, z); }
  /** Whether there is `r` metres of room round a point for somebody to stand: no wall, post, fence or trunk. */
  clear(x: number, z: number, r: number) {
    let ok = true;
    const hit = (c: Collider) => { if (ok && c.on && this.overlap(c, x, z, r)) ok = false; };
    this.lots(x, z, r + 1, (s) => s.colliders.forEach(hit));
    this.colliders.query(x, z, r + 1, hit);
    this.treeHash.query(x, z, r + 1, (t) => { if (ok && hypot(t.x - x, t.z - z) < r + 0.25 + this.forest.size(t.model).trunk * t.s) ok = false; });
    return ok;
  }
  private overlap(c: Collider, x: number, z: number, r: number) {
    const dx = x - c.x, dz = z - c.z;
    if (!c.hz) return hypot(dx, dz) < c.hx + r;
    return Math.abs(dx * c.c - dz * c.s) < c.hx + r && Math.abs(dx * c.s + dz * c.c) < c.hz + r;
  }
  /** Buildings near a point. */
  around(x: number, z: number, r: number) {
    const out: Structure[] = [];
    this.lots(x, z, r, (s) => out.push(s));
    return out;
  }
  /** Moves a person who has walked into something back out of it, by the shortest way. Says whether there was anything. */
  shove(p: THREE.Vector3, r: number) {
    let any = false;
    const push = (c: Collider) => {
      if (!c.on || c.y1 < p.y + 0.25 || !this.overlap(c, p.x, p.z, r)) return;
      any = true;
      const dx = p.x - c.x, dz = p.z - c.z;
      if (!c.hz) { const l = hypot(dx, dz) || 1e-3, k = c.hx + r; p.x = c.x + (dx / l) * k; p.z = c.z + (dz / l) * k; return; }
      let u = dx * c.c - dz * c.s, v = dx * c.s + dz * c.c;
      if (c.hx + r - Math.abs(u) < c.hz + r - Math.abs(v)) u = (Math.sign(u) || 1) * (c.hx + r); else v = (Math.sign(v) || 1) * (c.hz + r);
      p.x = c.x + u * c.c + v * c.s; p.z = c.z - u * c.s + v * c.c;
    };
    this.lots(p.x, p.z, 1, (s) => s.colliders.forEach(push));
    this.colliders.query(p.x, p.z, 1, push);
    this.treeHash.query(p.x, p.z, 1, (t) => {
      const k = r + this.forest.size(t.model).trunk * t.s, dx = p.x - t.x, dz = p.z - t.z, l = hypot(dx, dz);
      if ((!t.alive && !t.stub) || l > k || l < 1e-3) return;
      any = true; p.x = t.x + (dx / l) * k; p.z = t.z + (dz / l) * k;
    });
    return any;
  }

  /** Shrubs along a house, a gap left for the door. */
  private garden(x: number, z: number, rot: number, spots: [number, number][], seed: number) {
    const r = new Rng(seed);
    if (r.chance(0.18)) return;
    const s0 = r.range(0.42, 0.66);
    for (const [lx, lz] of spots) {
      if (r.chance(0.2)) continue;
      const ax = lx + r.range(-0.2, 0.2), az = lz + r.range(-0.15, 0.15);
      const px = x + ax * Math.cos(rot) + az * Math.sin(rot), pz = z - ax * Math.sin(rot) + az * Math.cos(rot);
      this.forest.plant(px, this.land.ground(px, pz) - 0.05, pz, 4, s0 * r.range(0.82, 1.15), r.range(0, 6));
    }
  }

  private farm(x: number, z: number, r: Rng, road: { x: number; z: number }) {
    const L = this.land;
    const f = this.field;
    const y = L.flatten(x, z, 46);
    const face = Math.atan2(road.x - x, road.z - z);
    const at = (lx: number, lz: number) => ({ x: x + lx * Math.cos(face) + lz * Math.sin(face), z: z - lx * Math.sin(face) + lz * Math.cos(face) });
    L.paint(x, z, 50, Field.Yard);
    L.paint(at(12, -8).x, at(12, -8).z, 17, Field.Yard, 0.7);
    this.addOccupied(x, z, 62);
    let p = at(-16, 12);
    this.reg(Kit.farmhouse(f, r, p.x, y, p.z, face));
    L.paint(p.x, p.z, 15, Field.Yard, 0.12);
    for (const [lx, lz, h] of [[-4, 4, 1.35], [5, 0, 0.25]] as const) {
      const q = at(lx, lz);
      this.drives.push({ x: q.x, z: q.z, h: face + h, up: 0 });
    }
    this.garden(p.x, p.z, face, [[-3.8, 7.5], [-2.5, 7.7], [2.5, 7.7], [3.8, 7.5], [6.3, 2.5], [6.3, -1]], Math.round(x * 17 + z));
    p = at(16, -14);
    // Told apart by their outlines: a broken roof or a raised middle, and beside half of them a tall silo. By place, so that nothing else on the map moves.
    const luck = hash2(Math.round(x), Math.round(z) + 7);
    this.reg(Kit.barn(f, r, p.x, y, p.z, face + r.range(-0.1, 0.1), luck < 0.42));
    if ((luck * 10) % 1 < 0.55) { p = at(10.5, -28.6); this.reg(Kit.stave(f, p.x, y, p.z, face + 1.2, 13 + 5 * ((luck * 100) % 1), (luck * 1000) % 1 < 0.35)); }
    const n = r.int(1, 3);
    for (let i = 0; i < n; i++) {
      p = at(29 + (i % 2) * 6.5, -22 + i * 7);
      this.reg(Kit.silo(f, r, p.x, y, p.z));
    }
    if (r.chance(0.7)) {
      p = at(-20, -18);
      this.reg(Kit.shed(f, r, p.x, y, p.z, face));
    }
    if (r.chance(0.75)) {
      p = at(2, -30);
      this.reg(Kit.windmill(f, p.x, y, p.z, r.range(0, 6)));
    }
    p = at(-26, 2);
    this.reg(Kit.propane(f, p.x, y, p.z, face));
    for (let i = 0; i < r.int(3, 8); i++) {
      p = at(r.range(-8, 34), r.range(8, 30));
      this.reg(Kit.hayBale(f, p.x, y, p.z, r.range(0, 6)));
    }
    for (let i = 0; i < 7; i++) {
      p = at(-34 + r.range(-4, 4), -30 + i * 9);
      this.forest.plant(p.x, y, p.z, r.pick([0, 1, 1, 2]), r.range(0.75, 1.25), r.range(0, 6));
    }
    // White fence along the front.
    for (let i = -8; i < 8; i++) {
      if (i === 1 || i === 2) continue;
      p = at(i * 4 + 2, 34);
      this.reg(Kit.fence(f, p.x, L.terrain(p.x, p.z), p.z, face + Math.PI / 2, true));
    }
    // Gravel drive back to the road.
    const D = hypot(road.x - x, road.z - z);
    for (let d = 8; d < D - 2; d += 3) L.paint(x + ((road.x - x) * d) / D, z + ((road.z - z) * d) / D, 4, Field.Yard, 0.9);
  }

  private farms() {
    const r = new Rng(77);
    const roads = this.land.roads.roads.filter((q) => q.kind !== 'street');
    let made = 0;
    for (let i = 0; i < 900 && made < this.place.farms; i++) {
      const road = r.pick(roads);
      const s = r.pick(road.samples);
      const side = r.chance(0.5) ? 1 : -1;
      const off = r.range(66, 92);
      const x = s.x - s.tz * off * side;
      const z = s.z + s.tx * off * side;
      if (Math.max(Math.abs(x), Math.abs(z)) < 470 || !this.free(x, z, 85) || !this.clearOfRoad(x, z, 52)) continue;
      if (this.land.roads.riverAt(x, z, 110).dist < 95) continue;
      this.farm(x, z, r, s);
      if (!made) this.places.farm = { x, z };
      made++;
    }
  }

  /** What you would know the place by: turbines, pumpjacks, sprinklers, windmills, bins. */
  private landmarks() {
    const r = new Rng(611), L = this.land, f = this.field, M = this.place.marks, roads = L.roads.roads.filter((q) => q.kind !== 'street');
    /** Tries for `n` spots between `a` and `b` metres from a road, with `pad` metres clear all round. */
    const spots = (n: number, a: number, b: number, pad: number, put: (x: number, z: number, face: number) => boolean | void) => {
      for (let i = 0, made = 0; i < n * 14 && made < n; i++) {
        const road = r.pick(roads), s = r.pick(road.samples), side = r.chance(0.5) ? 1 : -1, off = road.half + r.range(a, b), x = s.x - s.tz * off * side, z = s.z + s.tx * off * side;
        if (Math.max(Math.abs(x), Math.abs(z)) < 460 || !this.free(x, z, pad) || !this.clearOfRoad(x, z, a * 0.8) || L.roads.riverAt(x, z, 60).dist < 34) continue;
        if (put(x, z, Math.atan2(s.x - x, s.z - z)) !== false) made++;
      }
    };
    const level = (x: number, z: number, d: number) => Math.max(...[[d, 0], [-d, 0], [0, d], [0, -d]].map(([a, b]) => Math.abs(L.terrain(x + a, z + b) - L.terrain(x, z)))) < d * 0.3;
    // Wind farms stand in ragged lines, all facing the same way.
    spots(M.turbine ?? 0, 75, 420, 120, (x, z) => { this.reg(Marks.turbine(f, x, L.terrain(x, z) - 0.3, z, 0.7 + r.range(-0.08, 0.08), r.range(0, 2.09)), 26); });
    spots(M.pump ?? 0, 24, 120, 16, (x, z, face) => {
      if (!level(x, z, 7)) return false;
      const y = L.flatten(x, z, 9);
      L.paint(x, z, 11, Field.Yard, 0.8);
      this.reg(Marks.pumpjack(f, x, y, z, face + r.range(-0.7, 0.7), r.range(-0.24, 0.24), r.pick(['#3f5a4c', '#8a3a24', '#37383a', '#4a5b6b'])), 9);
      if (r.chance(0.3)) this.reg(Marks.battery(f, x + 17, L.terrain(x + 17, z + 5), z + 5, r.range(0, 3)), 10);
      return true;
    });
    spots(M.tank ?? 0, 26, 130, 14, (x, z) => {
      if (!level(x, z, 6)) return false;
      const y = L.flatten(x, z, 8);
      this.reg(Marks.stockTank(f, x, y, z), 6);
      this.reg(Kit.windmill(f, x + 6.5, y, z + 2, r.range(0, 6)), 4);
      return true;
    });
    spots(M.silo ?? 0, 40, 120, 34, (x, z, face) => {
      const n = r.int(3, 5), y = L.flatten(x, z, 24), c = Math.cos(face), s = Math.sin(face);
      L.paint(x, z, 26, Field.Yard, 0.7);
      const tops = Array.from({ length: n }, (_, i) => { const q = (i - (n - 1) / 2) * 7.4, b = this.reg(Kit.silo(f, r, x + c * q, y, z - s * q), 5), lid = b.parts.find((p) => p.prim === 'cone')!; return { x: lid.pos.x, y: lid.pos.y + 0.7, z: lid.pos.z }; });
      this.reg(Kit.leg(f, x - s * 5.2, y, z - c * 5.2, face, tops), 4);
      this.addOccupied(x, z, 30);
    });
    spots(M.cotton ?? 0, 16, 60, 14, (x, z, face) => {
      if (!level(x, z, 7)) return false;
      this.reg(Marks.cotton(f, r, x, (a, b) => L.terrain(a, b), z, face + Math.PI / 2), 9);
      return true;
    });
    // Sprinklers stretch from the middle of a round field to its edge, wherever they were when the power went.
    if (M.pivot) for (let cx = -4, made = 0; cx < 4 && made < M.pivot; cx++) for (let cz = -4; cz < 4; cz++) {
      const [sx, sz] = this.place.size, x = (cx + 0.5) * sx, z = (cz + 0.5) * sz;
      if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 90 || L.fieldAt(x, z).type === Field.Pasture || hypot(x, z) < 560) continue;
      const a = hash2(cx, cz + 5) * 6.28, S = 47;
      for (let i = 0; i < 8; i++) {
        const x0 = x + Math.sin(a) * S * i, z0 = z + Math.cos(a) * S * i, x1 = x0 + Math.sin(a) * S, z1 = z0 + Math.cos(a) * S;
        if (![0, 0.33, 0.66, 1].every((k) => this.clearOfRoad(x0 + (x1 - x0) * k, z0 + (z1 - z0) * k, 9) && this.free(x0 + (x1 - x0) * k, z0 + (z1 - z0) * k, 4))) break;
        this.reg(Marks.pivotSpan(f, x0, L.terrain(x0, z0), z0, a, S, L.terrain(x1, z1), i === 0));
      }
      made++;
    }
  }

  /** The rest of the county: homes, gates, lanes, ponds, machinery, old barns, a big power line. */
  private country() {
    const r = new Rng(1207), L = this.land, f = this.field, P = this.place, X = P.extra, roads = L.roads.roads.filter((q) => q.kind !== 'street');
    const Y = (x: number, z: number) => L.terrain(x, z);
    const flat = (x: number, z: number, d: number, k = 0.16) => [[d, 0], [-d, 0], [0, d], [0, -d]].every(([a, b]) => Math.abs(Y(x + a, z + b) - Y(x, z)) < d * k);
    const spots = (n: number, a: number, b: number, pad: number, put: (x: number, z: number, face: number, s: RoadSample, side: number) => boolean | void) => {
      for (let i = 0, made = 0; i < n * 16 && made < n; i++) {
        const road = r.pick(roads), s = r.pick(road.samples), side = r.chance(0.5) ? 1 : -1, off = road.half + r.range(a, b), x = s.x - s.tz * off * side, z = s.z + s.tx * off * side;
        if (s.bridge || Math.max(Math.abs(x), Math.abs(z)) < 440 || !this.free(x, z, pad) || !this.clearOfRoad(x, z, a * 0.85) || L.roads.riverAt(x, z, 70).dist < 30 + pad) continue;
        if (put(x, z, Math.atan2(s.x - x, s.z - z), s, side) !== false) made++;
      }
    };
    /** A drive over the ditch, with a pipe under it, out to `far` metres from the road's edge. */
    const drive = (s: RoadSample, side: number, far: number) => {
      const at = (o: number) => ({ x: s.x - s.tz * side * (s.road.half + o), z: s.z + s.tx * side * (s.road.half + o) }), p = at(7.5), low = Y(p.x, p.z), top = (Y(at(3).x, at(3).z) + Y(at(14).x, at(14).z)) / 2;
      if (s.road.kind === 'highway' && top - low > 0.3) this.reg(Country.culvert(f, r, p.x, low - 0.08, p.z, Math.atan2(s.tz * side, -s.tx * side) + Math.PI / 2, 3.1));
      if (top > low) L.flatten(p.x, p.z, 2.2, top - 0.08);
      for (let o = 1; o < far; o += 3) { const q = at(o); L.paint(q.x, q.z, 3.4, Field.Yard, 0.85); }
      return at;
    };
    // Houses with a car outside.
    spots(X.homes, 34, 62, 26, (x, z, face, s, side) => {
      if (!flat(x, z, 14)) return false;
      const y = L.flatten(x, z, 19), at = (a: number, b: number) => [x + a * Math.cos(face) + b * Math.sin(face), z - a * Math.sin(face) + b * Math.cos(face)] as const, k = r.next();
      L.paint(x, z, 24, Field.Yard, 0.12);
      drive(s, side, hypot(s.x - x, s.z - z) - s.road.half - 9);
      this.reg(k < 0.42 ? Kit.ranch(f, r, x, y, z, face) : k < 0.72 ? Kit.farmhouse(f, r, x, y, z, face) : Kit.mobileHome(f, r, x, y, z, face), 13);
      const c = at(0.5, 13); L.paint(c[0], c[1], 5, Field.Yard, 0.8);
      this.drives.push({ x: c[0], z: c[1], h: face + r.range(-0.2, 0.2) + (r.chance(0.5) ? Math.PI : 0), up: 0 });
      const p = at(-12, -6); this.reg(Kit.propane(f, p[0], Y(...p), p[1], face + Math.PI / 2));
      if (r.chance(0.6)) { const q = at(13, -10); this.reg(Kit.shed(f, r, q[0], Y(...q), q[1], face), 5); }
      if (r.chance(0.35)) { const q = at(-14, 6); this.reg(Country.trailer(f, r, q[0], Y, q[1], face + r.range(-0.3, 0.3), 'stock'), 4); }
      for (let i = 0; i < 6; i++) { const q = at(r.range(-19, 19), r.chance(0.7) ? r.range(-20, -12) : r.range(9, 18)); if (Math.abs(q[0] - c[0]) + Math.abs(q[1] - c[1]) > 9) this.forest.plant(q[0], Y(...q) - 0.1, q[1], r.pick(P.trees.kinds.filter((v) => v !== 3)), r.range(...P.trees.size), r.range(0, 6)); }
      const m = s.road.half + 2.3, mx = s.x - s.tz * side * m + s.tx * 6, mz = s.z + s.tx * side * m + s.tz * 6;
      this.reg(Kit.mailbox(f, r, mx, Y(mx, mz), mz, Math.atan2(s.tx, s.tz) + (side * Math.PI) / 2));
      this.addOccupied(x, z, 22);
      return true;
    });
    // Ponds the cattle drink from.
    spots(X.ponds, 34, 120, 30, (x, z) => {
      const R = r.range(9, 17);
      if (!flat(x, z, R, 0.1) || L.field(x, z) !== Field.Pasture) return false;
      L.pond(x, z, R);
      this.addOccupied(x, z, R + 3);
      for (let i = r.int(2, 6); i > 0; i--) { const a = r.range(0, 6.28), d = R + r.range(4, 9), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (this.clearOfRoad(px, pz, 7)) this.forest.plant(px, Y(px, pz) - 0.1, pz, r.chance(0.5) ? 4 : r.pick(P.trees.kinds), r.range(...P.trees.size), r.range(0, 6)); }
      return true;
    });
    // Machinery, bales and trailers left where the work stopped.
    spots(X.gear, 15, 85, 9, (x, z, face) => {
      const t = L.field(x, z);
      if (t === Field.Yard || t === Field.Corn || !flat(x, z, 6, 0.2)) return false;
      const y = Y(x, z), h = face + r.range(0, 6), k = r.next();
      const park = (paint: string, rim: string, dead: boolean) => this.tractors.push({ x, z, h, up: dead ? -0.14 : 0, farm: { paint, rim, dead } });
      if (t === Field.Plowed) this.reg(Country.tractor(f, r, x, Y, z, h, r.chance(0.6) ? 'disc' : 'planter', park), 8);
      else if (t === Field.Cut) this.reg(k < 0.4 ? Country.tractor(f, r, x, Y, z, h, 'baler', park) : k < 0.7 ? Country.trailer(f, r, x, Y, z, h, 'hay') : Country.stack(f, r, x, y, z, h), 8);
      else if (t === Field.Wheat) this.reg(Country.trailer(f, r, x, Y, z, h, 'tank'), 6);
      else this.reg(k < 0.2 ? Country.tractor(f, r, x, Y, z, h, 'none', park) : k < 0.42 ? Country.trailer(f, r, x, Y, z, h, 'stock') : k < 0.62 ? Country.stack(f, r, x, y, z, h) : k < 0.84 ? Country.feeder(f, x, y, z, h) : Country.blind(f, x, y, z, h), 8);
      return true;
    });
    spots(X.ruins, 22, 90, 15, (x, z, face) => {
      if (!flat(x, z, 7)) return false;
      this.reg(Country.ruin(f, r, x, L.flatten(x, z, 9), z, face + r.range(-0.8, 0.8)), 12);
      for (let i = 0; i < 4; i++) { const a = r.range(0, 6.28), px = x + Math.cos(a) * 10, pz = z + Math.sin(a) * 10; if (this.clearOfRoad(px, pz, 8)) this.forest.plant(px, Y(px, pz) - 0.1, pz, r.pick([3, 4, 4, ...P.trees.kinds]), r.range(...P.trees.size), r.range(0, 6)); }
      return true;
    });
    const tones = P.pal.rock.map((c) => `#${new THREE.Color(Math.min(1, c[0] * 1.15), Math.min(1, c[1] * 1.15), Math.min(1, c[2] * 1.15)).getHexString()}`);
    spots(X.rocks, 9, 90, 3, (x, z) => { if (L.field(x, z) === Field.Plowed) return false; this.reg(Country.boulders(f, r, x, Y, z, 0.35 + 1.5 * r.next() ** 2.2, tones), 3); return true; });
    spots(4, 60, 240, 34, (x, z) => { if (!flat(x, z, 8, 0.2)) return false; const m = this.reg(Country.mast(f, x, L.flatten(x, z, 10), z, r.range(0, 6)), 9), stays: number[] = [];
      for (const h of [28, 57]) for (let k = 0; k < 3; k++) { const a = k * 2.094, R = 27, gx = Math.sin(a) * R, gz = Math.cos(a) * R; stays.push(0, h, 0, gx, Y(x + gx, z + gz) - m.y, gz); }
      this.wires.string(m, m, false, stays);
      return true;
    });
    // Lanes into the fields: a gate, and a pipe under it for the ditch.
    for (const road of roads) for (let i = 24 + r.int(0, 30); i < road.samples.length - 20; i += r.int(28, 64)) {
      const s = road.samples[i], side = r.chance(0.5) ? 1 : -1, o = road.half + 11, x = s.x - s.tz * o * side, z = s.z + s.tx * o * side;
      if (s.bridge || Math.max(Math.abs(s.x), Math.abs(s.z)) < 330 || !this.free(x, z, 8) || !this.clearOfRoad(x, z, 9) || L.roads.riverAt(x, z, 60).dist < 34) continue;
      const crop = L.field(s.x - s.tz * (o + 14) * side, s.z + s.tx * (o + 14) * side), at = drive(s, side, r.range(20, 60)), face = Math.atan2(s.x - x, s.z - z);
      if (crop === Field.Pasture || r.chance(0.3)) this.reg(Country.gate(f, x, Y(x, z), z, face, r.chance(0.7) ? 0 : r.range(0.9, 1.6), r.pick(['#8f9693', '#8f9693', '#7d2f27', '#35593f'])));
      for (const q of [0, 5, 11]) this.addOccupied(at(11 + q).x, at(11 + q).z, 2.6);
    }
    // Reflector posts down both sides of the highway.
    for (const road of roads) if (road.kind === 'highway') for (let i = 6; i < road.samples.length - 4; i += 14) {
      const s = road.samples[i], side = (i / 14) % 2 < 1 ? 1 : -1, x = s.x - s.tz * (road.half + 1.9) * side, z = s.z + s.tx * (road.half + 1.9) * side;
      if (!s.bridge && s.cross < 0.02 && Math.max(Math.abs(x), Math.abs(z)) > 290 && this.clearOfRoad(x, z, 1.4) && this.free(x, z, 0)) this.reg(Country.marker(f, x, Y(x, z), z, Math.atan2(s.tx, s.tz), side < 0));
    }
    // The big line crosses the county in long straight runs and takes no notice of anything.
    for (const [x0, z0, x1, z1] of [[-2900, 760, 2900, 1240], [-980, -2900, -1500, 2900]]) {
      let prev: Structure | null = null;
      const l = hypot(x1 - x0, z1 - z0), n = Math.round(l / 235), h = Math.atan2(x1 - x0, z1 - z0);
      for (let i = 0; i <= n; i++) {
        let hit: Structure | null = null;
        // Shuffled along until its feet are clear.
        for (const d of [0, 14, -14, 28, -28, 42, -42, 60, -60]) {
          const t = (i / n) * l + d, x = x0 + ((x1 - x0) * t) / l, z = z0 + ((z1 - z0) * t) / l;
          if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 80 || !this.free(x, z, 7) || !this.clearOfRoad(x, z, 12) || L.roads.riverAt(x, z, 60).dist < 26) continue;
          hit = this.reg(Country.pylon(f, x, Y(x, z), z, h), 7);
          break;
        }
        if (prev && hit) this.wires.string(prev, hit, true);
        prev = hit;
      }
    }
    this.edges(r);
  }

  /** Where one field stops and the next starts: hedges, tree lines, wire, or a lane for the tractor. */
  private edges(r: Rng) {
    const L = this.land, f = this.field, P = this.place, [sx, sz] = P.size, [hedge, trees, wire, lane] = P.edges;
    // Only near enough to a road to be seen from it.
    const close = new Set<number>(), C = 48, cell = (x: number, z: number) => Math.floor((x + HALF) / C) * 1000 + Math.floor((z + HALF) / C);
    for (const road of L.roads.roads) if (road.kind !== 'street') for (let i = 0; i < road.samples.length; i += 8) { const s = road.samples[i]; for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) if (a * a + b * b < 27) close.add(cell(s.x + a * C, s.z + b * C)); }
    // The fields are bent out of square, so a point on the grid is found by undoing the bend.
    const real = (wx: number, wz: number) => {
      let x = wx, z = wz;
      if (!P.pivots) for (let i = 0; i < 4; i++) { const a = wx - (noise2(x / 420, z / 420 + 50) - 0.5) * 60, b = wz - (noise2(x / 420 + 80, z / 420) - 0.5) * 60; x = a; z = b; }
      return [x, z] as const;
    };
    const run = (ax: number, az: number, bx: number, bz: number, id: number) => {
      const l = hypot(bx - ax, bz - az), k = hash2(id * 1.7, id * 0.31 + 9), kind = k < hedge ? 0 : k < hedge + trees ? 1 : k < hedge + trees + wire ? 2 : k < hedge + trees + wire + lane ? 3 : 4;
      if (kind === 4) return;
      const step = [3.4, 7.5, 8, 4][kind], tree = r.pick(P.trees.kinds.filter((v) => v !== 3)), old = r.chance(0.4), gap = r.range(0.1, 0.9);
      for (let d = 0; d < l; d += step) {
        const [x, z] = real(ax + ((bx - ax) * d) / l, az + ((bz - az) * d) / l);
        if (!close.has(cell(x, z)) || Math.max(Math.abs(x), Math.abs(z)) < 420 || Math.max(Math.abs(x), Math.abs(z)) > HALF - 80) continue;
        if (!this.free(x, z, 3) || !this.clearOfRoad(x, z, kind === 3 ? 1 : 13) || L.roads.riverAt(x, z, 50).dist < 28) continue;
        const y = L.terrain(x, z);
        if (kind === 0) {
          if (Math.abs(d / l - gap) < 0.03 || r.chance(0.1)) continue;
          this.forest.plant(x + r.range(-0.8, 0.8), y - 0.08, z + r.range(-0.8, 0.8), r.chance(0.07) ? tree : 4, r.chance(0.07) ? r.range(...P.trees.size) : r.range(0.7, 1.5), r.range(0, 6));
        } else if (kind === 1) { if (!r.chance(0.14)) this.forest.plant(x + r.range(-1, 1), y - 0.1, z + r.range(-1, 1), r.chance(0.8) ? tree : r.pick(P.trees.kinds), r.range(...P.trees.size), r.range(0, 6)); if (r.chance(0.4)) this.forest.plant(x + r.range(-3, 3), y - 0.08, z + r.range(-3, 3), 4, r.range(0.5, 1.2), r.range(0, 6)); }
        else if (kind === 2) {
          const [x1, z1] = real(ax + ((bx - ax) * (d + step)) / l, az + ((bz - az) * (d + step)) / l), y1 = L.terrain(x1, z1), len = hypot(x1 - x, z1 - z);
          if (len < 12) this.reg(Country.wire(f, (x + x1) / 2, (y + y1) / 2, (z + z1) / 2, Math.atan2(x1 - x, z1 - z), len, y1 - y, old));
        } else L.paint(x, z, 3.1, Field.Yard, 0.75);
      }
    };
    const n0 = Math.ceil(HALF / sx), m0 = Math.ceil(HALF / sz);
    for (let i = -n0; i <= n0; i++) for (let j = -m0; j <= m0; j++) {
      const h = (i & 1) * 0.5;
      run(i * sx, j * sz, i * sx, (j + 1) * sz, i * 131 + j * 7 + 3000);
      run(i * sx, (j - h) * sz, (i + 1) * sx, (j - h) * sz, i * 97 + j * 13 + 9000);
    }
  }

  private roadside() {
    const r = new Rng(5);
    const L = this.land;
    const f = this.field;
    const speeds = ['65', '55', '70', '45'];
    let bi = 0;
    for (const road of L.roads.roads) {
      if (road.kind === 'street') continue;
      const ss = road.samples;
      const at = (i: number, off: number) => ({ x: ss[i].x - ss[i].tz * off, z: ss[i].z + ss[i].tx * off });
      const heading = (i: number) => Math.atan2(ss[i].tx, ss[i].tz);
      const inTown = (i: number) => Math.max(Math.abs(ss[i].x), Math.abs(ss[i].z)) < 262;
      const clear = (p: { x: number; z: number }, pad: number) => this.clearOfRoad(p.x, p.z, pad) && this.free(p.x, p.z, 0);
      // Power line down one side.
      if (road.kind === 'highway') {
        let prev: Structure | null = null;
        let prevI = 0;
        for (let i = 4; i < ss.length - 4; i += 11) {
          const p = at(i, -(road.half + 7.5));
          if (inTown(i) || !this.clearOfRoad(p.x, p.z, 2.2) || L.roads.riverAt(p.x, p.z).dist < 16) {
            prev = null;
            continue;
          }
          const s = this.reg(Kit.pole(f, p.x, L.terrain(p.x, p.z), p.z, heading(i), r.chance(0.18)));
          if (prev && i - prevI === 11) this.wires.string(prev, s);
          prev = s;
          prevI = i;
        }
      }
      // Fences beside pasture.
      for (let i = 2; i < ss.length - 2; i++) {
        if (inTown(i)) continue;
        for (const side of [-1, 1]) {
          const lay = noise2(i * 0.021 + road.order * 9, side * 5 + 40);
          if (lay < this.place.fence) continue;
          const p = at(i, side * (road.half + 11));
          if (!clear(p, 6) || L.roads.riverAt(p.x, p.z).dist < 22) continue;
          // Where the ground is all limestone, so are half the fences.
          if (this.place.marks.stone && noise2(i * 0.011 + 90, road.order * 5 + side) > 0.45) {
            const q = at(i + 1, side * (road.half + 11)), y = L.terrain(p.x, p.z);
            this.reg(Marks.stoneWall(f, r, (p.x + q.x) / 2, y, (p.z + q.z) / 2, heading(i), L.terrain(q.x, q.z) - y));
          } else this.reg(Kit.fence(f, p.x, L.terrain(p.x, p.z), p.z, heading(i), false));
        }
      }
      // Bridge parapets, and guard rails on sharp bends.
      for (let i = 1; i < ss.length - 1; i++) {
        const c = L.roads.curvature(road, ss[i].s);
        const sharp = Math.abs(c) > 0.0085 && road.kind === 'highway' && !inTown(i);
        if (!ss[i].bridge && !sharp) continue;
        for (const side of [-1, 1]) {
          if (!ss[i].bridge && Math.sign(c) === side) continue;
          const out = side * (road.half + (ss[i].bridge ? 0.55 : 2)), p = at(i, out), q = at(i - 1, out), n = at(i + 1, out), run = hypot(n.x - q.x, n.z - q.z);
          // Each length reaches to the next, whichever side of the bend it is on, and rises and falls with the road.
          const dip = Math.atan2(ss[i + 1].y - ss[i - 1].y, run) * (side > 0 ? 1 : -1);
          this.reg(Kit.guardrail(f, p.x, ss[i].y + (ss[i].bridge ? 0.05 : -0.1), p.z, heading(i) + (side > 0 ? Math.PI : 0), ss[i].bridge, run / 2 + 0.06, dip));
        }
        if (ss[i].bridge) {
          const b = new Builder(f, 'deck', ss[i].x, ss[i].y, ss[i].z, heading(i), 5);
          b.box(0, -0.42, 0, road.half * 2 + 1.6, 0.8, 4.12, Tex.Concrete, '#a39e92', { rx: -Math.atan2(ss[i + 1].y - ss[i - 1].y, hypot(ss[i + 1].x - ss[i - 1].x, ss[i + 1].z - ss[i - 1].z)), hold: 500 });
          if (i % 4 === 0) for (const q of [-1, 1]) b.add('cyl', q * road.half * 0.6, -3.6, 0, 0.9, 6, 0.9, Tex.Concrete, '#a39e92', { hold: 500 });
          this.reg(b.st);
        }
      }
      // Signs.
      for (let i = 20; i < ss.length - 20; i += r.int(62, 110)) {
        if (inTown(i) || ss[i].bridge) continue;
        const side = r.chance(0.5) ? 1 : -1;
        const p = at(i, side * (road.half + 4.6));
        if (!clear(p, 2)) continue;
        const y = L.terrain(p.x, p.z);
        // Faces traffic on its own side, so a truck in reverse mostly sees sign backs.
        const rot = heading(i) + (side > 0 ? Math.PI : 0);
        const b = new Builder(f, 'sign', p.x, y, p.z, rot, 1);
        const cv = Math.abs(L.roads.curvature(road, ss[i].s + side * 60));
        let s: Sign;
        if (road.kind === 'dirt') s = this.signs.diamond(p.x, y + 2.1, p.z, rot, r.pick([['Pavement', 'ends'], ['Cattle'], ['Soft', 'shoulder'], ['Dip'], ['Tornado', 'crossing']]));
        else if (cv > 0.007) s = this.signs.diamond(p.x, y + 2.1, p.z, rot, ['Curve', 'behind you']);
        else {
          const k = r.next();
          s = k < 0.4 ? this.signs.speed(p.x, y + 2.1, p.z, rot, r.pick(speeds)) : k < 0.55 ? this.signs.speed(p.x, y + 2.1, p.z, rot, '65', 'REVERSE LIMIT') : k < 0.8 ? this.signs.highway(p.x, y + 2.1, p.z, rot, [road.name]) : this.signs.highway(p.x, y + 2.1, p.z, rot, r.pick([[this.place.town, '6 miles'], ['Next shelter', '14 miles'], ['Rest area', 'closed'], ['Adopt a highway', 'Earl']]), k < 0.9 ? '#00664b' : '#1d4f8c');
        }
        b.box(0, 1.1, -0.08, 0.09, 2.6, 0.09, Tex.Corrugated, '#9ba09c', { hold: 42 });
        b.collide(0, 0, 0.15, 0, 2.5, 40);
        this.hang(this.reg(b.st), s);
      }
      // Billboards.
      if (road.kind === 'highway')
        for (let i = 70 + r.int(0, 60); i < ss.length - 30; i += r.int(120, 190)) {
          const side = r.chance(0.5) ? 1 : -1;
          const p = at(i, side * (road.half + 21));
          if (inTown(i) || !this.free(p.x, p.z, 12) || !this.clearOfRoad(p.x, p.z, 9) || L.roads.riverAt(p.x, p.z).dist < 40) continue;
          const y = L.terrain(p.x, p.z);
          const back = r.chance(0.5) ? Math.PI : 0;
          const rot = heading(i) + back + (back ? 1 : -1) * side * 0.35;
          const b = new Builder(f, 'billboard', p.x, y, p.z, rot, 6);
          for (const q of [-4, 0, 4]) b.box(q, 2.4, -0.35, 0.24, 9.4, 0.24, Tex.BarnWood, '#77685a', { hold: 50 });
          b.box(0, 3.35, 0.3, 11, 0.1, 0.9, Tex.BarnWood, '#77685a', { hold: 40 });
          for (const q of [3.95, 5.3, 6.7, 8.05]) b.box(0, q, -0.13, 10.7, 0.16, 0.12, Tex.BarnWood, '#6d6154', { hold: 42 }); // what the boards are nailed to
          for (const q of [-3.5, 0, 3.5]) b.box(q, 3.55, 1, 0.3, 0.16, 0.2, Tex.Plain, '#fff2cf', { hold: 36, emis: 0.8 });
          b.collide(0, 0, 4.6, 0.3, 8, 5000);
          this.hang(this.reg(b.st, 12), this.signs.billboard(p.x, y + 6, p.z, rot, (({ big, ...q }) => ({ ...q, big: big.replace('Mulch', this.place.name) }))(BILLBOARDS[bi++ % BILLBOARDS.length])));
        }
      // Mailboxes near farm drives.
      for (let i = 30; i < ss.length - 30; i += r.int(70, 160)) {
        const p = at(i, road.half + 2.3);
        if (!inTown(i) && clear(p, 1) && !ss[i].bridge) this.reg(Kit.mailbox(f, r, p.x, L.terrain(p.x, p.z), p.z, heading(i) + Math.PI / 2));
      }
    }
    // Town limits.
    for (const [x, z, rot] of [[-300, 9, -Math.PI / 2], [345, -9.5, Math.PI / 2]] as const) {
      const y = L.terrain(x, z);
      const b = new Builder(f, 'sign', x, y, z, rot, 2);
      for (const q of [-1.2, 1.2]) b.box(q, 1.2, -0.08, 0.1, 2.8, 0.1, Tex.Corrugated, '#9ba09c', { hold: 42 });
      b.collide(0, 0, 1.4, 0.15, 3, 80);
      this.hang(this.reg(b.st), this.signs.highway(x, y + 2.3, z, rot, [this.place.town, `Population ${this.place.people}`, 'and holding'], '#00664b', '#f4f4ee', 1.5));
    }
  }

  private vegetation() {
    const r = new Rng(31), T = this.place.trees;
    const L = this.land;
    const plant = (x: number, z: number, kind: number, s: number) => {
      if (!this.clearOfRoad(x, z, 6.5) || !this.free(x, z, 4)) return;
      this.forest.plant(x, L.terrain(x, z) - 0.1, z, kind, s, r.range(0, 6.28));
    };
    // Cottonwoods follow the creek.
    for (const v of L.roads.river)
      for (let k = r.chance(T.creek % 1) ? Math.ceil(T.creek) : Math.floor(T.creek); k > 0; k--) {
        const a = r.range(0, 6.28);
        const d = v.w * 1.9 + r.range(3, 24);
        const x = v.x + Math.cos(a) * d;
        const z = v.z + Math.sin(a) * d;
        if (L.roads.riverAt(x, z).dist > v.w * 1.7) plant(x, z, r.pick([1, 1, 0, 3]), r.range(0.7, 1.35));
      }
    // Shelterbelts between fields.
    for (let i = 0; i < T.belts; i++) {
      const x0 = r.range(-HALF + 100, HALF - 100);
      const z0 = r.range(-HALF + 100, HALF - 100);
      if (Math.max(Math.abs(x0), Math.abs(z0)) < 420) continue;
      const along = r.chance(0.5);
      const n = r.int(10, 26);
      const kind = r.pick([2, 0, 1]);
      for (let k = 0; k < n; k++) plant(x0 + (along ? k * 7.5 : r.range(-1.5, 1.5)), z0 + (along ? r.range(-1.5, 1.5) : k * 7.5), r.chance(0.85) ? kind : 3, r.range(0.65, 1.1));
    }
    for (let i = 0; i < T.lone; i++) plant(r.range(-HALF + 60, HALF - 60), r.range(-HALF + 60, HALF - 60), r.pick(T.kinds), r.range(...T.size));
    // Woods, thick near the roads and thinner out where they are only a dark line.
    if (T.woods) for (let x = -HALF + 80; x < HALF - 80; x += 9) for (let z = -HALF + 80; z < HALF - 80; z += 9) {
      const h = hash2(Math.round(x * 3), Math.round(z * 3)), wood = noise2(x / 260 + 14, z / 260 + 71);
      if (h > T.woods * 2 * (wood > 0.36 ? 1 : 0.08) || Math.max(Math.abs(x), Math.abs(z)) < 420) continue;
      const near = L.roads.nearest(x, z, 130);
      if (h > T.woods * (!near ? 0.12 : near.dist < 48 ? 2 : 0.75) * (wood > 0.36 ? 1 : 0.08)) continue;
      if (near && near.dist < near.road.half + 13) continue;
      const jx = x + (hash2(z, x) - 0.5) * 8, jz = z + (hash2(x + 9, z) - 0.5) * 8;
      if (L.field(jx, jz) !== Field.Corn && L.roads.riverAt(jx, jz).dist > 22) plant(jx, jz, T.kinds[Math.floor(hash2(x + 5, z + 5) * T.kinds.length)], T.size[0] + (T.size[1] - T.size[0]) * hash2(x, z + 31));
    }
    // Loose groves near the highways, so the drive always has something to pass.
    for (const road of L.roads.roads)
      if (road.kind !== 'street')
        for (const s of road.samples)
          if (r.chance(T.roadside)) {
            const side = r.chance(0.5) ? 1 : -1;
            const off = r.range(16, 44);
            plant(s.x - s.tz * off * side, s.z + s.tx * off * side, this.place.id === 'mulch' ? r.pick([0, 0, 1, 2, 3]) : r.pick(T.kinds), r.range(...T.size));
          }
    // Scrub: along fence lines and ditches, at the feet of trees, and beside houses.
    for (const t of [...this.forest.trees]) if (t.kind !== 3 && r.chance(0.3)) for (let k = r.int(1, 3); k > 0; k--) {
      const a = r.range(0, 6.28), d = r.range(1.2, 4.5), x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
      if (!this.clearOfRoad(x, z, 5)) continue;
      const big = r.range(0.5, 1.2), turn = r.range(0, 6.28);
      if (!paved(x, z)) this.forest.plant(x, L.terrain(x, z) - 0.05, z, 4, big, turn);
    }
    for (const road of L.roads.roads)
      if (road.kind !== 'street')
        for (const s of road.samples)
          if (r.chance(0.11 * T.brush)) {
            const side = r.chance(0.5) ? 1 : -1, off = road.half + r.range(6, 13), x = s.x - s.tz * off * side, z = s.z + s.tx * off * side;
            if (this.clearOfRoad(x, z, 5) && this.free(x, z, 2)) this.forest.plant(x, L.terrain(x, z) - 0.05, z, 4, r.range(0.35, 1.05), r.range(0, 6.28));
          }
    // Mesquite, sage and yucca out on the open range.
    if (T.brush > 1) for (let i = 0; i < 1500 * (T.brush - 1); i++) {
      const s = r.pick(r.pick(L.roads.roads).samples), a = r.range(0, 6.28), d = 18 + 170 * r.next() ** 1.5, x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
      if (Math.max(Math.abs(x), Math.abs(z)) > 340 && Math.max(Math.abs(x), Math.abs(z)) < HALF - 60 && L.field(x, z) === Field.Pasture && this.clearOfRoad(x, z, 9) && this.free(x, z, 3)) this.forest.plant(x, L.terrain(x, z) - 0.05, z, 4, r.range(0.5, 1.45), r.range(0, 6.28));
    }
    for (const t of this.forest.trees) if (t.kind !== 4) this.treeHash.add(t.x, t.z, t);
    // Bales in cut fields.
    for (let x = -HALF + 80; x < HALF - 80; x += 27)
      for (let z = -HALF + 80; z < HALF - 80; z += 31) {
        if (hash2(x, z) > 0.42 || L.field(x, z) !== Field.Cut || !this.clearOfRoad(x, z, 14) || !this.free(x, z, 3)) continue;
        if (hypot(x, z) > 2700) continue;
        this.reg(Kit.hayBale(this.field, x + hash2(z, x) * 9, L.terrain(x, z), z, hash2(x, z) * 9));
      }
  }

  /** Buildings whose lot reaches a point. */
  private lots(x: number, z: number, r: number, f: (s: Structure) => void) {
    const id = ++this.visit;
    this.buildings.query(x, z, r, (s) => {
      if (this.seen.get(s) === id) return;
      this.seen.set(s, id);
      if (s.alive && hypot(s.x - x, s.z - z) < s.r + r + 4) f(s);
    });
  }
  /** Standing pieces of wall near a point. */
  panelsNear(x: number, z: number, r: number, f: (p: Panel) => void) {
    this.lots(x, z, r, (s) => {
      s.panels ??= panelsOf(s);
      for (const p of s.panels) if (p.part.live && hypot(p.x - x, p.z - z) < r + p.hx + p.hz) f(p);
    });
  }

  /** The last thing found in the way, for debugging. */
  blocker: Part | null = null;
  /** How far along a line you can see before a wall or roof, 0..1. */
  sight(a: THREE.Vector3, b: THREE.Vector3, pad = 0.3) {
    let best = 1;
    const len = a.distanceTo(b);
    this.lots((a.x + b.x) / 2, (a.z + b.z) / 2, len / 2 + 2, (s) => {
      for (const p of s.parts) {
        if (!p.live) continue;
        const { x: sx, y: sy, z: sz } = p.size;
        // Posts and trim flick past too quickly to be worth dodging.
        if (sx + sy + sz - Math.max(sx, sy, sz) - Math.min(sx, sy, sz) < 0.6) continue;
        if (hypot(p.pos.x - a.x, p.pos.z - a.z) > len + Math.max(sx, sy, sz)) continue;
        _iq.copy(p.quat).invert();
        _o.copy(a).sub(p.pos).applyQuaternion(_iq);
        _e.copy(b).sub(a).applyQuaternion(_iq);
        const cut = (grow: number) => {
          let t0 = 0, t1 = 1;
          for (const k of AXES) {
            const h = p.size[k] / 2 + grow;
            if (Math.abs(_e[k]) < 1e-6) {
              if (Math.abs(_o[k]) > h) return 2;
              continue;
            }
            const u = (-h - _o[k]) / _e[k], v = (h - _o[k]) / _e[k];
            t0 = Math.max(t0, Math.min(u, v));
            t1 = Math.min(t1, Math.max(u, v));
          }
          return t0 <= t1 ? t0 : 2;
        };
        // Starting inside the padding only means the truck is touching it, so ask again without.
        let t = cut(pad);
        if (t === 0) t = cut(0);
        if (t > 0 && t < best) {
          best = t;
          this.blocker = p;
        }
      }
    });
    return best;
  }

  /** Knocks one panel out of a building. Whatever was fixed to it goes too, and the roof may follow. */
  breakPanel(k: Panel, vel: THREE.Vector3) {
    const s = k.owner;
    if (!k.part.live) return;
    s.touched = true;
    this.shatter(k.part, vel, k.stuff);
    this.drop(s, k.part);
    for (const p of s.parts) {
      if (!p.live) continue;
      const dx = p.pos.x - k.x, dz = p.pos.z - k.z;
      const lx = Math.abs(dx * k.c - dz * k.s), lz = Math.abs(dx * k.s + dz * k.c);
      if (lx < k.hx + 0.3 && lz < (k.hz || k.hx) + 0.3 && p.pos.y < k.y1 + 0.2 && p.size.x * p.size.y * p.size.z < 1.2) {
        this.shatter(p, vel, k.stuff);
        this.drop(s, p);
      }
    }
    const g = this.signAt.get(s);
    if (g?.alive && hypot(g.x - k.x, g.z - k.z) < 3.4) this.dropSign(s);
    this.sag(s);
    this.torn.add(s);
  }
  private drop(s: Structure, p: Part) {
    this.field.hide(p);
    s.alive--;
  }
  /** Walls come apart the way they were made: brick into bricks and lumps of bricks, siding into boards, glass into shards. */
  private shatter(p: Part, vel: THREE.Vector3, stuff: Panel['stuff']) {
    const w = Math.max(p.size.x, p.size.z), t = Math.min(p.size.x, p.size.z), alongX = p.size.x >= p.size.z, R = Math.random;
    const masonry = p.tex === Tex.Brick, siding = p.tex === Tex.Clapboard, planks = p.tex === Tex.BarnWood && t < 0.3;
    const chunk = masonry ? 0.62 : stuff === 'brick' ? 0.8 : stuff === 'glass' ? 0.7 : 1.25;
    const nx = clamp(Math.round(w / chunk), 1, 5), ny = clamp(Math.round(p.size.y / chunk), 1, 6), cw = w / nx, ch = p.size.y / ny;
    const at = new THREE.Vector3(), size = new THREE.Vector3(), tint = new THREE.Color();
    // u and v are where on the wall, metres; what is thrown there is a wide, h high and d thick.
    const out = (u: number, v: number, a: number, h: number, d: number, tex: Tex, color: THREE.Color, as?: Broken, fast = 1) => {
      at.set(alongX ? u : 0, v, alongX ? 0 : u).applyQuaternion(p.quat).add(p.pos);
      size.set(alongX ? a : d, h, alongX ? d : a);
      // Only the part the truck actually reaches is thrown. The rest just comes down.
      const low = clamp(1.25 - (at.y - this.land.terrain(at.x, at.z) - 1.2) * 0.45, 0.06, 1), k = low * (0.35 + R() * 0.55) * fast;
      _d.set(vel.x * k + (R() - 0.5) * 3.2 * low * fast, low * R() * 2.6 * fast, vel.z * k + (R() - 0.5) * 3.2 * low * fast);
      this.debris.spawn({ ...p, prim: 'box', tex, color, emis: 0, pos: at.clone(), size: size.clone() }, _d, 2 + low * 4 * fast, as);
    };
    if (p.prim !== 'box') return void this.debris.spawn(p, _d.copy(vel).multiplyScalar(0.5), 4);
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const u = ((i + 0.5) / nx - 0.5) * w, v = ((j + 0.5) / ny - 0.5) * p.size.y;
        if (masonry) {
          const shade = () => tint.copy(p.color).lerp(_white, 0.5).multiply(_brick.setRGB(0.5 + R() * 0.16, 0.2 + R() * 0.08, 0.13 + R() * 0.05));
          if (R() < 0.55) out(u, v, 0.66, 0.46, Math.min(t, 0.12), Tex.Stucco, shade(), 'brickwork');
          for (let k = 2 + Math.floor(R() * 3); k > 0; k--) out(u + (R() - 0.5) * cw, v + (R() - 0.5) * ch, 0.2, 0.062, 0.095, Tex.Stucco, shade(), 'brick', 1.25);
        } else if (stuff === 'brick') {
          out(u, v, cw, ch, t, p.tex, p.color, 'slab');
          for (let k = 0; k < 2; k++) { const s = 0.08 + R() * 0.16; out(u + (R() - 0.5) * cw, v + (R() - 0.5) * ch, s, s * 0.8, s * 0.7, p.tex, p.color, 'chunk', 1.25); }
        } else if (stuff === 'glass') {
          tint.setRGB(0.34, 0.44, 0.43);
          for (let k = 0; k < 7; k++) { const s = 0.06 + 0.26 * R() * R(); out(u + (R() - 0.5) * cw, v + (R() - 0.5) * ch, s, s * (0.6 + R() * 0.8), 0.006, Tex.Plain, tint, 'shard', 1.2); }
        } else if (siding || planks) {
          // Boards run along the wall on a house and up it on a barn.
          const n = 3, wide = (siding ? ch : cw) / n;
          for (let k = 0; k < n; k++) {
            const o = ((k + 0.5) / n - 0.5) * (siding ? ch : cw), l = (siding ? cw : ch) * (0.7 + R() * 0.55);
            out(u + (siding ? 0 : o), v + (siding ? o : 0), siding ? l : wide * 0.92, siding ? wide * 0.92 : l, 0.035, p.tex, p.color, 'board');
          }
          if (R() < 0.35) out(u, v, 0.09, ch * 1.1, 0.045, Tex.Plain, tint.setRGB(0.5, 0.38, 0.24), 'board');
        } else out(u, v, cw, ch, t, p.tex, p.color);
      }
  }
  /** Checks what is still held up, and brings down what is not. */
  private sag(s: Structure) {
    const walls = s.panels!.filter((k) => k.bears);
    if (!walls.length) return;
    const up = walls.filter((k) => k.part.live).length / walls.length;
    const low = new Set(s.panels!.map((k) => k.part));
    for (const p of s.parts) {
      if (!p.live || (low.has(p) && up >= 0.5)) continue;
      let all = 0, now = 0;
      for (const k of walls) {
        const w = 1 / (1 + hypot(k.x - p.pos.x, k.z - p.pos.z));
        all += w;
        if (k.part.live) now += w;
      }
      if (up < 0.5 || now / all < 0.62) {
        if (this.falling.some((f) => f.p === p)) continue;
        this.falling.push({ s, p, t: 0.12 + Math.random() * (up < 0.5 ? 0.9 : 0.5) + Math.max(0, p.pos.y - s.y - 3) * 0.04 });
      }
    }
    if (up < 0.5 && s.colliders.some((c) => c.on)) this.finish(s, 'car');
  }
  /** For every piece of a building those it touches, and whether it stands by itself. */
  private readonly joints = new WeakMap<Structure, { next: number[][]; stands: boolean[] }>();
  /** Buildings that have lost something, to be gone over one or two at a time. */
  private readonly torn = new Set<Structure>();
  /** Lets go of whatever was held up only by pieces that are gone. */
  private unhang(s: Structure) {
    let j = this.joints.get(s);
    const met = (there: (p: Part) => boolean) => {
      const on = s.parts.map((p, i) => j!.stands[i] && there(p)), todo = on.flatMap((q, i) => (q ? i : []));
      for (let i = todo.pop(); i !== undefined; i = todo.pop()) for (const k of j!.next[i]) if (!on[k] && there(s.parts[k])) {
        on[k] = true;
        todo.push(k);
      }
      return on;
    };
    if (!j) {
      const box = s.parts.map((p) => {
        const e = _m.makeRotationFromQuaternion(p.quat).elements, h = _w2.set(0, 0, 0);
        for (let c = 0; c < 3; c++) h.setComponent(c, (Math.abs(e[c]) * p.size.x + Math.abs(e[4 + c]) * p.size.y + Math.abs(e[8 + c]) * p.size.z) / 2 + 0.08);
        return new THREE.Box3(p.pos.clone().sub(h), p.pos.clone().add(h));
      });
      j = { next: box.map((a, i) => box.flatMap((b, k) => (k !== i && a.intersectsBox(b) ? k : []))), stands: box.map((b, i) => b.min.y < this.land.ground(s.parts[i].pos.x, s.parts[i].pos.z) + 0.3) };
      this.joints.set(s, j);
      // What touches nothing even in one piece was meant to be like that.
      const all = met(() => true);
      j.stands = j.stands.map((q, i) => q || !all[i]);
    }
    met((p) => p.live).forEach((on, i) => {
      const p = s.parts[i];
      if (p.live && !on && !this.falling.some((f) => f.p === p)) this.falling.push({ s, p, t: 0.04 + Math.random() * 0.4 });
    });
  }
  /** Once little is left of a building, nothing of it stands in the way. */
  private spent(s: Structure, by: 'storm' | 'car') {
    if (s.alive < s.parts.length * 0.35 && s.colliders.some((c) => c.on)) this.finish(s, by);
  }
  /** Lets go of loosened pieces a few at a time. */
  settle(dt: number) {
    let n = 0;
    for (const s of this.torn) {
      this.torn.delete(s);
      this.unhang(s);
      if (++n > 1) break;
    }
    if (!this.falling.length) return;
    this.falling = this.falling.filter((f) => {
      f.t -= dt;
      if (f.t > 0) return true;
      if (f.p.live) {
        this.debris.spawn(f.p, _d.set((Math.random() - 0.5) * 1.6, -0.6, (Math.random() - 0.5) * 1.6), 0.7);
        this.drop(f.s, f.p);
        this.wires.check(f.s);
        this.spent(f.s, 'storm');
      }
      return false;
    });
  }

  /** Puts everything back for a new run. */
  restore() {
    this.falling = [];
    this.torn.clear();
    for (const s of this.structures) {
      if (!s.touched) continue;
      s.touched = false;
      s.alive = s.parts.length;
      s.weak = undefined;
      for (const p of s.parts) if (!p.live) this.field.show(p);
      for (const c of s.colliders) c.on = true;
      for (const k of s.panels ?? []) k.stress = 0;
      const g = this.signAt.get(s);
      if (g && !g.alive) this.signs.set(g, true);
    }
    for (const t of this.forest.trees) if (!t.alive) this.forest.set(t, true);
    this.wires.mend();
    this.sway.clear();
    this.debris.clear();
    this.timber.clear();
    this.destroyed = 0;
  }

  /** Smashes a light structure with the truck. */
  smash(s: Structure, vel: THREE.Vector3) {
    if (!s.alive) return;
    s.touched = true;
    for (const p of s.parts) {
      if (!p.live) continue;
      this.field.hide(p);
      _d.copy(vel).multiplyScalar(0.55 + Math.random() * 0.5);
      _d.y += 2.5 + Math.random() * 4;
      this.debris.spawn(p, _d, 7);
    }
    s.alive = 0;
    this.wires.check(s);
    this.finish(s, 'car');
  }

  private finish(s: Structure, by: 'storm' | 'car') {
    for (const c of s.colliders) c.on = false;
    this.dropSign(s);
    this.destroyed++;
    const tall = s.colliders.reduce((m, c) => Math.max(m, c.y1 - s.y), 0), wide = s.colliders.reduce((m, c) => Math.max(m, hypot(c.x - s.x, c.z - s.z) + Math.max(c.hx, c.hz)), 0);
    this.onBreak({ kind: s.kind, x: s.x, y: s.y, z: s.z, by, tall, wide, ...(s.kind === 'pole' ? { live: this.wires.cut(s), can: s.parts.length > 5 } : {}) });
  }
  private dropSign(s: Structure) {
    const g = this.signAt.get(s);
    if (g?.alive) {
      this.signs.set(g, false);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), g.rot);
      windAt(g.x, g.y, g.z, _w).multiplyScalar(0.4);
      this.debris.spawn({ prim: 'box', pos: new THREE.Vector3(g.x, g.y, g.z), quat: q, size: new THREE.Vector3(g.w, g.h, 0.05), color: new THREE.Color(g.w > 5 ? '#8a6a55' : '#8b8f8c'), tex: Tex.Corrugated, emis: 0, hold: 0, index: 0, live: false }, _w.clone(), 6);
    }
  }

  /** Tears at everything within reach of the vortex. */
  storm(dt: number) {
    const R = U.uTR.value;
    if (R.w < 0.3) return;
    const p = U.uTPos.value;
    // Farther out only what is light and loosely fixed goes: awnings, gutters, shutters, blades. Each thing gets its turn every fourth frame.
    const reach = R.x * 2.6 + 45, far = R.x * 3.4 + 130;
    this.gustT = (this.gustT + 1) & 3;
    this.near.query(p.x, p.z, far, (s) => {
      if (!s.alive || (s.id & 3) !== this.gustT) return;
      const d = hypot(s.x - p.x, s.z - p.z);
      if (d > far + s.r) return;
      windAt(s.x, s.y + 5, s.z, _w);
      s.weak ??= s.parts.reduce((m, q) => (q.live ? Math.min(m, q.hold) : m), 1e9);
      if ((hypot(_w.x, _w.z) + _w.y * 0.5) * (d < R.x * 1.9 + 20 + s.r ? 2 : 1.2) < s.weak) return;
      const most = d > reach + s.r ? 34 : 1e9;
      let n = 0;
      for (const part of s.parts) {
        if (!part.live || part.hold > most) continue;
        windAt(part.pos.x, part.pos.y, part.pos.z, _w);
        const v = hypot(_w.x, _w.z) + _w.y * 0.5;
        const over = v - part.hold;
        if (over <= 0 || Math.random() > over * 1.2 * dt * Math.min(1, 0.25 + over / 8)) continue;
        if (++n > 9) break;
        s.touched = true;
        this.field.hide(part);
        s.alive--;
        this.tear(part, _d.copy(_w).multiplyScalar(0.3 + Math.random() * 0.25));
      }
      if (!n) return;
      s.weak = undefined;
      this.torn.add(s);
      this.wires.check(s);
      this.spent(s, 'storm');
    });
    this.treeHash.query(p.x, p.z, reach, (t) => {
      if (!t.alive) return;
      windAt(t.x, t.y + 5, t.z, _w);
      const v = hypot(_w.x, _w.z);
      // Uprooted from about 40 m/s, snapped by 47.
      if (v > 40 && Math.random() < (v - 40) * 0.05 * dt) {
        this.forest.set(t, false);
        this.timber.uproot(t);
        if (t.stub) this.slivers(t.x, t.y + t.stub, t.z, this.forest.size(t.model).trunk * t.s, _d.copy(_w).multiplyScalar(0.5), 5);
        this.onBreak({ kind: 'tree', x: t.x, y: t.y, z: t.z, by: 'storm' });
      }
    });
    this.wakeT += dt;
    if (this.wakeT > 0.5) {
      this.wakeT = 0;
      this.debris.wake();
    }
  }

  /** What the wind sends tumbling past from yards and fields somewhere upwind: boxes, boards, tin, buckets. From about 21 m/s, one or two a second in a gale. */
  private litter(dt: number, cam: THREE.Vector3) {
    const v = hypot(windAt(cam.x, cam.y, cam.z, _w).x, _w.z);
    if (v < 21 || (this.litterT -= dt * smooth(18, 38, v)) > 0) return;
    this.litterT = 0.35 + Math.random() * 0.5;
    const ux = _w.x / v, uz = _w.z / v, back = 24 + Math.random() * 40, side = (Math.random() - 0.5) * 70, x = cam.x - ux * back - uz * side, z = cam.z - uz * back + ux * side;
    if (Math.abs(x) > HALF - 60 || Math.abs(z) > HALF - 60 || !this.free(x, z, 1.5)) return;
    const [prim, w, h, d, tex, col] = LITTER[Math.floor(Math.random() * LITTER.length)], k = 0.8 + Math.random() * 0.45;
    _q2.setFromEuler(_e2.set(0, Math.random() * 6.3, 0));
    this.debris.spawn({ prim, pos: new THREE.Vector3(x, this.land.ground(x, z) + 0.3 + Math.random() * 0.8, z), quat: _q2, size: new THREE.Vector3(w * k, h * k, d * k), color: new THREE.Color(col), tex, emis: 0, hold: 0, index: 0, live: false }, _d.set(_w.x * 0.5, 1 + Math.random() * 3, _w.z * 0.5), 7);
  }

  /** Wind takes a piece. Big walls and roofs break into sheets as they go. */
  private tear(p: Part, v: THREE.Vector3) {
    const d = [p.size.x, p.size.y, p.size.z];
    const thin = d.indexOf(Math.min(...d));
    const [a, b] = [0, 1, 2].filter((i) => i !== thin);
    const na = p.prim === 'box' ? clamp(Math.round(d[a] / 2.4), 1, 4) : 1, nb = p.prim === 'box' ? clamp(Math.round(d[b] / 2.4), 1, 4) : 1;
    if (na * nb === 1) return void this.debris.spawn(p, v, 5);
    const vx = v.x, vy = v.y, vz = v.z;
    // Uneven cuts, so it never looks like a grid.
    const cuts = (n: number) => { const c = [0]; for (let i = 1; i < n; i++) c.push((i + (Math.random() - 0.5) * 0.6) / n); return [...c, 1]; };
    const ca = cuts(na);
    for (let i = 0; i < na; i++) {
      const cb = cuts(nb);
      for (let j = 0; j < nb; j++) {
        const s = [...d], o = [0, 0, 0];
        s[a] = d[a] * (ca[i + 1] - ca[i]);
        s[b] = d[b] * (cb[j + 1] - cb[j]);
        o[a] = ((ca[i + 1] + ca[i]) / 2 - 0.5) * d[a];
        o[b] = ((cb[j + 1] + cb[j]) / 2 - 0.5) * d[b];
        const pos = new THREE.Vector3(o[0], o[1], o[2]).applyQuaternion(p.quat).add(p.pos), k = 0.75 + Math.random() * 0.5;
        this.debris.spawn({ ...p, pos, size: new THREE.Vector3(s[0], s[1], s[2]) }, _w2.set(vx * k + (Math.random() - 0.5) * 4, vy * k + Math.random() * 3, vz * k + (Math.random() - 0.5) * 4), 6);
      }
    }
  }

  /** The truck breaks a tree off, or the stem a storm left standing. `side`: which side of the truck met it. */
  fellTree(t: Tree, vel: THREE.Vector3, side: number) {
    const md = this.forest.size(t.model), w = md.trunk * t.s, y = this.land.ground(t.x, t.z), sp = hypot(vel.x, vel.z);
    if (t.alive) {
      this.forest.set(t, false);
      this.timber.fell(t, vel, side);
    } else {
      // Dry snags go to lengths.
      const up = t.stub ?? 0;
      this.timber.shatter(t, vel.x, vel.z);
      for (let h = 0.9; h < up; h += 1.3) this.debris.spawn({ prim: 'cyl', pos: new THREE.Vector3(t.x, y + h, t.z), quat: new THREE.Quaternion(), size: new THREE.Vector3(w * 1.6, Math.min(1.2, up - h + 0.3), w * 1.6), color: new THREE.Color('#5d4b39'), tex: Tex.Bark, emis: 0, hold: 0, index: 0, live: false }, _d.set(vel.x * 0.5 + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, vel.z * 0.5 + (Math.random() - 0.5) * 3), 3);
    }
    this.slivers(t.x, y + 0.6, t.z, w, vel, Math.min(9, 3 + sp * 0.3));
    this.onBreak({ kind: 'tree', x: t.x, y: t.y, z: t.z, by: 'car' });
  }
  /** Long pale splinters thrown from a break. */
  private slivers(x: number, y: number, z: number, w: number, vel: THREE.Vector3, n: number) {
    if (w < 0.06) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, l = 0.25 + Math.random() * 0.75;
      _q2.setFromEuler(_e2.set(Math.random() * 3, a, Math.random() * 3));
      this.debris.spawn({ prim: 'box', pos: new THREE.Vector3(x + Math.cos(a) * w, y + Math.random() * 0.5, z + Math.sin(a) * w), quat: _q2, size: new THREE.Vector3(0.02 + Math.random() * 0.03, l, 0.04 + Math.random() * 0.05), color: new THREE.Color('#c9a26a'), tex: Tex.BarnWood, emis: 0, hold: 0, index: 0, live: false }, _d.set(vel.x * (0.3 + Math.random() * 0.4) + Math.cos(a) * 3, 1.5 + Math.random() * 4, vel.z * (0.3 + Math.random() * 0.4) + Math.sin(a) * 3), 9);
    }
  }
  treesNear(x: number, z: number, r: number, f: (t: Tree) => void) {
    this.treeHash.query(x, z, r, (t) => (t.alive || (t.stub ?? 0) > 1.1) && f(t));
  }

  private blockOf = new WeakMap<object, Block>();
  private met = new Set<Collider>();
  /** Everything built that a falling tree could come down on: walls and roofs piece by piece, other things as one simple shape. */
  private blocksNear(x: number, z: number, r: number, f: (b: Block) => void) {
    this.lots(x, z, r, (s) => {
      for (const p of s.parts) {
        const { x: w, y: h, z: d } = p.size;
        if (!p.live || p.prim === 'prism' || p.prim === 'cone' || p.prim === 'ball' || w + h + d - Math.max(w, h, d) - Math.min(w, h, d) < 0.6 || hypot(p.pos.x - x, p.pos.z - z) > r + (w + h + d) / 2) continue;
        let b = this.blockOf.get(p);
        if (!b) this.blockOf.set(p, (b = block(p.pos, p.quat, w / 2, h / 2, d / 2, () => p.live)));
        f(b);
      }
    });
    this.met.clear();
    this.colliders.query(x, z, r, (k) => {
      if (!k.on || this.met.has(k)) return;
      this.met.add(k);
      let b = this.blockOf.get(k);
      // A round one is as good as square at this size.
      if (!b) this.blockOf.set(k, (b = block(new THREE.Vector3(k.x, (k.y0 + k.y1) / 2, k.z), new THREE.Quaternion().setFromAxisAngle(_e.set(0, 1, 0), Math.atan2(k.s, k.c)), k.hz ? k.hx : k.hx * 0.89, (k.y1 - k.y0) / 2, k.hz || k.hx * 0.89, () => k.on)));
      f(b);
    });
  }

  /** A tree giving way or landing: where, how hard, and what sort of leaf. */
  onCrack: (x: number, y: number, z: number, k: number, leaf: number) => void = () => {};

  update(dt: number, cam: THREE.Vector3, dir: THREE.Vector3, viewDist: number, frustum?: THREE.Frustum) {
    if (this.old && ++this.waited > 4) this.sweep();
    this.storm(dt);
    this.litter(dt, cam);
    this.debris.update(dt);
    this.timber.update(dt, this.debris.body);
    this.timber.arrange(cam, this.lit);
    this.timber.holes(cam, this.grass.holes.value);
    this.terrain.update(cam, frustum);
    this.sway.update(dt, cam, this.near);
    this.wires.update(dt, cam, dir);
    this.belt.mesh.visible = this.belt.ball.live;
    this.grass.share = this.lush;
    this.grass.update(cam, dir, frustum);
    this.verge.update(cam);
    this.orbit.update(frustum);
    this.field.cull(cam, viewDist, frustum);
    this.forest.update(cam, viewDist, this.lit);
  }

  /** Fast repositioning for a second camera in the same frame. */
  focus(cam: THREE.Vector3, _dir: THREE.Vector3, frustum?: THREE.Frustum, viewDist?: number) {
    this.terrain.update(cam, frustum);
    pose(this.terrain.group);
    if (viewDist !== undefined) {
      this.field.cull(cam, viewDist, frustum);
      this.forest.reach(cam, viewDist);
    }
  }
  setPipDetail(on: boolean) {
    this.grass.group.visible = this.verge.group.visible = this.orbit.group.visible = on;
  }
  cullParts(cam: THREE.Vector3, viewDist: number, frustum?: THREE.Frustum) {
    this.field.cull(cam, viewDist, frustum);
    this.forest.reach(cam, viewDist);
  }

  road(id: string): Road {
    return this.land.roads.get(id);
  }
  clampToMap(v: THREE.Vector3) {
    v.x = clamp(v.x, -HALF + 30, HALF - 30);
    v.z = clamp(v.z, -HALF + 30, HALF - 30);
  }
}
