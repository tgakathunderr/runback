import { v, quat, mat4, tan, DEG } from '../core/math.js';
import { getMesh, meshBounds } from '../assets/mesh.js';
import { shakeOffset } from '../systems/systems.js';

const HUGE = 60;
/** Extents of everything drawn, ignoring very large floors when anything else exists. */
export function sceneBounds(world) {
  const small = nothing(), large = nothing();
  for (const e of world.list) {
    const b = e.alive && entityBounds(world, e);
    if (!b) continue;
    const { lo, hi } = b, all = hi[0] - lo[0] < HUGE && hi[1] - lo[1] < HUGE && hi[2] - lo[2] < HUGE ? small : large;
    all.empty = false;
    for (let k = 0; k < 3; k++) { if (lo[k] < all.lo[k]) all.lo[k] = lo[k]; if (hi[k] > all.hi[k]) all.hi[k] = hi[k]; }
  }
  const { lo, hi, empty } = small.empty ? large : small;
  return empty ? { lo: [-5, -5, -5], hi: [5, 5, 5], empty } : { lo, hi };
}
const nothing = () => ({ lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], empty: true });
/** World-space box around what an entity draws, or null when it draws nothing. */
export function entityBounds(world, e) {
  const t = world.xform(e);
  let lo, hi;
  if (e.mesh) {
    const b = meshBounds(getMesh(world.bundle, e.mesh.shape, e.mesh.size));
    lo = v.mul(b.lo, e.mesh.size);
    hi = v.mul(b.hi, e.mesh.size);
  }
  else if (e.sprite) { const [w, h] = e.sprite.size; lo = [-w / 2, -h / 2, 0]; hi = [w / 2, h / 2, 0]; }
  else if (e.tilemap) {
    const m = e.tilemap, w = Math.max(0, ...m.rows.map((r) => r.length)) * m.tile, h = m.rows.length * m.tile;
    lo = [0, 0, m.plane === 'xy' ? -m.depth / 2 : 0];
    hi = m.plane === 'xy' ? [w, h, m.depth / 2] : [w, m.depth, h];
  }
  else return null;
  return boxAround(mat4.compose(t.p, t.q, t.s), lo, hi);
}
/** The box along the axes around a box that a matrix has turned. */
export function boxAround(m, lo, hi) {
  const a = [0, 0, 0], b = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    let mid = m[12 + k], half = 0;
    for (let i = 0; i < 3; i++) { const x = m[i * 4 + k]; mid += x * (lo[i] + hi[i]) / 2; half += Math.abs(x) * (hi[i] - lo[i]) / 2; }
    a[k] = mid - half; b[k] = mid + half;
  }
  return { lo: a, hi: b };
}

/** The scene's camera, or a custom or automatic one. */
export function pickCamera(world, view, pose, aspect, player) {
  const base = { fov: 60, near: 0.1, far: 300, ortho: 0 };
  if (view) {
    if (typeof view === 'string') return autoView(world, view, aspect, base);
    const p = view.pos || [8, 8, 8], look = typeof view.look === 'string' ? world.get(view.look)?.worldPos : view.look;
    return { ...base, ...view, p, far: 500, q: world.flat && !view.look ? quat.id() : lookFrom(p, look || [0, 0, 0]) };
  }
  const e = world.camera(player);
  if (!e) return autoView(world, world.flat ? 'front' : 'auto', aspect, base);
  const t = pose(e), c = e.camera, k = shakeOffset(world, c);
  return { ...base, fov: c.fov, near: c.near, far: c.far, ortho: c.ortho || (world.flat ? 7 : 0), p: v.add(t.p, quat.rotate(t.q, k)), q: t.q, name: e.name };
}
const lookFrom = (p, to) => {
  const d = v.sub(p, to), flatDir = Math.abs(d[0]) + Math.abs(d[2]) < 1e-6;
  return flatDir ? quat.look(d, [0, 0, -1]) : quat.look(d);
};
export const VIEWS = ['camera', 'auto', 'top', 'front', 'side'];
function autoView(world, kind, aspect, base) {
  const { lo, hi } = sceneBounds(world), c = v.lerp(lo, hi, 0.5), d = v.sub(hi, lo), pad = 1.12;
  const fit = (w, h) => Math.max(h / 2, w / 2 / aspect, 1) * pad;
  if (kind === 'top') return { ...base, ortho: fit(d[0], d[2]), far: 1000, p: [c[0], hi[1] + 50, c[2]], q: quat.euler([-90, 0, 0]) };
  if (kind === 'front') return { ...base, ortho: fit(d[0], d[1]), far: 1000, p: [c[0], c[1], hi[2] + 50], q: quat.id() };
  if (kind === 'side') return { ...base, ortho: fit(d[2], d[1]), far: 1000, p: [hi[0] + 50, c[1], c[2]], q: quat.euler([0, 90, 0]) };
  const r = Math.max(3, v.len(d) / 2), p = v.add(c, v.scale(v.norm([0.55, 0.6, 1]), r / tan(27 * DEG)));
  return { ...base, far: r * 12 + 200, p, q: lookFrom(p, c) };
}
