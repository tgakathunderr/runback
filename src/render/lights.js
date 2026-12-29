import { v, quat, mat4, tan, cos, DEG } from '../core/math.js';
import { sceneBounds } from './camera.js';
import { lin, rgb } from './look.js';

export const MAX_LIGHTS = 24;
export const MAX_SPOT_SHADOWS = 4;
const SPLITS = [0.1, 11, 36, 110], BEHIND = 80, ONE_MAP = 24;

/** The six sides of what a camera or light sees, as [x, y, z, w] with the inside positive. */
export function planes(m) {
  const row = (i) => [m[i], m[4 + i], m[8 + i], m[12 + i]], w = row(3), out = [];
  for (let i = 0; i < 3; i++) for (const s of [1, -1]) { const p = row(i).map((x, k) => w[k] + s * x), l = Math.sqrt(p[0] ** 2 + p[1] ** 2 + p[2] ** 2) || 1; out.push(p.map((x) => x / l)); }
  return out;
}
export const touches = (sides, [x, y, z, r]) => sides.every((p) => p[0] * x + p[1] * y + p[2] * z + p[3] > -r);

/** Collect the sun and the most noticeable lamps, with a shadow map for each that casts one. */
export function addLights(world, f, pose) {
  f.sun = null;
  const lamps = [];
  for (const e of world.list) {
    const l = e.light;
    if (!l || !e.alive || !(l.power > 0)) continue;
    const color = v.scale(lin(rgb(l.color)), l.power), t = pose(e), dir = v.norm(quat.rotate(t.q, l.dir)), spot = l.kind === 'spot';
    if (l.kind === 'sun') f.sun ??= { dir, color, shadow: l.shadow };
    else lamps.push({ p: t.p, color: v.scale(color, 3), range: l.range, dir: spot ? dir : null, cos: spot ? cos(l.angle * DEG) : -1, angle: l.angle, shadow: spot && l.shadow, weight: l.power * l.range / (1 + v.dist(t.p, f.eye)) });
  }
  f.lamps = lamps;
  f.lights = lamps.length > MAX_LIGHTS ? [...lamps].sort((a, b) => b.weight - a.weight).slice(0, MAX_LIGHTS) : lamps;
  const glows = world.settings.bounce > 0 && f.draws.some((d) => d.lit && d.glow > 0);
  if (!f.sun && !f.lights.length && !f.flat && !glows) f.sun = { dir: v.norm([-0.5, -1, -0.35]), color: [1, 1, 1], shadow: true };
  if (f.flat) return;
  if (f.sun) f.sun.maps = f.sun.shadow ? sunMaps(world, f) : [];
  let n = 0;
  for (const l of f.lights) l.map = l.shadow && n < MAX_SPOT_SHADOWS ? { n: n++, vp: mat4.mul(mat4.perspective(Math.min(170, l.angle * 2 + 2), 1, 0.15, l.range), mat4.view(l.p, aim(l.dir))), spread: 2 * tan(Math.min(85, l.angle + 1) * DEG) } : null;
}
const aim = (dir) => (Math.abs(dir[1]) > 0.999 ? quat.look(v.scale(dir, -1), [0, 0, -1]) : quat.look(v.scale(dir, -1)));

/** One map around a small scene; in a large one, a sharp map nearby and coarser ones further away. */
function sunMaps(world, f) {
  const b = sceneBounds(world), mid = v.lerp(b.lo, b.hi, 0.5), all = v.dist(b.lo, b.hi) / 2 + 1, fw = quat.rotate(f.cam.q, [0, 0, -1]);
  if (all <= ONE_MAP) return [sunMap(f.sun.dir, mid, all)];
  if (f.cam.ortho > 0) {
    const t = Math.abs(fw[1]) > 0.1 ? (mid[1] - f.eye[1]) / fw[1] : 0;
    return [sunMap(f.sun.dir, v.add(f.eye, v.scale(fw, t)), Math.min(all, f.cam.ortho * Math.sqrt(1 + f.aspect ** 2) / Math.max(0.3, Math.abs(fw[1])) + 4))];
  }
  const k2 = tan(f.cam.fov / 2 * DEG) ** 2 * (1 + f.aspect ** 2), far = Math.min(f.cam.far, SPLITS.at(-1)), out = [];
  for (let i = 0; i + 1 < SPLITS.length && SPLITS[i] < far; i++) {
    const n = SPLITS[i], e = Math.min(far, SPLITS[i + 1]), wide = k2 >= (e - n) / (e + n), at = wide ? e : (e + n) * (1 + k2) / 2, r = wide ? e * Math.sqrt(k2) : Math.sqrt((e - n) ** 2 + 2 * (e * e + n * n) * k2 + (e + n) ** 2 * k2 * k2) / 2;
    out.push(sunMap(f.sun.dir, v.add(f.eye, v.scale(fw, at)), r));
  }
  return out;
}
/** A box seen from the sun around a ball. It moves in whole steps, so that shadow edges don't crawl. */
function sunMap(dir, c, r) {
  const q = aim(dir), step = r / 256, l = quat.rotate(quat.conj(q), c), at = quat.rotate(q, [Math.round(l[0] / step) * step, Math.round(l[1] / step) * step, l[2]]);
  return { r, vp: mat4.mul(mat4.ortho(r, r, 0, 2 * r + 2 * BEHIND), mat4.view(v.sub(at, v.scale(dir, r + BEHIND)), q)) };
}
