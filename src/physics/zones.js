import { v, quat, clamp, damp, PI } from '../core/math.js';
import { hash } from '../core/state.js';
import { shove } from './solver.js';

/** How much water slows things down unless its zone says so. */
const WATER_DRAG = 2;
/** Closer than this to the centre of a pull it weakens, so that things settle there rather than tremble. */
const CORE = 0.5;
/** A middle that is less than this away from the origin counts as in it. */
const OFF = 1e-6;
/** With this much of a character under water it swims. */
export const DEEP = 0.7;
/** Two layers of cells tell which end of a thing is under, so that rafts right themselves. */
const CELLS = [-0.5, 0.5], NONE = [0, 0, 0], ENDLESS = 1e9;

/** Places in the world where other forces are at work: water, wind, currents, weightlessness, magnets. */
export class Zones {
  constructor(world) { this.world = world; this.list = []; }
  clear() { if (this.list.length) this.list = []; }
  add(e) {
    const z = e.zone, { p, q, s } = this.world.xform(e), water = z.kind === 'water', own = z.size[0] || z.size[1] || z.size[2];
    const size = own ? z.size : e.mesh ? e.mesh.size : e.sprite ? [...e.sprite.size, 1] : [1, 1, 1];
    const half = size.map((x, i) => (i === 2 && this.world.flat ? ENDLESS : Math.abs(x * s[i]) / 2)), axes = [[half[0], 0, 0], [0, half[1], 0], [0, 0, half[2]]].map((a) => quat.rotate(q, a));
    const round = z.shape === 'sphere' ? Math.max(half[0], half[1], this.world.flat ? 0 : half[2]) : 0, reach = [0, 1, 2].map((i) => round || Math.abs(axes[0][i]) + Math.abs(axes[1][i]) + Math.abs(axes[2][i]));
    this.list.push({ z, p, inv: quat.conj(q), flat: this.world.flat, half, round, lo: v.sub(p, reach), hi: v.add(p, reach), water, density: water ? z.density : 0, drag: z.drag ?? (water ? WATER_DRAG : 0),
      flow: quat.rotate(q, z.flow), push: quat.rotate(q, z.push), mark: hash(hash(0, { ...z }), [p, q, size, s, e.id]) });
  }
  /** The zones a collider reaches into. */
  near(r) {
    const flat = this.world.flat;
    return this.list.filter((z) => z.lo[0] < r.hi[0] && z.hi[0] > r.lo[0] && z.lo[1] < r.hi[1] && z.hi[1] > r.lo[1] && (flat || (z.lo[2] < r.hi[2] && z.hi[2] > r.lo[2])) && (!z.z.only.length || z.z.only.some((t) => r.e.is(t))));
  }
  /** Changes whenever the zones around a resting body do; 0 without any. */
  mark(r) {
    let h = 0;
    if (this.list.length) for (const z of this.near(r)) h = hash(h, z.mark);
    return h;
  }

  /** What the zones do to a dynamic body, as accelerations of its solver body. */
  act(r, b, dt) {
    if (!this.list.length) return;
    const zones = this.near(r);
    if (!zones.length) return;
    const { mass, vel, spin, gravity } = r.e.body, bulk = (r.bulk ??= r.poise ? bulkOfAll(r) : bulkOf(r.shapes[0])), g = this.world.gravity, edges = halves(r.q, bulk.half), middle = bulk.mid && quat.rotate(r.q, bulk.mid);
    const sum = { f: [0, 0, 0], t: [0, 0, 0] }, layers = this.world.flat ? [0] : CELLS, each = 1 / (layers.length * 4), com = [b.px, b.py, b.pz];
    for (const x of CELLS) for (const y of CELLS) for (const l of layers) {
      // Where the cell will be a tick from now: judged by where it is, very light things in dense water would bounce higher and higher.
      const cellAt = add3(edges, x, y, l), arm = middle ? v.add(cellAt, middle) : cellAt, moving = v.add(vel, v.cross(spin, arm)), at = v.add(v.add(com, arm), v.scale(moving, dt)), cell = this.world.flat ? [v.scale(edges[0], 0.5), v.scale(edges[1], 0.5), edges[2]] : edges.map((e) => v.scale(e, 0.5));
      for (const z of zones) {
        const k = share(z, at, cell);
        if (!k) continue;
        let a = v.add(field(z, at, g, gravity), v.scale(v.sub(z.flow, moving), damp(z.drag, dt) / dt));
        if (z.density) a = v.add(a, v.scale(g, -lift(z.density * bulk.volume / mass, g, cell, dt)));
        push(sum, v.scale(a, k * each * mass), arm);
      }
    }
    shove(b, mass, sum.f, sum.t);
  }

  /** The surroundings of a walking character: how far under water it is, what carries and what pushes it. */
  around(r) {
    if (!this.list.length) return CALM;
    const { r: rad, hh } = r.shapes[0], out = { ...CALM, push: [...NONE], flow: [...NONE] }, g = this.world.gravity;
    for (const z of this.near(r)) {
      const k = share(z, r.p, [[rad, 0, 0], [0, hh + rad, 0], [0, 0, rad]]);
      if (z.water && k > out.under) { out.under = k; out.drag = z.drag; }
      out.push = v.add(out.push, v.scale(field(z, r.p, g, 0), k));
      out.weight += (z.z.gravity - 1) * k;
      if (z.drag > 0) out.flow = v.add(out.flow, v.scale(z.flow, Math.min(1, k / DEEP)));
    }
    return out;
  }
}
const CALM = { under: 0, drag: 0, push: NONE, flow: NONE, weight: 1 };

/** The way from a to b, which has no depth in 2D. */
const between = ({ flat }, a, b) => (flat ? [b[0] - a[0], b[1] - a[1], 0] : v.sub(b, a));
/** The accelerations that don't depend on what a thing is made of or how it moves. */
function field(z, at, g, weight) {
  const more = (z.z.gravity - 1) * weight, out = [z.push[0] + g[0] * more, z.push[1] + g[1] * more, z.push[2] + g[2] * more];
  if (!z.z.pull) return out;
  const d = between(z, at, z.p), l = v.len(d);
  return l > 1e-6 ? v.add(out, v.scale(d, z.z.pull * Math.min(1, l / CORE) / l)) : out;
}
/** How many times its own weight water holds up. Something very light in dense water would jump about from tick to tick, so its push is softened by how fast it changes with depth. */
function lift(ratio, g, cell, dt) {
  const l = v.len(g), height = l ? 4 * cell.reduce((s, e) => s + Math.abs(v.dot(e, g)), 0) / l : 0;
  return height > 1e-9 ? ratio / (1 + ratio * l * dt * dt / height) : 0;
}
/** How much of a box, given by its middle and its half edges, lies in a zone: 0 to 1. */
function share(z, at, edges) {
  if (z.round) return clamp((z.round - v.len(between(z, z.p, at))) / (2 * Math.max(...(z.flat ? edges.slice(0, 2) : edges).map(v.len))) + 0.5);
  const d = quat.rotate(z.inv, v.sub(at, z.p)), own = edges.map((e) => quat.rotate(z.inv, e));
  let k = 1;
  for (let i = 0; i < 3; i++) {
    const e = Math.abs(own[0][i]) + Math.abs(own[1][i]) + Math.abs(own[2][i]), in0 = Math.max(d[i] - e, -z.half[i]), in1 = Math.min(d[i] + e, z.half[i]);
    if (in1 <= in0) return 0;
    k *= (in1 - in0) / (2 * e);
  }
  return k;
}
const halves = (q, h) => [[h[0], 0, 0], [0, h[1], 0], [0, 0, h[2]]].map((e) => quat.rotate(q, e));
const add3 = (e, x, y, z) => [0, 1, 2].map((i) => e[0][i] * x + e[1][i] * y + e[2][i] * z);
/** Add a force that acts at arm from the middle. */
function push(sum, f, arm) { sum.f = v.add(sum.f, f); sum.t = v.add(sum.t, v.cross(arm, f)); }

/** The same for a body of several shapes, whose middle is told from where it balances. */
function bulkOfAll({ shapes, com, poise }) {
  const all = shapes.map((s) => { const { half, mid } = bulkOf(s), at = mid ? v.add(s.lp, mid) : s.lp; return [v.sub(at, half), v.add(at, half)]; });
  const lo = [0, 1, 2].map((i) => Math.min(...all.map((x) => x[0][i]))), hi = [0, 1, 2].map((i) => Math.max(...all.map((x) => x[1][i]))), mid = v.sub(v.scale(v.add(lo, hi), 0.5), com);
  return { half: v.scale(v.sub(hi, lo), 0.5), mid: v.len(mid) > OFF ? mid : null, volume: poise.volume };
}
/** Half extents and volume of a collider's shape, and its middle if that is not where its entity is. */
function bulkOf(s) {
  if (s.t === 'round') return { half: (s.up || [0, 1, 0]).map((x) => Math.abs(x) * s.hh + s.r), volume: PI * s.r * s.r * (4 / 3 * s.r + 2 * s.hh) };
  const { V, F } = s.h, at = (i) => [V[i * 3], V[i * 3 + 1], V[i * 3 + 2]], lo = at(0), hi = at(0);
  for (let i = 0; i < V.length; i++) { lo[i % 3] = Math.min(lo[i % 3], V[i]); hi[i % 3] = Math.max(hi[i % 3], V[i]); }
  const mid = v.scale(v.add(lo, hi), 0.5);
  let volume = 0;
  for (const loop of F) for (let i = 2; i < loop.length; i++) volume += v.dot(at(loop[0]), v.cross(at(loop[i - 1]), at(loop[i]))) / 6;
  return { half: v.scale(v.sub(hi, lo), 0.5), mid: v.len(mid) > OFF ? mid : null, volume: Math.abs(volume) };
}
