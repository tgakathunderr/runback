import { v, quat, mat4 } from '../core/math.js';
import { hint } from '../core/schema.js';
import { RunbackError } from '../core/world.js';

const BONE_KEYS = ['parent', 'at', 'tip', 'bend', 'pos', 'q', 'scale'], MAX_BONES = 256, LINKS = 4;

/** Inverse of a rotation, scale and translation matrix. */
export function invert(m) {
  const [a, b, c, , d, e, f, , g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, k = 1 / (a * A + b * B + c * C || 1e-30);
  const o = [A * k, (c * h - b * i) * k, (b * f - c * e) * k, 0, B * k, (a * i - c * g) * k, (c * d - a * f) * k, 0, C * k, (b * g - a * h) * k, (a * e - b * d) * k, 0, 0, 0, 0, 1];
  for (let r = 0; r < 3; r++) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
  return o;
}

/** Bone names with every parent before its children. */
function ordered(bones) {
  const names = Object.keys(bones), out = [];
  const add = (n, via) => {
    if (out.includes(n)) return;
    if (via.includes(n)) throw new RunbackError(`bone "${n}" leads back to itself through its parents: ${[...via, n].join(' > ')}`);
    const p = bones[n].parent;
    if (p && !Object.hasOwn(bones, p)) throw new RunbackError(`bone "${n}" has parent "${p}", but there is no bone called "${p}": ${hint(p, names)}`);
    if (p) add(p, [...via, n]);
    out.push(n);
  };
  names.forEach((n) => add(n, []));
  return out;
}

/**
 * Skeletons are {name: {parent, at: [x, y, z]}}: where each joint is in the
 * model, with parents named. Imported ones use {pos, q, scale} relative to the
 * parent instead. tip is the far end of a last bone, bend the axis an elbow or
 * knee folds around.
 */
export function buildRig(bones, unit = 1) {
  const names = ordered(bones), index = Object.fromEntries(names.map((n, i) => [n, i])), rig = { names, index, unit, parent: [], rest: [], bend: [], at: [], restQ: [] }, model = [];
  if (!names.length || names.length > MAX_BONES) throw new RunbackError(`a skeleton has 1 to ${MAX_BONES} bones; this one has ${names.length}`);
  for (const n of names) {
    const b = bones[n], up = b.parent ? index[b.parent] : -1, odd = Object.keys(b).find((k) => !BONE_KEYS.includes(k));
    if (!/^[\w-]+$/.test(n)) throw new RunbackError(`bone "${n}": names use letters, digits, - and _`);
    if (odd) throw new RunbackError(`bone "${n}" has no "${odd}": ${hint(odd, BONE_KEYS)}`);
    for (const k of ['at', 'tip', 'bend', 'pos', 'scale']) if (b[k] && !(Array.isArray(b[k]) && b[k].length === 3 && b[k].every(Number.isFinite))) throw new RunbackError(`bone "${n}": ${k} is [x, y, z]`);
    if (!b.at && !b.pos) throw new RunbackError(`bone "${n}" needs "at": [x, y, z], the place of its joint in the model`);
    const rest = b.at ? { p: up < 0 ? b.at : v.sub(b.at, rig.at[up]), q: quat.id(), s: [1, 1, 1] } : { p: b.pos, q: b.q || quat.id(), s: b.scale || [1, 1, 1] };
    const local = mat4.compose(rest.p, rest.q, rest.s), m = up < 0 ? local : mat4.mul(model[up], local);
    model.push(m); rig.parent.push(up); rig.rest.push(rest); rig.at.push([m[12], m[13], m[14]]); rig.bend.push(b.bend || [1, 0, 0]);
    rig.restQ.push(up < 0 ? rest.q : quat.mul(rig.restQ[up], rest.q));
  }
  rig.inverse = model.map(invert);
  rig.tip = names.map((n, i) => bones[n].tip || tipOf(rig, i));
  return rig;
}
/** Where a bone ends: between its children, or straight on for the last in a chain. */
function tipOf(rig, i) {
  const kids = rig.parent.flatMap((p, k) => (p === i ? [rig.at[k]] : []));
  if (kids.length) return v.scale(kids.reduce(v.add), 1 / kids.length);
  return rig.parent[i] < 0 ? rig.at[i] : v.add(rig.at[i], v.scale(v.sub(rig.at[i], rig.at[rig.parent[i]]), 0.5));
}

/** Which bones move each vertex: the nearest ones, blended so joints bend without a crease. only limits the choice. */
export function autoWeights(rig, positions, only) {
  const n = positions.length / 3, joints = new Float32Array(n * LINKS), weights = new Float32Array(n * LINKS), use = only ? only.map((b) => boneIndex(rig, b)) : rig.names.map((_, i) => i);
  for (let i = 0; i < n; i++) {
    const p = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    const near = use.map((b) => [b, 1 / (toSegment(p, rig.at[b], rig.tip[b]) ** 2 + 1e-6) ** 2]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, LINKS);
    const kept = near.filter((x) => x[1] > near[0][1] * 0.02), sum = kept.reduce((s, x) => s + x[1], 0);
    kept.forEach(([b, w], k) => { joints[i * LINKS + k] = b; weights[i * LINKS + k] = w / sum; });
  }
  return { joints, weights };
}
/** Every vertex follows one bone. */
export function rigidWeights(rig, count, bone) {
  const b = boneIndex(rig, bone), weights = new Float32Array(count * LINKS);
  for (let i = 0; i < count; i++) weights[i * LINKS] = 1;
  return { joints: Float32Array.from({ length: count * LINKS }, (_, i) => (i % LINKS ? 0 : b)), weights };
}
export function boneIndex(rig, name) {
  if (!Object.hasOwn(rig.index, name)) throw new RunbackError(`there is no bone called "${name}": ${hint(String(name), rig.names)}`);
  return rig.index[name];
}
function toSegment(p, a, b) {
  const d = v.sub(b, a), l = v.dot(d, d), t = l > 1e-12 ? Math.max(0, Math.min(1, v.dot(v.sub(p, a), d) / l)) : 0;
  return v.dist(p, v.add(a, v.scale(d, t)));
}

/** Matrices that carry each bone's vertices from the rest pose to a pose, packed for either renderer. */
export function skinMatrices(rig, model) {
  const out = new Float32Array(model.length * 16);
  model.forEach((m, i) => out.set(mat4.mul(m, rig.inverse[i]), i * 16));
  return out;
}
/** Deform a mesh on the processor. */
export function skinMesh(mesh, S) {
  const { positions: P, normals: N, joints: J, weights: W } = mesh, positions = new Float32Array(P.length), normals = new Float32Array(P.length);
  for (let i = 0, o = 0; o < P.length; i += LINKS, o += 3) {
    const x = P[o], y = P[o + 1], z = P[o + 2], a = N[o], b = N[o + 1], c = N[o + 2];
    for (let k = 0; k < LINKS; k++) {
      const w = W[i + k], m = J[i + k] * 16;
      if (!w) continue;
      for (let r = 0; r < 3; r++) {
        positions[o + r] += w * (S[m + r] * x + S[m + 4 + r] * y + S[m + 8 + r] * z + S[m + 12 + r]);
        normals[o + r] += w * (S[m + r] * a + S[m + 4 + r] * b + S[m + 8 + r] * c);
      }
    }
  }
  return { ...mesh, positions, normals, bounds: undefined };
}
