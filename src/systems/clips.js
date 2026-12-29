import { lerp, quat, EASE } from '../core/math.js';
import { CLIPS } from '../assets/moves.js';

/** A project's clip, or a built-in one of that name. */
export const clipOf = (bundle, name) => (Object.hasOwn(bundle.clips || {}, name) ? bundle.clips[name] : CLIPS[name]);
export const mix = (a, b, f) => (Array.isArray(a) ? a.map((x, i) => lerp(x, b[i], f)) : lerp(a, b, f));
/** Moment within a clip after playing for t seconds. */
export const wrap = (t, c) => { const l = c.length || 1; return c.loop === false ? Math.min(t, l) : t % l; };
/** Value of a track at a time. A key's ease describes how that key is reached. */
export function sample(keys, t, { hold = false, turn = false } = {}) {
  if (t <= keys[0][0]) return keys[0][1];
  let lo = 0, hi = keys.length - 1;
  if (t >= keys[hi][0]) return keys[hi][1];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (keys[mid][0] < t) lo = mid; else hi = mid; }
  const [t0, a] = keys[lo], [t1, b, ease] = keys[hi], k = EASE[ease || 'inOut']((t - t0) / (t1 - t0 || 1));
  if (hold || typeof a === 'string' || typeof a === 'boolean') return t < t1 ? a : b;
  return turn ? quat.slerp(a, b, k) : mix(a, b, k);
}

/** Track names that move a bone of the entity's own mesh, such as "bone:arm_l.rot". */
export const BONE_TRACK = /^bone:([\w-]+)\.([\w-]+)$/;
export const BONE_PROPS = ['rot', 'pos', 'scale', 'q'];
const parsed = new WeakMap();
/** A clip's bone tracks, grouped by bone: [[name, {rot, pos, ...}], ...]. */
export function boneTracks(clip) {
  if (!parsed.has(clip)) {
    const out = new Map();
    for (const [path, keys] of Object.entries(clip.tracks)) {
      const m = path.match(BONE_TRACK);
      if (m) out.set(m[1], { ...out.get(m[1]), [m[2]]: keys });
    }
    parsed.set(clip, [...out]);
  }
  return parsed.get(clip);
}
