import { mat4, quat, v } from '../core/math.js';
import { RunbackError } from '../core/world.js';
import { invert } from '../assets/rig.js';

const FPS = 30, PROP = { translation: 'pos', rotation: 'q', scale: 'scale' }, EPS = { pos: 1e-3, q: 1e-3, scale: 1e-3 }, MAX_BONES = 256;
const tidy = (x) => Number(x.toPrecision(6)) || 0;
/** Split a matrix into place, rotation and scale. */
function decompose(m) {
  const s = [0, 4, 8].map((k) => Math.hypot(m[k], m[k + 1], m[k + 2]) || 1e-9), mirrored = v.dot(v.cross(m.slice(0, 3), m.slice(4, 7)), m.slice(8, 11)) < 0;
  if (mirrored) s[0] = -s[0];
  const axis = (k) => [m[k * 4] / s[k], m[k * 4 + 1] / s[k], m[k * 4 + 2] / s[k]];
  return { p: m.slice(12, 15), q: quat.norm(quat.fromAxes(axis(0), axis(1), axis(2))), s };
}

/**
 * Bones for every joint, everything an animation moves, and whatever they hang
 * from. The bind pose becomes the rest pose, so vertices need no matrices of
 * their own. Returns null when nothing in the model can move.
 */
export function importRig(r, nodes) {
  const { json } = r, byNode = new Map(nodes.map((n) => [n.i, n])), moving = new Set();
  const need = (i) => { const n = byNode.get(i); if (!n) throw new RunbackError(`the model refers to node ${i}, which it doesn't have`); for (let x = n; x; x = x.up) moving.add(x.i); };
  const used = new Set(nodes.flatMap((n) => (n.node.skin === undefined ? [] : [n.node.skin])));
  for (const s of used) (json.skins?.[s]?.joints || []).forEach(need);
  for (const a of json.animations || []) for (const c of a.channels) if (c.target.node !== undefined && PROP[c.target.path]) need(c.target.node);
  if (!moving.size) return null;
  const list = nodes.filter((n) => moving.has(n.i)), index = new Map(list.map((n, k) => [n.i, k])), rest = new Map(list.map((n) => [n.i, n.m])), binds = new Map();
  if (list.length > MAX_BONES) throw new RunbackError(`the model has ${list.length} moving parts; at most ${MAX_BONES} are supported`);
  for (const s of used) {
    const { joints, inverseBindMatrices: b } = json.skins[s], M = b === undefined ? null : r.read(b), inverse = joints.map((_, k) => (M ? [...M.slice(k * 16, k * 16 + 16)] : mat4.compose([0, 0, 0], quat.id(), [1, 1, 1])));
    const base = mat4.mul(byNode.get(joints[0]).m, inverse[0]);
    if (![...binds.values()].some((x) => x.joints.some((j) => joints.includes(j)))) joints.forEach((j, k) => rest.set(j, mat4.mul(base, invert(inverse[k]))));
    binds.set(s, { joints, inverse });
  }
  const names = uniqueNames(list.map((n) => n.node.name || `node_${n.i}`)), bones = {}, local = new Map();
  list.forEach((n, k) => {
    const d = decompose(n.up ? mat4.mul(invert(rest.get(n.up.i)), rest.get(n.i)) : rest.get(n.i));
    local.set(n.i, d);
    bones[names[k]] = { ...(n.up ? { parent: names[index.get(n.up.i)] } : {}), pos: d.p.map(tidy), q: d.q.map(tidy), ...(d.s.every((x) => Math.abs(x - 1) < 1e-5) ? {} : { scale: d.s.map(tidy) }) };
  });
  const skins = new Map([...binds].map(([s, { joints, inverse }]) => [s, { bones: joints.map((j) => index.get(j)), toRest: joints.map((j, k) => mat4.mul(rest.get(j), inverse[k])) }]));
  return { bones, names, index, local, skins, carrier: (n) => { let x = n; while (x && !index.has(x.i)) x = x.up; return x ? index.get(x.i) : 0; } };
}
function uniqueNames(raw) {
  const seen = new Set();
  return raw.map((x) => {
    const base = x.replace(/[^\w-]+/g, '_').slice(0, 60) || 'bone';
    let n = base;
    for (let k = 2; seen.has(n); k++) n = `${base}_${k}`;
    seen.add(n);
    return n;
  });
}

/** Every animation as a clip with tracks for its bones. */
export function importClips(r, rig) {
  const out = {}, names = uniqueNames((r.json.animations || []).map((a, i) => `${r.name}_${(a.name || `clip${i + 1}`).toLowerCase()}`.replace(/[^\w-]+/g, '_')));
  (r.json.animations || []).forEach((a, i) => {
    const tracks = {};
    let length = 0;
    for (const c of a.channels) {
      const prop = PROP[c.target.path], rest = rig.local.get(c.target.node), s = a.samplers[c.sampler];
      if (!prop || !rest) { if (c.target.path === 'weights') r.notes.add('shape key animation was left out'); continue; }
      const keys = readKeys(r, s, prop).map(([t, x]) => [t, relative(prop, x, rest)]);
      length = Math.max(length, keys.at(-1)[0]);
      const kept = s.interpolation === 'STEP' ? keys.map((k, j) => (j ? [...k, 'step'] : k)) : thin(prop === 'q' ? steady(keys) : keys, EPS[prop] * (prop === 'pos' ? Math.max(1, v.len(rest.p)) : 1), prop === 'q');
      if (kept.some((k) => !close(k[1], still(prop, rest), 1e-4, prop === 'q'))) tracks[`bone:${rig.names[rig.index.get(c.target.node)]}.${prop}`] = kept.map(([t, x, ...e]) => [tidy(t), x.map(tidy), ...e]);
    }
    if (Object.keys(tracks).length) out[names[i]] = { length: tidy(length) || 1, loop: true, ease: 'linear', tracks };
  });
  return out;
}
/** pos is measured from the rest pose, scale multiplies it, q replaces it. */
const relative = (prop, x, rest) => (prop === 'pos' ? v.sub(x, rest.p) : prop === 'scale' ? x.map((k, i) => k / (rest.s[i] || 1)) : quat.norm(x));
const still = (prop, rest) => (prop === 'pos' ? [0, 0, 0] : prop === 'scale' ? [1, 1, 1] : rest.q);
const close = (a, b, eps, turn) => a.every((x, i) => Math.abs(x - b[i]) <= eps) || (turn && a.every((x, i) => Math.abs(x + b[i]) <= eps));
function readKeys(r, s, prop) {
  const T = r.read(s.input), X = r.read(s.output), n = prop === 'q' ? 4 : 3, at = (i) => [...X.slice(i * n, i * n + n)];
  if (s.interpolation !== 'CUBICSPLINE') return [...T].map((t, i) => [t, at(i)]);
  const out = [[T[0], at(1)]]; // stored as in-tangent, value, out-tangent
  for (let i = 0; i + 1 < T.length; i++) {
    const d = T[i + 1] - T[i], steps = Math.max(1, Math.round(d * FPS)), [a, m, b, w] = [at(i * 3 + 1), at(i * 3 + 2), at(i * 3 + 4), at(i * 3 + 3)];
    for (let k = 1; k <= steps; k++) { const t = k / steps, t2 = t * t, t3 = t2 * t; out.push([T[i] + d * t, a.map((x, j) => (2 * t3 - 3 * t2 + 1) * x + (t3 - 2 * t2 + t) * d * m[j] + (3 * t2 - 2 * t3) * b[j] + (t3 - t2) * d * w[j])]); }
  }
  return out;
}
/** Keep neighbouring rotations on the same side, so they can be compared number by number. */
function steady(keys) {
  const out = [];
  for (const [t, q] of keys) { const last = out.at(-1)?.[1]; out.push([t, last && q.reduce((s, x, i) => s + x * last[i], 0) < 0 ? q.map((x) => -x) : q]); }
  return out;
}
/** Drop keys that the straight line between their neighbours already passes through. */
function thin(keys, eps, turn) {
  const out = [keys[0]], between = (a, b, t) => { const k = (t - a[0]) / (b[0] - a[0] || 1); return turn ? quat.slerp(a[1], b[1], k) : v.lerp(a[1], b[1], k); };
  for (let from = 0; from < keys.length - 1;) {
    let to = from + 1;
    while (to + 1 < keys.length && to - from < 240 && fits(from, to + 1)) to++;
    out.push(keys[to]);
    from = to;
  }
  function fits(a, b) { for (let i = a + 1; i < b; i++) if (!close(between(keys[a], keys[b], keys[i][0]), keys[i][1], eps, turn)) return false; return true; }
  return out;
}
