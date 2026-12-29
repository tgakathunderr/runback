import { quat, v } from '../core/math.js';
import { hash } from '../core/state.js';
import { RunbackError } from '../core/world.js';
import { PRIMITIVES } from '../core/components.js';
import { getMesh, meshBounds } from '../assets/mesh.js';
import { boxHull, cylinderHull, coneHull, wedgeHull, cloudHull, tileBoxes, triMesh, placeHull, middle } from './shapes.js';
import { hullHull, hullSphere, hullCapsule, capsuleCapsule, triSphere, triHull } from './collide.js';
import { balance, partShapes } from './parts.js';
import { makeSolverBody, worldInertia, Solver } from './solver.js';
import { Near } from './near.js';
import { Zones } from './zones.js';
import { Wheels } from './wheels.js';

const PART = 1e7, TINY = 1e-3, SKIN = 0.02, SLEEP_TICKS = 30, HELD_TICKS = 10, SLEEP_SPEED = 0.06, TWITCH = 10, CALMEST = 120, PUSH_FORCE = 600, LAND = 0.12, STEEP = 0.6, FEW = 300, STRIDE = 8;
/** A body that something holds and that has stayed within this much of a spot, in metres and as the sine of half an angle, for so many ticks rests there, even if it trembles. */
const SPOT = 0.02, SPOT_TURN = 0.02, SPOT_TICKS = 60, LEAVING = 1;
/** Pairs are known by one number: the lower id times this, plus the higher id. */
const PAIR = 2 ** 26, pairKey = (a, b) => (a < b ? a * PAIR + b : b * PAIR + a);
const hullCache = new Map();
const cached = (key, make) => {
  let h = hullCache.get(key);
  if (!h) { if (hullCache.size > 2000) hullCache.clear(); hullCache.set(key, h = make()); } return h;
};

export const hasCollider = (e) => !!(e.body || e.character || (e.tilemap && !e.body));
/** A trigger in flight, or carried by a bone, notices scenery too; a zone that just sits there doesn't. */
const hits = ({ trigger, e }) => trigger && !!(e.attach || e.body.vel[0] || e.body.vel[1] || e.body.vel[2]);
/** How a collider moves. Triggers hang in the air unless they say otherwise. */
export const kindOf = (e) => (e.character ? 'character' : !e.body ? 'static' : e.body.trigger && !Object.hasOwn(e.body, 'kind') ? 'kinematic' : e.tilemap ? 'static' : e.body.kind);
/** Only what never moves counts, not what just waits for its surroundings to load. */
const isGround = (r) => !r.trigger && r.kind === 'static' && kindOf(r.e) === 'static';

/** Collider shapes in the entity's local frame, already scaled. Nothing is thinner than TINY, or its mass would have no middle. */
function localShapes(world, e, scale) {
  const s = scale.map((x) => (Math.abs(x) < TINY ? TINY : x)), abs = s.map(Math.abs);
  if (e.character) {
    const c = e.character, r = c.radius * abs[0], hh = Math.max(0, c.height * abs[1] / 2 - r);
    return [{ t: 'round', r, hh, lp: [0, 0, 0] }];
  }
  if (e.tilemap) return tileBoxes(e.tilemap).map((b) => ({ t: 'hull', h: boxHull(b.h[0] * abs[0], b.h[1] * abs[1], b.h[2] * abs[2]), lp: v.mul(b.c, s) }));
  const b = e.body, zero = !b.size[0] && !b.size[1] && !b.size[2];
  let shape = b.shape, size = b.size;
  if (shape === 'auto') shape = e.mesh && zero ? e.mesh.shape : 'box';
  if (zero) size = e.mesh ? e.mesh.size : e.sprite ? [e.sprite.size[0], e.sprite.size[1], 1] : [1, 1, 1];
  const lp = v.mul(b.offset, s), [x, y, z] = size.map((a, i) => Math.max(a * abs[i], TINY) / 2);
  const hull = (kind, make) => [{ t: 'hull', h: cached(`${kind}:${x},${y},${z}`, make), lp }];
  switch (shape) {
    case 'parts': return shapesOfParts(world.bundle, e, s, lp);
    case 'sphere': return [{ t: 'round', r: Math.max(x, y, world.flat ? 0 : z), hh: 0, lp }];
    case 'capsule': { const r = Math.min(x, world.flat ? x : z); return [{ t: 'round', r, hh: Math.max(0, y - r), lp }]; }
    case 'cylinder': return hull('cyl', () => cylinderHull(x, y, z));
    case 'cone': return hull('cone', () => coneHull(x, y, z));
    case 'wedge': return hull('wedge', () => wedgeHull(x, y, z));
    case 'plane': return [{ t: 'hull', h: cached(`plane:${x},${z}`, () => boxHull(x, 0.25, z)), lp: v.add(lp, [0, -0.25, 0]) }];
    case 'box': return hull('box', () => boxHull(x, y, z));
    default: {
      const name = e.mesh?.shape || shape, m = getMesh(world.bundle, name, e.mesh?.size), k = v.mul(e.mesh ? e.mesh.size : [1, 1, 1], s);
      if (kindOf(e) === 'static' && !b.trigger) return [{ t: 'tris', m: triMesh(m.positions, m.indices, k), lp }];
      const pts = [];
      for (let i = 0; i < m.positions.length; i += 3) pts.push([m.positions[i] * k[0], m.positions[i + 1] * k[1], m.positions[i + 2] * k[2]]);
      const { lo, hi } = meshBounds(m);
      return [{ t: 'hull', h: cloudHull(pts) || boxHull(...lo.map((a, i) => Math.max(0.01, (hi[i] - a) * Math.abs(k[i]) / 2))), lp }];
    }
  }
}
/** A shape for each part of a mesh; a primitive is a single part. */
function shapesOfParts({ meshes }, e, s, lp) {
  const { shape = 'box', size = [1, 1, 1] } = e.mesh || {};
  if (PRIMITIVES.includes(shape)) return partShapes([{ shape, size }], s, lp);
  if (!meshes?.[shape]?.parts) throw new RunbackError(`the body of "${e.name}" is made of parts, but the mesh "${shape}" has no list of parts. Set body.shape to "mesh" for one solid shape around it`);
  return partShapes(meshes[shape].parts, v.mul(size.map((x) => (Math.abs(x) < TINY ? TINY : x)), s), lp);
}
function inertia(shapes, m) {
  const c = shapes[0];
  if (c.t === 'round') {
    const i = 0.4 * m * c.r * c.r, side = i + m * (2 * c.hh) ** 2 / 12;
    return [1 / side, 1 / i, 1 / side];
  }
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < c.h.V.length; i += 3) {
    x = Math.max(x, Math.abs(c.h.V[i]));
    y = Math.max(y, Math.abs(c.h.V[i + 1]));
    z = Math.max(z, Math.abs(c.h.V[i + 2]));
  }
  return [3 / (m * (y * y + z * z)), 3 / (m * (x * x + z * z)), 3 / (m * (x * x + y * y))];
}
/** The box around corners given as one long list. */
function extent(V) {
  let a = Infinity, b = Infinity, c = Infinity, d = -Infinity, e = -Infinity, f = -Infinity;
  for (let k = 0; k < V.length; k += 3) {
    const x = V[k], y = V[k + 1], z = V[k + 2];
    if (x < a) a = x; if (y < b) b = y; if (z < c) c = z;
    if (x > d) d = x; if (y > e) e = y; if (z > f) f = z;
  }
  return [[a, b, c], [d, e, f]];
}
const triScratch = { V: new Float64Array(9), N: new Float64Array(6), D: new Float64Array(2), U: new Float64Array(9), C: new Float64Array(3), F: [[0, 1, 2], [2, 1, 0]], E: [[0, 1], [1, 2], [2, 0]], G: [0, 1, 2] };
/** Load triangle t of a placed mesh into the shared scratch hull. */
function loadTri(c, t) {
  const T = triScratch, { P, I } = c.m;
  for (let k = 0; k < 3; k++) {
    const p = quat.rotate(c.q, [P[I[t * 3 + k] * 3], P[I[t * 3 + k] * 3 + 1], P[I[t * 3 + k] * 3 + 2]]);
    for (let i = 0; i < 3; i++) T.V[k * 3 + i] = p[i] + c.p[i];
  }
  const V = T.V, u = [V[3] - V[0], V[4] - V[1], V[5] - V[2]], w = [V[6] - V[0], V[7] - V[1], V[8] - V[2]], n = v.norm(v.cross(u, w));
  for (let i = 0; i < 3; i++) { T.N[i] = n[i]; T.N[3 + i] = -n[i]; }
  T.D[0] = n[0] * V[0] + n[1] * V[1] + n[2] * V[2]; T.D[1] = -T.D[0];
  for (let k = 0; k < 3; k++) {
    const d = v.norm([0, 1, 2].map((i) => V[((k + 1) % 3) * 3 + i] - V[k * 3 + i]));
    for (let i = 0; i < 3; i++) T.U[k * 3 + i] = d[i];
  }
  middle(T);
  return T;
}
/** Whether a ray in a mesh's own coordinates may pass through the front of triangle t. Leaves out most of them cheaply; near an edge it says yes. */
function passes({ P, I }, t, o, d) {
  const A = I[t * 3] * 3, B = I[t * 3 + 1] * 3, C = I[t * 3 + 2] * 3, ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2], wx = P[C] - P[A], wy = P[C + 1] - P[A + 1], wz = P[C + 2] - P[A + 2];
  const px = d[1] * wz - d[2] * wy, py = d[2] * wx - d[0] * wz, pz = d[0] * wy - d[1] * wx, det = ux * px + uy * py + uz * pz;
  if (det <= 0) return false;
  const x = o[0] - P[A], y = o[1] - P[A + 1], z = o[2] - P[A + 2], a = x * px + y * py + z * pz, slack = det * 1e-4;
  if (a < -slack || a > det + slack) return false;
  const b = d[0] * (y * uz - z * uy) + d[1] * (z * ux - x * uz) + d[2] * (x * uy - y * ux);
  return b >= -slack && a + b <= det + slack;
}

export class Physics {
  constructor(world) {
    this.world = world;
    this.cache = new Map();
    this.recs = [];
    this.at = -1;
    this.linked = new Set();
    this.solver = new Solver();
    this.near = new Near();
    this.zones = new Zones(world);
    this.wheels = new Wheels(this);
    this.probe = null;
    this.links = { p: [], a: [], b: [], was: [] }; // this step's pairs: both colliders, and the pair a tick ago
    this.pulls = { g: [0, 0, 0], up: [0, 1, 0] };
    this.stats = { bodies: 0, pairs: 0, contacts: 0, asleep: 0 };
    this.waits = () => false; // whether something has to stand still at a place because the ground there is away
  }

  /** Bring colliders in line with entity poses. Unmoved static geometry costs only a comparison. */
  refresh() {
    const w = this.world, recs = this.recs = [];
    this.linked.clear(); this.zones.clear(); this.wheels.clear();
    for (const e of w.list) {
      if (e.zone && e.alive) this.zones.add(e);
      if (e.wheel && e.alive) this.wheels.add(e);
      if (!e.alive || !hasCollider(e)) continue;
      const r = this.place(e);
      r.i = recs.length; recs.push(r);
      if (e.joint?.to) { const o = w.get(e.joint.to, e); if (o) this.linked.add(pairKey(e.id, o.id)); }
    }
    this.near.keep(recs);
    if (this.cache.size > recs.length * 2 + 64) for (const [id, r] of this.cache) if (recs[r.i] !== r) this.cache.delete(id);
  }
  /** The collider of an entity by its id, if it has one now. */
  rec(id) { const r = this.cache.get(id); return r && this.recs[r.i] === r ? r : undefined; }
  place(e) {
    const t = this.world.xform(e), last = this.cache.get(e.id);
    let kind = kindOf(e), r = last;
    if ((kind === 'dynamic' || (kind === 'character' && e.character.control !== 'input')) && this.waits(e, t.p)) kind = 'static';
    if (!r || r.kind !== kind || differs(r.s, t.s) || !sameShape(r.sig, e)) {
      const sig = signature(e);
      r = { id: e.id, i: -1, sig, look: hash(0, sig), kind, s: [...t.s], shapes: localShapes(this.world, e, t.s), p: null, q: null, lo: null, hi: null, cols: [], slot: -1, grow: 0, b: null, body: null, calm: null, mass: 0, inv: null, com: null, poise: null, moved: true, at: null, aq: null, seen: 0 };
      if (kind === 'dynamic' && e.body?.shape === 'parts') r.poise = balance(r.shapes);
      r.com = r.poise ? r.poise.com : r.shapes[0]?.lp || [0, 0, 0]; // a tilemap can be without a solid tile
      if (last) this.near.remove(last);
      this.cache.set(e.id, r);
    }
    r.e = e; r.trigger = !!e.body?.trigger;
    if (!r.p || elsewhere(r.p, t.p) || turned(r.q, t.q)) this.pose(r, t.p, t.q);
    else if (r.slot < 0) this.near.put(r); // it was gone, and a rewind brought it back
    // Moved or reshaped by something other than physics since the last tick. Read from entity state, never from this cache, so a rewound world agrees.
    const { at, aq, look } = e._;
    if (r.moved !== false || r.at !== at || r.aq !== aq || r.seen !== look) {
      r.moved = !at || look !== r.look || elsewhere(at, t.p) || turned(aq, t.q);
      r.at = at; r.aq = aq; r.seen = look;
    }
    return r;
  }
  pose(r, p, q) {
    r.p = [...p]; r.q = [...q]; r.calm = r.at = null; // so that place() looks again whether it moved
    if (r.shapes.length === 1 && r.shapes[0].t === 'round' && !r.shapes[0].hh) this.poseBall(r, r.shapes[0]); else this.poseShapes(r, p, q);
    this.near.put(r);
  }
  /** Balls move all the time, so they keep their lists. Scenery gets new ones, by which pathfinding sees that it moved. */
  poseBall(r, { r: rad, lp }) {
    const d = isOff(lp) ? quat.rotate(r.q, lp) : lp, x = r.p[0] + d[0], y = r.p[1] + d[1], z = r.p[2] + d[2];
    if (!r.lo || r.kind === 'static') { r.lo = [0, 0, 0]; r.hi = [0, 0, 0]; r.cols = [{ t: 'round', r: rad, i: 0, P: new Float64Array(6), lo: r.lo, hi: r.hi }]; }
    const { lo, hi } = r, { P } = r.cols[0];
    P[0] = P[3] = x; P[1] = P[4] = y; P[2] = P[5] = z;
    lo[0] = x - rad; lo[1] = y - rad; lo[2] = z - rad; hi[0] = x + rad; hi[1] = y + rad; hi[2] = z + rad;
  }
  poseShapes(r, p, q) {
    r.cols = r.shapes.map((s, i) => {
      const at = v.add(p, quat.rotate(q, s.lp)), c = { t: s.t, r: s.r || 0, i };
      if (s.t === 'hull') {
        c.H = placeHull(s.h, at, q, r.cols[i]?.H);
        [c.lo, c.hi] = extent(c.H.V);
      } else if (s.t === 'round') {
        const u = r.kind === 'character' ? [0, s.hh, 0] : quat.rotate(q, s.up ? v.scale(s.up, s.hh) : [0, s.hh, 0]);
        c.P = Float64Array.of(at[0] - u[0], at[1] - u[1], at[2] - u[2], at[0] + u[0], at[1] + u[1], at[2] + u[2]);
        c.lo = [0, 1, 2].map((a) => Math.min(c.P[a], c.P[a + 3]) - s.r); c.hi = [0, 1, 2].map((a) => Math.max(c.P[a], c.P[a + 3]) + s.r);
      } else {
        c.m = s.m; c.p = at; c.q = q; c.lo = [Infinity, Infinity, Infinity]; c.hi = [-Infinity, -Infinity, -Infinity];
        for (let k = 0; k < s.m.P.length; k += 3) {
          const w = v.add(at, quat.rotate(q, [s.m.P[k], s.m.P[k + 1], s.m.P[k + 2]]));
          for (let a = 0; a < 3; a++) { c.lo[a] = Math.min(c.lo[a], w[a]); c.hi[a] = Math.max(c.hi[a], w[a]); }
        }
      }
      return c;
    });
    r.lo = [Infinity, Infinity, Infinity]; r.hi = [-Infinity, -Infinity, -Infinity];
    for (const { lo, hi } of r.cols) for (let a = 0; a < 3; a++) { r.lo[a] = Math.min(r.lo[a], lo[a]); r.hi[a] = Math.max(r.hi[a], hi[a]); }
  }

  /** Contacts between two colliders, normal from a to b. */
  touch(a, b, margin, last = -1) {
    for (let k = 0; k < 3; k++) if (a.lo[k] > b.hi[k] + margin || b.lo[k] > a.hi[k] + margin) return [];
    if (a.t === 'tris') return this.touchTris(a, b, margin);
    if (b.t === 'tris') return flip(this.touchTris(b, a, margin));
    if (a.t === 'hull') {
      if (b.t === 'hull') return hullHull(a.H, b.H, margin, this.up, last);
      return this.isBall(b) ? hullSphere(a.H, b.P[0], b.P[1], b.P[2], b.r, margin) : hullCapsule(a.H, b.P, b.r, margin);
    }
    if (b.t === 'hull') return flip(this.touch(b, a, margin));
    return capsuleCapsule(a.P, a.r, b.P, b.r, margin);
  }
  isBall(c) { return c.P[0] === c.P[3] && c.P[1] === c.P[4] && c.P[2] === c.P[5]; }
  touchTris(m, o, margin) {
    if (o.t === 'tris') return [];
    const inv = quat.conj(m.q), mid = o.lo.map((x, i) => (x + o.hi[i]) / 2), half = o.hi.map((x, i) => (x - o.lo[i]) / 2 + margin), rad = v.len(half), c = quat.rotate(inv, v.sub(mid, m.p));
    const turned = m.q[3] < 0.99999, ex = turned ? rad : half[0], ez = turned ? rad : half[2], out = [];
    for (const t of m.m.query(c[0] - ex, c[2] - ez, c[0] + ex, c[2] + ez)) {
      const T = loadTri(m, t);
      if (o.t === 'hull') out.push(...triHull(T, o.H, margin, t + 1));
      else for (const [k, f] of this.isBall(o) ? [[0, 0]] : [[0, 0], [1, 0.5], [2, 1]]) out.push(...triSphere(T, o.P[0] + (o.P[3] - o.P[0]) * f, o.P[1] + (o.P[4] - o.P[1]) * f, o.P[2] + (o.P[5] - o.P[2]) * f, o.r, margin, t * 4 + k));
    }
    if (out.length <= 6) return out;
    return out.sort((x, y) => x.s - y.s || x.id - y.id).slice(0, 6);
  }
  /** The direction away from gravity, worked out again only when gravity changes. */
  get up() {
    const g = this.world.gravity, { pulls } = this;
    if (pulls.g[0] !== g[0] || pulls.g[1] !== g[1] || pulls.g[2] !== g[2]) { const l = v.len(g); this.pulls = { g: [...g], up: l ? [-g[0] / l, -g[1] / l, -g[2] / l] : [0, 1, 0] }; }
    return this.pulls.up;
  }

  /** Whether two records may collide at all. */
  allowed(a, b) {
    const A = a.e, B = b.e, ia = (A.body || A.character)?.ignore, ib = (B.body || B.character)?.ignore;
    if (ia?.length && ia.some((t) => B.is(t))) return false;
    if (ib?.length && ib.some((t) => A.is(t))) return false;
    return !this.linked.size || !this.linked.has(pairKey(a.id, b.id));
  }
  /** Pairs whose boxes are close, at least one of them busy, ordered by id: each a number made of both places in recs. */
  pairsNear(busy) {
    const { near } = this, found = [], close = [];
    for (const r of busy) {
      close.length = 0;
      for (const o of near.beside(r, close)) if (!(o.busy && o.i < r.i)) found.push(o.i < r.i ? o.i * PAIR + r.i : r.i * PAIR + o.i);
    }
    return Float64Array.from(found).sort();
  }

  /** Advance dynamics one tick. charHits are pairs the character controllers touched. */
  step(dt, charHits) {
    const w = this.world, { recs, solver, near } = this, flat = w.flat, busy = [], able = [];
    this.probe?.mark('physics: who touches whom');
    solver.begin();
    for (const r of recs) {
      // Scenery that hasn't moved and bodies asleep need no work of their own; they only matter to things that touch them.
      const free = r.kind === 'dynamic' || r.kind === 'character', still = !free && !r.moved;
      if (!still) r.calm = null; // the solver body is about to change
      const b = r.b = still ? (r.calm ??= this.solverBody(r, dt, flat)) : this.solverBody(r, dt, flat);
      r.busy = r.moved || (free && !b.asleep);
      if (free) able.push(b);
      if (!r.busy) { if (r.grow) { r.grow = 0; near.put(r); } continue; }
      r.grow = r.kind === 'static' ? 0 : SKIN + Math.sqrt(b.vx ** 2 + b.vy ** 2 + b.vz ** 2) * dt;
      near.put(r);
      busy.push(r);
    }
    const old = w.pairs, now = new Map(), contacts = [], up = this.up, pairs = this.pairsNear(busy);
    this.links = { p: [], a: [], b: [], was: [] };
    let met = 0;
    for (const k of pairs) if (this.meet(recs[Math.floor(k / PAIR)], recs[k % PAIR], old, now, contacts, up, dt)) met++;
    const gone = this.carry(now, old);
    this.sleep(gone);
    this.probe?.mark('physics: zones and wheels');
    for (const r of this.dyn) if (!r.b.asleep) this.zones.act(r, r.b, dt);
    this.wheels.run(dt);
    this.probe?.mark('physics: solving');
    const joints = this.dyn.filter((r) => r.e.joint).map((r) => this.joint(r)).filter(Boolean);
    const live = contacts.filter((c) => (!c.A.asleep && !c.A.still) || (!c.B.asleep && !c.B.still));
    solver.solve(able, live, joints, w.gravity, dt);
    this.finish(contacts, now, old, gone, joints, charHits, met);
  }
  /** Note a pair that touches now. The walks over all pairs later in the step need both colliders and what the pair was a tick ago. */
  note(now, key, p, a, b, was) {
    const L = this.links;
    now.set(key, p); L.p.push(p); L.a.push(a); L.b.push(b); L.was.push(was);
  }
  /** Keep the pairs of which neither side moves, as nobody looked at those. Returns the ones that no longer touch, as [key, pair]. */
  carry(now, old) {
    const gone = [];
    let left = old.size;
    for (const was of this.links.was) if (was) left--;
    if (left) for (const [k, p] of old) {
      if (now.has(k)) continue;
      const a = this.rec(p.a), b = this.rec(p.b);
      if (a && b && !a.busy && !b.busy) this.note(now, k, p, a, b, p); else gone.push([k, p]);
    }
    return gone;
  }
  /** Find out whether two close colliders touch, and note it in now and contacts. False if they have nothing to do with each other. */
  meet(a, b, old, now, contacts, up, dt) {
    const da = a.kind === 'dynamic', db = b.kind === 'dynamic', trig = a.trigger || b.trigger;
    if (a.trigger && b.trigger) return false;
    if (trig ? a.kind === 'static' && b.kind === 'static' : !da && !db) return false;
    if (trig && !da && !db && a.kind !== 'character' && b.kind !== 'character' && (a.kind === 'static' || b.kind === 'static') && !hits(a) && !hits(b)) return false;
    if (!this.allowed(a, b)) return false;
    const key = a.id * PAIR + b.id, was = old.get(key);
    const got = this.touches(a, b, trig ? 0 : Math.max(a.grow, b.grow), was ? was.pts : []);
    if (!got.length) return true;
    if (trig) { if (got.some((c) => c.s <= 0)) this.note(now, key, { key, a: a.id, b: b.id, trig: true, pts: [] }, a, b, was); return true; }
    if (this.passes(a, b, got, was, up)) return true;
    const fa = a.e.body, fb = b.e.body, mix = Math.sqrt((fa?.friction ?? 0.6) * (fb?.friction ?? 0.6)), bounce = Math.max(fa?.bounce || 0, fb?.bounce || 0);
    const pair = { key, a: a.id, b: b.id, trig: false, pts: [], on: false }, pts = was ? was.pts : pair.pts, char = a.kind === 'character' ? 1 : b.kind === 'character' ? -1 : 0;
    const left = was ? inherited(pts, got) : null;
    for (const c of got) {
      const at = warmOf(pts, c.id), fresh = at < 0 && left, below = char && char * (c.nx * up[0] + c.ny * up[1] + c.nz * up[2]) > 0.7;
      const limit = char && !below ? PUSH_FORCE * (a.e.character || b.e.character).push * dt / 4 : 0;
      contacts.push({ pair, c, A: a.b, B: b.b, at: this.solver.contact(a.b, b.b, c, char ? 0 : mix, bounce, fresh || pts, fresh ? 0 : at, limit), news: !was?.on });
    }
    this.note(now, key, pair, a, b, was);
    return true;
  }
  /** All contacts between the shapes of two colliders. */
  touches(a, b, margin, pts) {
    if (a.cols.length === 1 && b.cols.length === 1) return this.touch(a.cols[0], b.cols[0], margin, pts.length ? pts[0] : -1);
    const got = [];
    for (const x of a.cols) for (const y of b.cols) {
      const part = (x.i * b.cols.length + y.i) * PART;
      for (const c of this.touch(x, y, margin, lastOf(pts, part))) got.push(part ? { ...c, id: c.id + part } : c);
    }
    return got;
  }
  /** One-way platforms: only something landing from above is stopped. */
  passes(a, b, got, was, up) {
    if (!a.e.tags.includes('oneway') && !b.e.tags.includes('oneway')) return false;
    if (was) return false;
    const plat = a.e.tags.includes('oneway') ? a : b, body = plat === a ? b : a;
    return body.lo[1] < plat.hi[1] - LAND || (body.b.vy - plat.b.vy) * up[1] > 0.5;
  }

  solverBody(r, dt, flat) {
    const b = still(r.body ??= makeSolverBody(r.id)), e = r.e, com = r.kind === 'dynamic' && isOff(r.com) ? v.add(r.p, quat.rotate(r.q, r.com)) : r.p;
    b.px = com[0]; b.py = com[1]; b.pz = com[2]; b.q = b.q0 = r.q;
    if (r.kind === 'dynamic') {
      const d = e.body, L = d.lock, m = 1 / d.mass;
      b.mx = L.includes('px') ? 0 : m; b.my = L.includes('py') ? 0 : m; b.mz = flat || L.includes('pz') ? 0 : m;
      if (r.mass !== d.mass) { r.mass = d.mass; r.inv = r.poise ? v.scale(r.poise.spin, m) : inertia(r.shapes, d.mass); }
      b.I = worldInertia(r.poise ? quat.mul(r.q, r.poise.axes) : r.q, r.inv, [flat || L.includes('rx'), flat || L.includes('ry'), L.includes('rz')]);
      const { vel, spin } = d;
      b.vx = vel[0]; b.vy = vel[1]; b.vz = vel[2]; b.wx = spin[0]; b.wy = spin[1]; b.wz = spin[2];
      if (!b.mx) b.vx = 0; if (!b.my) b.vy = 0; if (!b.mz) b.vz = 0;
      if (flat || L.includes('rx')) b.wx = 0; if (flat || L.includes('ry')) b.wy = 0; if (L.includes('rz')) b.wz = 0;
      b.g = d.gravity; b.drag = d.drag; b.spinDrag = d.spinDrag; b.still = false; b.asleep = !!e._.z;
      if (b.asleep && (r.moved || b.vx || b.vy || b.vz || b.wx || b.wy || b.wz || e._.calm !== this.pull(r) || this.wheels.stir(r))) {
        b.asleep = false;
        this.world.rouse(e);
      }
    } else if (r.kind === 'character') { [b.vx, b.vy, b.vz] = e._.want || e.character.vel; b.glide = true; }
    else if (r.kind === 'kinematic' && e._.at) {
      const p = v.sub(r.p, e._.at);
      if (v.len(p) < 2) {
        [b.vx, b.vy, b.vz] = v.scale(p, 1 / dt);
        const dq = quat.mul(r.q, quat.conj(e._.aq)), s = (dq[3] < 0 ? -2 : 2) / dt;
        b.wx = dq[0] * s;
        b.wy = dq[1] * s;
        b.wz = dq[2] * s;
      }
    }
    return b;
  }

  /** Fingerprint of what could set a resting body in motion: gravity, its own settings, its joint and the zones it is in. */
  pull(r) {
    const { body: b, joint } = r.e, zones = this.zones.mark(r), own = hash(hash(hash(0, this.world.gravity), [b.gravity, b.mass, b.friction, b.lock, b.ignore]), joint);
    return zones ? hash(own, zones) : own;
  }

  /** Bodies that touch sleep and wake together. gone are the pairs that stopped touching. */
  sleep(gone) {
    const { recs } = this, dyn = this.dyn = recs.filter((r) => r.kind === 'dynamic'), root = this.root = new Int32Array(recs.length);
    if (!dyn.length) return;
    for (let i = 0; i < root.length; i++) root[i] = i;
    const find = (i) => { while (root[i] !== i) i = root[i]; return i; };
    const join = (a, b) => { a = find(a); b = find(b); if (a < b) root[b] = a; else root[a] = b; };
    const awake = new Uint8Array(recs.length), pushes = (r) => r.kind !== 'dynamic' && (r.moved && r.kind !== 'character' || r.b.vx || r.b.vy || r.b.vz || r.b.wz);
    const L = this.links, wake = (r) => { if (r?.kind === 'dynamic') awake[find(r.i)] = 1; };
    for (let k = 0; k < L.p.length; k++) if (!L.p[k].trig && L.a[k].kind === 'dynamic' && L.b[k].kind === 'dynamic') join(L.a[k].i, L.b[k].i);
    for (const r of dyn) if (r.e.joint?.to) { const o = this.world.get(r.e.joint.to, r.e), other = o && this.rec(o.id); if (other?.kind === 'dynamic') join(r.i, other.i); }
    for (const r of dyn) if (!r.b.asleep) awake[find(r.i)] = 1;
    for (let k = 0; k < L.p.length; k++) {
      const a = L.a[k], b = L.b[k], was = L.was[k];
      if (!L.p[k].trig) { if (pushes(a)) wake(b); if (pushes(b)) wake(a); } else if (was && !was.trig) { wake(a); wake(b); }
    }
    for (const [, p] of gone) if (!p.trig) { wake(this.rec(p.a)); wake(this.rec(p.b)); }
    for (const r of dyn) { root[r.i] = find(r.i); if (r.b.asleep && awake[root[r.i]]) { r.b.asleep = false; this.world.rouse(r.e); } }
  }

  joint(r) {
    const e = r.e, s = e.joint, o = s.to ? this.world.get(s.to, e) : null;
    if (s.to && !o) return null;
    let A = o && this.rec(o.id)?.b;
    if (!A) { A = makeSolverBody(0); if (o) { const t = this.world.xform(o); [A.px, A.py, A.pz] = t.p; A.q = A.q0 = t.q; } }
    const B = r.b;
    if (!e._.jr) {
      const lb = v.sub(s.anchor, r.com), at = v.add([B.px, B.py, B.pz], quat.rotate(B.q, lb)), base = [A.px, A.py, A.pz];
      const la = s.toAnchor ? (o ? v.sub(s.toAnchor, this.cache.get(o.id)?.kind === 'dynamic' ? this.cache.get(o.id).com : [0, 0, 0]) : s.toAnchor) : quat.rotate(quat.conj(A.q), v.sub(at, base));
      const far = v.add(base, quat.rotate(A.q, la));
      e._.jr = { la, lb, axis: v.norm(s.axis), rel: quat.mul(quat.conj(A.q), B.q), len: s.length || v.dist(at, far), warm: [] };
    }
    const J = e._.jr;
    return { A, B, spec: s, la: J.la, lb: J.lb, axis: J.axis, rel: J.rel, len: s.length || J.len, warm: J.warm, ref: J };
  }

  /** Mark the solver bodies that something holds up from below. */
  standing(contacts) {
    const [x, y, z] = this.up;
    for (const { pair, c, A, B } of contacts) {
      if (!pair.on) continue;
      const lift = c.nx * x + c.ny * y + c.nz * z;
      if (lift > STEEP) B.held = true; else if (lift < -STEEP) A.held = true;
    }
  }

  finish(contacts, now, old, gone, joints, charHits, nPairs) {
    const w = this.world, { solver } = this;
    for (const J of joints) J.ref.warm = J.warm;
    const struck = new Map(); // how hard new pairs hit, which only this tick's events need
    for (const { pair: p, c, at, news } of contacts) {
      p.pts.push(c.id, solver.normal(at), solver.across(at), solver.aside(at));
      if (!(solver.peak(at) > 0 || c.s <= 0.005)) continue;
      p.on = true;
      if (!news) continue;
      const speed = Math.max(0, -solver.met(at)), known = struck.get(p);
      if (!known || speed > known.speed) struck.set(p, { point: [c.x, c.y, c.z], normal: [c.nx, c.ny, c.nz], speed });
    }
    this.standing(contacts);
    for (const r of this.dyn) {
      const b = r.b, e = r.e;
      if (b.asleep) continue;
      const q = b.q, com = [b.px + b.dx, b.py + b.dy, b.pz + b.dz], p = isOff(r.com) ? v.sub(com, quat.rotate(q, r.com)) : com, vel = [b.vx, b.vy, b.vz], spin = [b.wx, b.wy, b.wz];
      if (!Number.isFinite(p[0] + p[1] + p[2] + q[0] + q[1] + q[2] + q[3] + vel[0] + vel[1] + vel[2] + spin[0] + spin[1] + spin[2])) {
        e.body.vel = [0, 0, 0];
        e.body.spin = [0, 0, 0];
        w.log.push({ type: 'error', text: `physics: ${e.name} got a non-finite position or velocity and was stopped`, entity: e.name });
        continue;
      }
      e.pos = p; e.q = q; e.body.vel = vel; e.body.spin = spin;
      r.slow = v.len(vel) < SLEEP_SPEED && v.len(spin) < SLEEP_SPEED;
      e._.rest = Math.min(CALMEST, Math.max(0, (e._.rest || 0) + (r.slow ? 1 : -TWITCH))); // in a large heap something always twitches
      e._.stay = b.held && v.len(vel) < LEAVING ? (e._.spot && stays(e._.spot, p, q) ? e._.stay + 1 : 1) : 0;
      if (e._.stay < 2) e._.spot = e._.stay ? [...p, ...q] : null;
      const dropped = e._.ground && !b.held;
      e._.quiet = r.slow ? (dropped ? 0 : e._.quiet || 0) + 1 : 0;
      e._.ground = b.held ? 1 : 0;
    }
    this.settle();
    for (const r of this.recs) if (r.moved || (r.kind === 'dynamic' && !r.b.asleep)) {
      const t = this.world.xform(r.e);
      r.e._.at = [...t.p];
      r.e._.aq = [...t.q];
      r.e._.look = r.look;
    }
    const L = this.links;
    for (const h of charHits) {
      const key = pairKey(h.a, h.b), known = now.get(key);
      if (known?.on) continue;
      const p = { key, a: Math.min(h.a, h.b), b: Math.max(h.a, h.b), trig: false, on: true, pts: known?.pts || [] }, i = known ? L.p.indexOf(known) : L.p.length;
      now.set(key, p); struck.set(p, { point: h.point, normal: h.a < h.b ? h.normal : v.scale(h.normal, -1), speed: h.speed });
      L.p[i] = p; if (!known) L.was[i] = old.get(key);
    }
    w.pairs = now;
    this.events = this.changes(now, old, gone, struck);
    this.stats = { bodies: this.recs.length, pairs: nPairs, contacts: contacts.length, asleep: this.dyn.filter((r) => r.e._.z).length };
  }

  /** What began and what ended with this step, in the order of the pairs. */
  changes(now, old, gone, struck) {
    const { p: P, was: W } = this.links, events = [], live = (p) => !!p && (p.trig || p.on);
    let apart = false;
    for (let k = 0; k < P.length; k++) {
      const p = P[k], was = W[k];
      if (p.trig ? !was?.trig : p.on && !was?.on) events.push({ type: p.trig ? 'enter' : 'hit', a: p.a, b: p.b, hit: struck.get(p) });
      if (live(was) && !live(p)) apart = true;
    }
    for (const [k, p] of apart ? old : gone) if (live(p) && !live(now.get(k))) events.push({ type: 'exit', a: p.a, b: p.b });
    return events;
  }

  /** Put islands to sleep in which everything is slow, and has been for most of the time lately. What nothing holds may only be turning round in the air, so that has to be slow for longer. */
  settle() {
    const { root, dyn } = this, calm = new Float64Array(root.length).fill(Infinity);
    for (const r of dyn) if (!r.b.asleep) calm[root[r.i]] = Math.min(calm[root[r.i]], r.e._.stay >= SPOT_TICKS ? CALMEST : r.e._.quiet >= (r.b.held ? HELD_TICKS : SLEEP_TICKS) ? r.e._.rest : 0);
    for (const r of dyn) if (!r.b.asleep && calm[root[r.i]] >= SLEEP_TICKS) {
      const { e } = r;
      e._.z = true;
      e._.calm = this.pull(r);
      e.body.vel = [0, 0, 0];
      e.body.spin = [0, 0, 0];
    }
  }

  // --- queries ----------------------------------------------------------
  /** Nearest thing along a ray: {entity, point, normal, dist} or null. */
  raycast(from, dir, max = 1000, { ignore = [], triggers = false, tag } = {}) {
    this.refreshIfStale();
    const skip = [].concat(ignore), hit = this.cast(from, v.norm(dir), max, (r) => (!r.trigger || triggers) && (!tag || r.e.is(tag)) && !skip.some((s) => s === r.e || (typeof s === 'string' && r.e.is(s))));
    return hit && { entity: hit.rec.e, dist: hit.dist, normal: hit.normal, point: hit.point };
  }
  /** A number that changes whenever ground() could answer differently, for things with this tag or for all. */
  groundMark(tag) {
    this.refreshIfStale();
    let h = 7; const add = (x) => { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + Math.round(x * 1024) | 0; };
    for (const r of this.recs) if (isGround(r)) { add(r.id); add(r.look); for (const x of r.p) add(x); for (const x of r.q) add(x * 8); add(!tag || r.e.is(tag) ? 1 : 2); }
    return h;
  }
  /** Like raycast, but only what never moves can be met. */
  ground(from, dir, max) {
    this.refreshIfStale();
    const hit = this.cast(from, dir, max, isGround);
    return hit && { entity: hit.rec.e, normal: hit.normal, point: hit.point };
  }
  /** The nearest collider of those that suit along a ray of length 1 times max, as things stand: {rec, dist, normal, point} or null. among: the only ones it can meet, if that is known. */
  cast(from, d, max, suits, among) {
    const few = among || this.recs.length < FEW || max / STRIDE > this.recs.length, seen = new Set();
    let best = null, first = 0;
    const look = (r) => {
      if (!r.e.alive || !rayBox(from, d, r.lo, r.hi, best ? best.dist : max) || !suits(r)) return;
      for (const c of r.cols) {
        const h = this.rayCol(from, d, c, best ? best.dist : max);
        if (h && h.t <= max && (!best || h.t < best.dist || (h.t === best.dist && r.i < first))) { best = { rec: r, dist: h.t, normal: h.n, point: v.add(from, v.scale(d, h.t)) }; first = r.i; }
      }
    };
    if (few) { for (const r of among || this.recs) look(r); return best; }
    // In a big world, walk along the ray a stretch at a time and stop at the first hit.
    for (let t = 0; t < max && !(best && best.dist < t); t += STRIDE) {
      const a = v.add(from, v.scale(d, t)), b = v.add(from, v.scale(d, Math.min(max, t + STRIDE)));
      for (const r of this.near.within(a.map((x, i) => Math.min(x, b[i])), a.map((x, i) => Math.max(x, b[i])), 0)) if (!seen.has(r)) { seen.add(r); look(r); }
    }
    return best;
  }
  /** Where a ray meets one shape: {t, n} or null. Beyond far it needn't look. */
  rayCol(o, d, c, far) {
    if (c.t === 'hull') {
      let t0 = 0, t1 = Infinity, f = -1;
      for (let i = 0, k = 0; i < c.H.D.length; i++, k += 3) {
        const den = c.H.N[k] * d[0] + c.H.N[k + 1] * d[1] + c.H.N[k + 2] * d[2], s = c.H.D[i] - (c.H.N[k] * o[0] + c.H.N[k + 1] * o[1] + c.H.N[k + 2] * o[2]);
        if (Math.abs(den) < 1e-12) { if (s < 0) return null; continue; }
        const t = s / den;
        if (den < 0) { if (t > t0) { t0 = t; f = k; } } else if (t < t1) t1 = t;
        if (t0 > t1) return null;
      }
      return f < 0 ? null : { t: t0, n: [c.H.N[f], c.H.N[f + 1], c.H.N[f + 2]] };
    }
    if (c.t === 'round') return rayCapsule(o, d, c.P, c.r);
    const inv = quat.conj(c.q), a = quat.rotate(inv, v.sub(o, c.p)), to = quat.rotate(inv, d), b = v.add(a, v.scale(to, far + 1e-6));
    let best = null;
    for (const i of c.m.query(Math.min(a[0], b[0]), Math.min(a[2], b[2]), Math.max(a[0], b[0]), Math.max(a[2], b[2]))) {
      if (!passes(c.m, i, a, to)) continue;
      const T = loadTri(c, i), n = [T.N[0], T.N[1], T.N[2]], den = v.dot(n, d);
      if (den > -1e-9) continue;
      const t = (T.D[0] - v.dot(n, o)) / den;
      if (t < 0 || (best && t >= best.t)) continue;
      const p = v.add(o, v.scale(d, t));
      let ok = true;
      for (let e = 0; e < 3 && ok; e++) {
        const a = [T.V[e * 3], T.V[e * 3 + 1], T.V[e * 3 + 2]], k = ((e + 1) % 3) * 3, b = [T.V[k], T.V[k + 1], T.V[k + 2]];
        ok = v.dot(v.cross(v.sub(b, a), v.sub(p, a)), n) >= -1e-9;
      }
      if (ok) best = { t, n };
    }
    return best;
  }
  /** Entities whose collider is within radius of a point. */
  overlap(at, radius, { tag, triggers = true } = {}) {
    this.refreshIfStale();
    const ball = { t: 'round', r: radius, P: Float64Array.of(...at, ...at), lo: at.map((x) => x - radius), hi: at.map((x) => x + radius) };
    return this.near.within(ball.lo, ball.hi, 0).filter((r) => (triggers || !r.trigger) && (!tag || r.e.is(tag)) && r.e.alive && r.cols.some((c) => this.touch(c, ball, 0).length)).map((r) => r.e);
  }
  /** Queries see poses as of the first query this tick, or right after physics has run. */
  refreshIfStale() { if (this.at !== this.world.tick) { this.refresh(); this.at = this.world.tick; } }
  /** Forget derived data; call after the world was replaced or physics moved things. */
  stale() { this.at = -1; }
}

/** What a collider's shape depends on, kept as copies so in-place edits are noticed. */
function signature(e) {
  if (e.tilemap) return { rows: [...e.tilemap.rows], tile: e.tilemap.tile };
  if (e.character) return { r: e.character.radius, h: e.character.height };
  return { shape: e.body.shape, trigger: e.body.trigger, size: [...e.body.size], offset: [...e.body.offset], mesh: e.mesh?.shape, mSize: e.mesh && [...e.mesh.size], sSize: e.sprite && [...e.sprite.size] };
}
function sameShape(g, e) {
  if (e.tilemap) { const a = e.tilemap.rows; return g.rows?.length === a.length && g.tile === e.tilemap.tile && !differs(a, g.rows); }
  if (e.character) return g.r === e.character.radius && g.h === e.character.height;
  const b = e.body, m = e.mesh, s = e.sprite;
  return g.shape === b.shape && g.trigger === b.trigger && g.mesh === m?.shape && !g.mSize === !m && !g.sSize === !s && !differs(b.size, g.size) && !differs(b.offset, g.offset) && !(m && differs(m.size, g.mSize)) && !(s && differs(s.size, g.sSize));
}
/** A solver body as it is before anything moves it. */
function still(b) {
  b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = b.dx = b.dy = b.dz = 0; b.asleep = b.glide = b.held = b.pushed = false;
  return b;
}
/** Whether a body is still at a spot, [x, y, z and a rotation]. */
function stays(s, p, q) {
  const x = p[0] - s[0], y = p[1] - s[1], z = p[2] - s[2], same = q[0] * s[3] + q[1] * s[4] + q[2] * s[5] + q[3] * s[6];
  return x * x + y * y + z * z < SPOT * SPOT && 1 - same * same < SPOT_TURN * SPOT_TURN;
}
/** Whether a shape sits beside its entity's position rather than on it. */
const isOff = (lp) => lp[0] !== 0 || lp[1] !== 0 || lp[2] !== 0;
const differs = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true; return false; };
const elsewhere = (a, b) => a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2], turned = (a, b) => elsewhere(a, b) || a[3] !== b[3];
const flip = (cs) => cs.map((c) => ({ ...c, nx: -c.nx, ny: -c.ny, nz: -c.nz }));
/**
 * What new points of a pair begin with: the load of those that are gone, shared out. When a box rocks from a face onto an edge
 * the points are others, but what lies on them weighs as much as before; without this a heap gives way for a tick and never comes to rest.
 */
function inherited(pts, got) {
  let load = 0, fresh = 0;
  for (let i = 0; i < pts.length; i += 4) if (!got.some((c) => c.id === pts[i])) load += pts[i + 1];
  if (!(load > 0)) return null;
  for (const c of got) if (warmOf(pts, c.id) < 0) fresh++;
  return fresh ? [load / fresh, 0, 0] : null;
}
/** Where the last impulses of a contact are among a pair's points, or -1. */
/** The id of a contact between two parts of a pair a tick ago, or -1. Ids of these parts start at part. */
function lastOf(pts, part) { for (let i = 0; i < pts.length; i += 4) if (pts[i] >= part && pts[i] < part + PART) return pts[i] - part; return -1; }
function warmOf(pts, id) { for (let i = 0; i < pts.length; i += 4) if (pts[i] === id) return i + 1; return -1; }
function rayBox(o, d, lo, hi, max) {
  let t0 = 0, t1 = max;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-12) { if (o[i] < lo[i] || o[i] > hi[i]) return false; continue; }
    const a = (lo[i] - o[i]) / d[i], b = (hi[i] - o[i]) / d[i];
    t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
  }
  return t0 <= t1;
}
function rayCapsule(o, d, P, r) {
  const a = [P[0], P[1], P[2]], ba = [P[3] - P[0], P[4] - P[1], P[5] - P[2]], oa = v.sub(o, a), baba = v.dot(ba, ba);
  const ball = (c) => {
    const oc = v.sub(o, c), b = v.dot(oc, d), k = v.dot(oc, oc) - r * r, h = b * b - k;
    if (h < 0) return null;
    const t = -b - Math.sqrt(h);
    return t < 0 ? null : { t, n: v.norm(v.sub(v.add(o, v.scale(d, t)), c)) };
  };
  if (baba > 1e-12) {
    const bard = v.dot(ba, d), baoa = v.dot(ba, oa), rdoa = v.dot(d, oa), A = baba - bard * bard, B = baba * rdoa - baoa * bard, C = baba * v.dot(oa, oa) - baoa * baoa - r * r * baba, h = B * B - A * C;
    if (h < 0) return null;
    if (A > 1e-12) {
      const t = (-B - Math.sqrt(h)) / A, y = baoa + t * bard;
      if (t >= 0 && y > 0 && y < baba) { const p = v.add(o, v.scale(d, t)); return { t, n: v.norm(v.sub(p, v.add(a, v.scale(ba, y / baba)))) }; }
    }
    const e0 = ball(a), e1 = ball(v.add(a, ba));
    return !e0 ? e1 : !e1 ? e0 : e0.t < e1.t ? e0 : e1;
  }
  return ball(a);
}
