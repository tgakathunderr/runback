import { v, quat, mat4, lerp } from '../core/math.js';
import { rgb } from './look.js';
import { isPlace, placeOf } from '../systems/trails.js';

const FULL = [0, 0, 1, 1], UP = [0, 1, 0], TINY = 1e-4;

/**
 * Trails as ribbons: one strip of triangles for each stretch without a gap,
 * from the newest place to the oldest. Each gets a name of its own within the
 * picture, so a renderer needs no more buffers than there are ribbons at once.
 */
export function addTrails(world, pose, cam, draws, back) {
  let n = 0;
  const now = world.clock - back / world.dt, ahead = quat.rotate(cam.q, [0, 0, 1]);
  for (const e of world.list) {
    if (!e.trail || !e.alive || !e._.trail?.length) continue;
    const { p } = pose(e), toward = (at) => (world.flat || cam.ortho > 0 ? ahead : v.sub(cam.p, at));
    for (const places of stretches(e, p, now, e.trail.time / world.dt)) {
      const mesh = ribbon(places, e.trail, p, toward);
      if (mesh) draws.push({ id: -e.id, key: `trail${n++}`, mesh, m: mat4.compose(p, [0, 0, 0, 1], [1, 1, 1]), color: [1, 1, 1], tex: '', uv: FULL, tile: [1, 1], metal: 0, rough: 1, glow: e.trail.glow, opacity: e.trail.opacity, shadow: false, lit: false, two: true, soft: e.trail.soft, layer: (e.sprite || e.parent?.sprite)?.layer ?? 0, z: p[2] - 1e-3 });
    }
  }
}

/** The parts of a trail without gaps, newest first: lists of {p, k} where k is the age, 0 at the thing itself and 1 at the end. */
function stretches({ trail, _ }, head, now, life) {
  const all = _.trail, out = [];
  let part = trail.on && isPlace(all.at(-1)) ? [{ p: head, k: 0 }] : [];
  const close = () => { if (part.length > 1) out.push(part); part = []; };
  for (let i = all.length - 1; i >= 0; i--) {
    if (!isPlace(all[i])) { close(); continue; }
    const p = placeOf(all[i]), k = (now - all[i][0]) / life, last = part.at(-1);
    if (k < 0 || (last && v.dist(last.p, p) < TINY)) { if (last && k > 0) last.k = Math.min(last.k ? k : 0, 1); continue; }
    if (k >= 1) { if (last) part.push({ p: v.lerp(last.p, p, (1 - last.k) / (k - last.k)), k: 1 }); break; }
    part.push({ p, k });
  }
  close();
  return out;
}

/** Triangles along the places, relative to at, turned towards the viewer or lying flat. */
function ribbon(places, { width, colors, flat }, at, toward) {
  const n = places.length, P = new Float32Array(n * 6), N = new Float32Array(n * 6), U = new Float32Array(n * 4), K = new Float32Array(n * 6), I = new Uint32Array((n - 1) * 6), [c0, c1] = [rgb(colors?.[0]), rgb(colors?.[1] ?? colors?.[0])];
  let side = null;
  places.forEach(({ p, k }, i) => {
    const along = v.sub(places[Math.max(0, i - 1)].p, places[Math.min(n - 1, i + 1)].p), across = v.cross(along, flat ? UP : toward(p)), long = v.len(across);
    if (long > TINY * TINY) side = v.scale(across, 1 / long);
    const off = v.scale(side || [1, 0, 0], lerp(width[0], width[1], k) / 2), c = v.lerp(c0, c1, k), q = v.sub(p, at);
    P.set(v.add(q, off), i * 6); P.set(v.sub(q, off), i * 6 + 3); N.set([0, 0, 1, 0, 0, 1], i * 6); K.set(c, i * 6); K.set(c, i * 6 + 3);
    U.set([0, 0.5 + k * k / 2, 1, 0.5 + k * k / 2], i * 4); // the soft edge of a spot, drawn out along the ribbon
    if (i) I.set([i * 2 - 2, i * 2 - 1, i * 2 + 1, i * 2 - 2, i * 2 + 1, i * 2], (i - 1) * 6);
  });
  return side ? { positions: P, normals: N, uvs: U, colors: K, indices: I } : null;
}
