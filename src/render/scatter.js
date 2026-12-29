import { v, quat, hash01, cos, DEG, PI } from '../core/math.js';
import { getMesh, meshBounds } from '../assets/mesh.js';

/** Copies thin out over the last part of the way to where none are drawn, so that no edge shows. */
const THIN = 0.4;
/** Another place is tried this often when one doesn't suit. */
const TRIES = 4;
/** Patches are about this many metres wide. */
const PATCH = 5;
const DOWN = [0, -1, 0], UP = [0, 1, 0];
/** The turn that makes something upright stand along n. */
const tilt = ([x, y, z]) => { const l = 1 / Math.sqrt(x * x + z * z + (1 + y) ** 2 || 1); return [z * l, 0, -x * l, (1 + y) * l]; };
const memory = new WeakMap();

/** 0..1, changing gently from place to place. */
function patches(seed, x, z) {
  const a = x / PATCH, b = z / PATCH, i = Math.floor(a), j = Math.floor(b), ease = (f) => f * f * (3 - 2 * f), at = (p, q) => hash01(seed + 91, i + p, j + q), [s, t] = [ease(a - i), ease(b - j)];
  return (at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) + (at(0, 1) * (1 - s) + at(1, 1) * s) * t;
}
/** Remembers places and says whether a new one is far enough from all of them. */
function keeper(gap) {
  const taken = new Map(), key = (x, z) => `${Math.floor(x / gap)},${Math.floor(z / gap)}`;
  return ([x, , z]) => {
    if (!gap) return true;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b] of taken.get(key(x + i * gap, z + j * gap)) || []) if ((a - x) ** 2 + (b - z) ** 2 < gap * gap) return false;
    const k = key(x, z); taken.set(k, [...(taken.get(k) || []), [x, z]]);
    return true;
  };
}
/** How far the lowest point of the thing is below its middle. */
function footOf(world, e) {
  if (e.mesh) return -meshBounds(getMesh(world.bundle, e.mesh.shape, e.mesh.size)).lo[1] * e.mesh.size[1];
  return e.sprite ? e.sprite.size[1] / 2 : 0;
}
/** Where the copies stand: [{p, q, s}]. The same for the same scene everywhere. */
export function spread(world, e, t) {
  const c = e.scatter, foot = footOf(world, e), free = keeper(c.gap), steepest = cos(c.steep * DEG), flat = world.flat, out = [];
  for (let i = 0; i < c.count; i++) for (let n = 0; n < TRIES; n++) {
    const r = (k) => hash01(c.seed * 131 + n, i, k), away = [(r(1) - 0.5) * c.area[0], c.area[1] / 2, flat ? 0 : (r(2) - 0.5) * c.area[2]], from = v.add(t.p, quat.rotate(t.q, away));
    if (c.patches > 0 && patches(c.seed, from[0], from[2]) < c.patches * 0.7) continue;
    const hit = world.ground?.ground(from, DOWN, c.area[1]);
    if (!hit || (c.on && !hit.entity.is(c.on)) || hit.normal[1] < steepest || !free(hit.point)) continue;
    const size = c.scale[0] + (c.scale[1] - c.scale[0]) * r(3), turn = flat || !c.turn ? t.q : quat.axis(UP, r(4) * 2 * PI), q = c.lean > 0 ? quat.mul(tilt(v.norm(v.lerp(UP, hit.normal, c.lean))), turn) : turn;
    out.push({ p: v.add(hit.point, quat.rotate(q, [0, foot * size * t.s[1] - c.sink, 0])), q, s: v.scale(t.s, size) });
    break;
  }
  return out;
}
/** How many entities' copies are kept at the moment. */
export const remembered = (world) => memory.get(world)?.size ?? 0;
/** Forget the copies of entities that are gone. */
export function tidy(world) {
  const known = memory.get(world);
  if (known) for (const id of known.keys()) if (!world.byId.get(id)?.scatter) known.delete(id);
}
/**
 * Draw an entity's mesh or sprite many times over. look(place, draws) adds the
 * draws of one copy. They are kept until something about them changes.
 */
export function strew(world, e, t, cam, draws, look) {
  if (!memory.has(world)) memory.set(world, new Map());
  const known = memory.get(world), where = `${world.scene}|${world.ground?.groundMark(e.scatter.on)}|${JSON.stringify([e.scatter, t, e.mesh?.shape, e.mesh?.size, e.sprite?.size])}`;
  const old = known.get(e.id), places = old?.where === where ? old.places : spread(world, e, t);
  const how = JSON.stringify([e.mesh, e.sprite, e.mesh?.scroll || e.sprite?.fps ? world.time : 0, e.sprite?.billboard ? cam.q : 0]);
  const all = old?.places === places && old.how === how && !old.all[0]?.some((d) => d.skin) ? old.all : places.map((at) => { const mine = []; look(at, mine); return mine.map((d) => ({ ...d, strewn: true })); });
  known.set(e.id, { where, places, how, all });
  const { far } = e.scatter;
  all.forEach((mine, i) => { if (!far || v.dist(places[i].p, cam.p) < far * (1 - THIN * hash01(e.scatter.seed, i, 9))) draws.push(...mine); });
}
