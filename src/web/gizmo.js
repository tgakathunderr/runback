import { v, quat, mat4, tan, atan2, sin, cos, PI, DEG } from '../core/math.js';

/** Between the pointer and the scene: rays, and the handles on a chosen thing. Places on the picture are [x, y] from 0 to 1, from the top left. */

/** Handles are this long, as a part of the height of the picture. */
const REACH = 0.17, RING = 0.8, SEGMENTS = 40, AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const TOO_STEEP = 1e-3;

/** Where the eye looks through a place on the picture. Without perspective, what lies before `from` counts as well. */
export function eyeRay(f, x, y) {
  const { p, q, ortho, fov } = f.cam, nx = 2 * x - 1, ny = 1 - 2 * y;
  if (ortho > 0) return { from: v.add(p, quat.rotate(q, [nx * ortho * f.aspect, ny * ortho, 0])), dir: quat.rotate(q, [0, 0, -1]), both: true };
  const t = tan(fov * DEG / 2);
  return { from: p, dir: v.norm(quat.rotate(q, [nx * t * f.aspect, ny * t, -1])) };
}
/** Where a point of the world is on the picture, or null behind the camera. */
export function toScreen(f, p) {
  const [x, y, , w] = mat4.point(f.vp, p);
  return w > 1e-6 ? [(x / w + 1) / 2, (1 - y / w) / 2] : null;
}
/** How far along an axis through P the pointer is, or null when the axis points at the eye. */
export function alongAxis({ from, dir }, P, axis) {
  const b = v.dot(axis, dir), w = v.sub(P, from), k = 1 - b * b;
  return k < TOO_STEEP ? null : (b * v.dot(dir, w) - v.dot(axis, w)) / k;
}
/** Where the pointer meets a plane through P, or null. */
export function onPlane({ from, dir, both }, P, normal) {
  const k = v.dot(dir, normal), t = Math.abs(k) < TOO_STEEP ? NaN : v.dot(v.sub(P, from), normal) / k;
  return Number.isNaN(t) || (t < 0 && !both) ? null : v.add(from, v.scale(dir, t));
}
/** Degrees that the pointer went around an axis through P between two places on the picture. */
export function turnOf(f, P, axis, a, b) {
  const [p, q] = [a, b].map(([x, y]) => onPlane(eyeRay(f, x, y), P, axis));
  if (!p || !q) return 0;
  const u = v.sub(p, P), w = v.sub(q, P);
  return atan2(v.dot(axis, v.cross(u, w)), v.dot(u, w)) / DEG;
}
/** The nearest multiple of step, without the crumbs of binary fractions. 0 keeps two or three digits. */
export const snapped = (x, step) => { const y = step > 0 ? Math.round(x / step) * step : x; return Math.round(y * 1000) / 1000 || 0; };

/** Lines to draw and hold: {axis, dir, points}. q turns them with the thing, for making it larger along its own sides. */
export function handlesOf(f, P, mode, flat, q = quat.id()) {
  const { ortho, fov } = f.cam, depth = v.dot(v.sub(P, f.cam.p), quat.rotate(f.cam.q, [0, 0, -1])), long = 2 * REACH * (ortho > 0 ? ortho : depth * tan(fov * DEG / 2));
  if (!(long > 0)) return [];
  const names = mode === 'turn' ? (flat ? ['z'] : ['x', 'y', 'z']) : flat ? ['x', 'y'] : ['x', 'y', 'z'];
  return names.map((axis) => {
    const dir = quat.rotate(q, AXES[axis]), at = mode === 'turn' ? ring(P, dir, long * RING) : [P, v.add(P, v.scale(dir, long))];
    return { axis, dir, points: at.map((p) => toScreen(f, p)).filter(Boolean) };
  }).filter((h) => h.points.length > 1);
}
function ring(P, axis, r) {
  const side = v.norm(v.cross(axis, Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), other = v.cross(axis, side);
  return Array.from({ length: SEGMENTS + 1 }, (_, i) => { const a = 2 * PI * i / SEGMENTS; return v.add(P, v.add(v.scale(side, r * cos(a)), v.scale(other, r * sin(a)))); });
}
const corners = (f, { lo, hi }) => Array.from({ length: 8 }, (_, i) => toScreen(f, [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]));
/** Is any of a box in the picture, more than a little at its edge? */
export function inPicture(f, box, margin = 0.06) {
  const c = corners(f, box), seen = c.filter(Boolean);
  if (seen.length < c.length) return seen.length > 0; // it reaches behind the camera, so it is all around
  return [0, 1].every((k) => Math.min(...seen.map((p) => p[k])) < 1 - margin && Math.max(...seen.map((p) => p[k])) > margin);
}
/** Lines around a box along the axes, as pairs of places on the picture. */
export function boxLines(f, box) {
  const c = corners(f, box);
  return c.flatMap((a, i) => [1, 2, 4].filter((k) => !(i & k)).map((k) => [a, c[i | k]])).filter(([a, b]) => a && b);
}
/** Where a ray first enters a box, as {t, axis, side}, or null. */
export function boxHit({ from, dir }, { lo, hi }) {
  let near = 0, far = Infinity, hit = null;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(dir[k]) < 1e-9) { if (from[k] < lo[k] || from[k] > hi[k]) return null; continue; }
    const a = (lo[k] - from[k]) / dir[k], b = (hi[k] - from[k]) / dir[k], t = Math.min(a, b);
    if (t > near) { near = t; hit = { t, axis: k, side: dir[k] > 0 ? -1 : 1 }; }
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? hit : null;
}

/** An entity's place seen from what it hangs on, worked out backwards so that bones count too. */
export function holderOf(world, e) {
  const t = world.xform(e), q = quat.mul(t.q, quat.conj(e.q)), s = t.s.map((x, k) => x / (e.scale[k] || 1));
  return { p: v.sub(t.p, quat.rotate(q, v.mul(s, e.pos))), q, s };
}
/** A movement in the world as the thing's own pos sees it. */
export const localMove = (holder, d) => quat.rotate(quat.conj(holder.q), d).map((x, k) => x / (holder.s[k] || 1));
/** A turn in the world as the thing's own rotation sees it. */
export const localTurn = (holder, q, axis, degrees) => quat.norm(quat.mul(quat.conj(holder.q), quat.mul(quat.axis(axis, degrees * DEG), quat.mul(holder.q, q))));

/** The square of a tilemap at a point given in its own coordinates, as [column, row] with row 0 on top. Rows above the map are negative. */
export function tileAt({ rows, tile, plane }, p) {
  return plane === 'xz' ? [Math.floor(p[0] / tile), Math.floor(p[2] / tile)] : [Math.floor(p[0] / tile), rows.length - 1 - Math.floor(p[1] / tile)];
}
/** At most this many squares are added at once, so that a slip of the hand makes no giant map. */
const GROWTH = 40;
/** The map with one square changed. It grows to the right, and upward (ground plans: downward); other places outside it are left alone. */
export function painted(rows, [c, r], ch, plane) {
  const wide = Math.max(1, ...rows.map((x) => x.length)), up = plane === 'xz' ? 0 : Math.max(0, -r), more = plane === 'xz' ? Math.max(0, r + 1 - rows.length) : 0;
  if (c < 0 || c >= wide + GROWTH || up + more > GROWTH || r + up < 0 || r + up >= rows.length + up + more) return rows;
  const blank = '.'.repeat(wide), all = [...Array(up).fill(blank), ...rows, ...Array(more).fill(blank)];
  return all.map((row, i) => (i === r + up ? row.padEnd(c + 1, '.').slice(0, c) + ch + row.slice(c + 1) : row));
}
