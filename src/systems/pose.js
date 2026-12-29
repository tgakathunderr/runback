import { v, quat, mat4, acos, clamp, DEG } from '../core/math.js';
import { getMesh } from '../assets/mesh.js';
import { clipOf, wrap, sample, boneTracks } from './clips.js';

const MAX_TURN = 80;

/**
 * The skeleton of an entity right now: {rig, m, q}, a matrix and a rotation for
 * every bone in model space, or null when its mesh has no bones. It is worked
 * out from the animator's clocks every time, so there is nothing extra to
 * save, and rewinding a world rewinds its skeletons. back looks a few
 * milliseconds into the past, for drawing between two ticks.
 */
export function poseRig(w, e, back = 0) {
  const rig = e.mesh && getMesh(w.bundle, e.mesh.shape, e.mesh.size).rig;
  if (!rig) return null;
  const out = settle(rig, animate(w, e, rig, back));
  if (e.rig) adjust(w, e, out);
  return out;
}
/** A bone in the world: place, rotation relative to rest, and the entity's scale. */
export function boneXform(w, e, name, t = w.xform(e), back = 0) {
  const s = poseRig(w, e, back), i = s?.rig.index[name];
  if (i === undefined) return null;
  const m = s.m[i];
  return { p: v.add(t.p, quat.rotate(t.q, v.mul(v.mul(t.s, e.mesh.size), [m[12], m[13], m[14]]))), q: quat.norm(quat.mul(t.q, quat.mul(s.q[i], quat.conj(s.rig.restQ[i])))), s: t.s };
}

/** Local {p, q, s} of every bone from the clips that are playing. */
function animate(w, e, rig, back) {
  const local = rig.rest.map((r) => ({ ...r })), a = e._.an, speed = e.animator?.speed ?? 1;
  if (!a || !e.animator) return local;
  const layer = (name, t) => { const c = clipOf(w.bundle, name); return c ? sampleBones(rig, c, wrap(Math.max(0, t - back * speed), c)) : new Map(); };
  const now = layer(a.clip, a.t);
  if (a.fade < 1 && a.prev) lay(local, blend(rig, layer(a.prev, a.pt), now, a.fade));
  else lay(local, now);
  if (a.over) for (const [i, b] of layer(a.over, a.ot)) local[i] = between(local[i], b, a.ow);
  return local;
}
const lay = (local, bones) => { for (const [i, b] of bones) local[i] = b; };
const between = (a, b, k) => ({ p: v.lerp(a.p, b.p, k), q: quat.slerp(a.q, b.q, k), s: v.lerp(a.s, b.s, k) });
function blend(rig, from, to, k) {
  const out = new Map();
  for (const i of new Set([...from.keys(), ...to.keys()])) out.set(i, between(from.get(i) || rig.rest[i], to.get(i) || rig.rest[i], k));
  return out;
}
function sampleBones(rig, clip, t) {
  const out = new Map();
  for (const [name, tr] of boneTracks(clip)) {
    const i = rig.index[name];
    if (i === undefined) continue;
    const r = rig.rest[i];
    out.set(i, {
      p: tr.pos ? v.add(r.p, v.scale(sample(tr.pos, t), rig.unit)) : r.p,
      q: tr.q ? quat.norm(sample(tr.q, t, { turn: true })) : tr.rot ? quat.mul(r.q, quat.euler(sample(tr.rot, t))) : r.q,
      s: tr.scale ? v.mul(r.s, sample(tr.scale, t)) : r.s,
    });
  }
  return out;
}
/** Local poses to model space, parents first. */
function settle(rig, local) {
  const m = [], q = [];
  local.forEach((b, i) => {
    const up = rig.parent[i], c = mat4.compose(b.p, b.q, b.s);
    m.push(up < 0 ? c : mat4.mul(m[up], c));
    q.push(up < 0 ? b.q : quat.mul(q[up], b.q));
  });
  return { rig, local, m, q };
}

const busy = new Set();
/** Apply the rig component: turned bones, then bones that look at something, then limbs that reach for something. */
function adjust(w, e, s) {
  const known = (n) => s.rig.index[n] !== undefined, { pose, look, reach } = e.rig;
  const turned = Object.entries(pose).filter(([n]) => known(n));
  for (const [n, d] of turned) { const b = s.local[s.rig.index[n]]; b.q = quat.mul(b.q, quat.euler(d)); }
  if (turned.length) Object.assign(s, settle(s.rig, s.local));
  if (busy.has(e.id)) return; // the target hangs on this very skeleton
  busy.add(e.id);
  try {
    const t = w.xform(e), size = v.mul(t.s, e.mesh.size), inside = (x) => v.mul(quat.rotate(quat.conj(t.q), v.sub(x, t.p)), size.map((k) => 1 / (k || 1)));
    for (const [n, to] of Object.entries(look)) { const p = known(n) && place(w, to, e); if (p) aim(s, s.rig.index[n], inside(p)); }
    for (const [n, to] of Object.entries(reach)) { const p = known(n) && place(w, to, e); if (p) stretch(s, s.rig.index[n], inside(p)); }
  } finally { busy.delete(e.id); }
}
const place = (w, to, who) => (Array.isArray(to) ? to : typeof to === 'string' ? w.get(to, who)?.worldPos : to?.worldPos);
const joint = (s, i) => [s.m[i][12], s.m[i][13], s.m[i][14]];
/** Rotate a bone, and all that hangs on it, by a rotation given in model space. */
function turn(s, i, r) {
  const up = s.rig.parent[i], above = up < 0 ? quat.id() : s.q[up];
  s.local[i].q = quat.norm(quat.mul(quat.conj(above), quat.mul(r, s.q[i])));
  Object.assign(s, settle(s.rig, s.local));
}
/** The shortest rotation from one direction to another, up to a limit in degrees. */
function swing(a, b, spare, max = 180) {
  const x = v.norm(a), y = v.norm(b), c = v.cross(x, y), l = v.len(c), angle = Math.min(acos(clamp(v.dot(x, y), -1, 1)), max * DEG);
  return angle < 1e-9 ? quat.id() : quat.axis(l > 1e-9 ? c : spare, angle);
}
function aim(s, i, to) {
  const facing = quat.rotate(quat.mul(s.q[i], quat.conj(s.rig.restQ[i])), [0, 0, 1]), d = v.sub(to, joint(s, i));
  if (v.len(d) > 1e-6) turn(s, i, swing(facing, d, [0, 1, 0], MAX_TURN));
}
/** The folding axis, made square to the limb; any will do when the given one runs along it. */
function hinge(axis, limb) {
  const l = v.norm(limb), square = (a) => v.sub(a, v.scale(l, v.dot(a, l)));
  return v.norm([axis, [0, 0, 1], [0, 1, 0]].map(square).find((a) => v.len(a) > 0.2));
}
/** Two-bone reach: fold the middle joint until the distance is right, then swing the limb at the target. */
function stretch(s, end, to) {
  const mid = s.rig.parent[end], top = mid < 0 ? -1 : s.rig.parent[mid];
  if (top < 0) return;
  const A = joint(s, top), B = joint(s, mid), C = joint(s, end), l1 = v.dist(A, B), l2 = v.dist(B, C), d = clamp(v.dist(A, to), Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-6);
  if (l1 < 1e-6 || l2 < 1e-6) return;
  const want = acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1)), u = v.sub(A, B), x = v.sub(C, B), have = acos(clamp(v.dot(u, x) / (l1 * l2), -1, 1));
  const fold = hinge(quat.rotate(quat.mul(s.q[mid], quat.conj(s.rig.restQ[mid])), s.rig.bend[mid]), u), bent = v.cross(u, x), axis = v.len(bent) > 1e-4 * l1 * l2 ? v.scale(bent, v.dot(bent, fold) > 0 && have > 175 * DEG ? -1 : 1) : v.scale(fold, -1);
  turn(s, mid, quat.axis(axis, want - have));
  turn(s, top, swing(v.sub(joint(s, end), A), v.sub(to, A), s.rig.bend[mid]));
}
