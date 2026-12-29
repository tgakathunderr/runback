import fs from 'node:fs';
import path from 'node:path';
import { RunbackError } from '../core/world.js';
import { mat4, quat } from '../core/math.js';
import { importRig, importClips } from './gltf-rig.js';
import { importMaterials } from './gltf-look.js';

const READ = { 5120: ['getInt8', 1, 127], 5121: ['getUint8', 1, 255], 5122: ['getInt16', 2, 32767], 5123: ['getUint16', 2, 65535], 5125: ['getUint32', 4, 1], 5126: ['getFloat32', 4, 1] };
const WIDE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, MAX_VERTS = 200000, MAX_NODES = 20000;
/** Extensions that change nothing a game would notice when they are ignored. */
const HARMLESS = /^KHR_(materials_|texture_transform|lights_|mesh_quantization)|^MSFT_|^VRM/;
const round = (x) => Math.round(x * 1e4) / 1e4;

/** Read a .glb or .gltf file into {json, buffers}. */
function open(file) {
  const raw = fs.readFileSync(file);
  if (raw.length > 12 && raw.toString('latin1', 0, 4) === 'glTF') {
    let json = null, bin = null;
    for (let p = 12; p + 8 <= raw.length;) {
      const n = raw.readUInt32LE(p), type = raw.readUInt32LE(p + 4), d = raw.subarray(p + 8, p + 8 + n);
      if (type === 0x4e4f534a) json = JSON.parse(d.toString('utf8'));
      if (type === 0x004e4942) bin = d;
      p += 8 + n;
    }
    if (!json) throw new RunbackError(`${path.basename(file)} is damaged: it has no JSON chunk`);
    return { json, buffers: (json.buffers || []).map((b, i) => (b.uri ? external(file, b.uri) : i === 0 ? bin : null)) };
  }
  const json = JSON.parse(raw.toString('utf8'));
  return { json, buffers: (json.buffers || []).map((b) => external(file, b.uri)) };
}
function external(file, uri) {
  if (uri?.startsWith('data:')) return Buffer.from(uri.slice(uri.indexOf(',') + 1), 'base64');
  const name = decodeURIComponent(uri || '');
  if (!name || name !== path.basename(name)) throw new RunbackError(`the model refers to "${uri}"; put its data in the same folder, or export a .glb`);
  return fs.readFileSync(path.join(path.dirname(file), name));
}
function accessor({ json, buffers }, i) {
  const a = json.accessors?.[i], bv = json.bufferViews?.[a?.bufferView], wide = WIDE[a?.type], [get, bytes, unit] = READ[a?.componentType] || [];
  if (!bv || a.sparse || !wide || !get) throw new RunbackError('the model uses a kind of data that is not supported (sparse or compressed accessors); export it uncompressed');
  const buf = buffers[bv.buffer], view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), at = (bv.byteOffset || 0) + (a.byteOffset || 0), stride = bv.byteStride || wide * bytes, out = new Float64Array(a.count * wide);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < wide; c++) out[k * wide + c] = view[get](at + k * stride + c * bytes, true) / (a.normalized ? unit : 1);
  return out;
}

/** Everything needed while reading one model. */
function reader(file, name, textureSize) {
  const src = open(file), notes = new Set(), { json } = src, blocked = (json.extensionsRequired || []).find((x) => !HARMLESS.test(x));
  if (blocked) throw new RunbackError(`the model needs ${blocked}, which is not supported; export it without compression or special extensions`);
  const view = (i) => { const v = json.bufferViews[i]; return src.buffers[v.buffer].subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); };
  return { json, notes, name, textureSize, read: (i) => accessor(src, i), view, near: (uri) => external(file, uri), local: localOf };
}
const localOf = (node) => node.matrix || mat4.compose(node.translation || [0, 0, 0], node.rotation || quat.id(), node.scale || [1, 1, 1]);

/** Every node of the scene with its place in the world, in order: [{i, up, m}]. */
function walk({ json }) {
  const out = [], visit = (i, up, depth) => {
    const node = json.nodes?.[i];
    if (!node) throw new RunbackError(`the model refers to node ${i}, which it doesn't have`);
    if (out.length >= MAX_NODES || depth > 200) throw new RunbackError(`the model has more than ${MAX_NODES} nodes, or its nodes contain each other`);
    const m = up ? mat4.mul(up.m, localOf(node)) : localOf(node), me = { i, node, up, m };
    out.push(me);
    for (const c of node.children || []) visit(c, me, depth + 1);
  };
  const scene = json.scenes?.[json.scene || 0], roots = scene?.nodes || (json.nodes || []).map((_, i) => i);
  roots.forEach((r) => visit(r, null, 0));
  return out;
}

/**
 * Convert a model to Runback assets: {mesh, clips: {name: clip}, images: [{name,
 * w, h, data}], notes, vertices, triangles}. All its meshes become one mesh;
 * anything a skin or an animation moves gets a bone.
 */
export function importGltf(file, { name = 'model', textureSize = 512 } = {}) {
  const r = reader(file, name, textureSize), nodes = walk(r), rig = importRig(r, nodes), look = importMaterials(r), out = { positions: [], normals: [], uvs: [], colors: [], joints: [], weights: [], byMaterial: new Map() };
  for (const n of nodes) if (n.node.mesh !== undefined) for (const p of r.json.meshes[n.node.mesh].primitives) addPrimitive(r, p, n, rig, out);
  if (!out.positions.length) throw new RunbackError('the model contains no triangles');
  const indices = [], groups = [];
  for (const [m, list] of [...out.byMaterial].sort((a, b) => a[0] - b[0])) { groups.push([indices.length, list.length, m]); for (const i of list) indices.push(i); }
  const used = groups.map((g) => look.materials[g[2]] || {}), plain = used.every((m) => !Object.keys(m).length), white = out.colors.every((c) => c > 0.9999);
  const mesh = { positions: out.positions.map(round), normals: out.normals.map(round), uvs: out.uvs.map(round), ...(white ? {} : { colors: out.colors.map(round) }), indices,
    ...(plain ? {} : { materials: used, groups: groups.map(([at, n], i) => [at, n, i]) }), ...(rig ? { bones: rig.bones, joints: out.joints, weights: out.weights.map(round) } : {}) };
  return { mesh, clips: rig ? importClips(r, rig) : {}, images: look.images, notes: [...r.notes], vertices: out.positions.length / 3, triangles: indices.length / 3 };
}

/** How one vertex gets from the file into the resting model: by its skin, or by its node. */
function placer(r, p, n, rig) {
  const skin = n.node.skin === undefined ? null : r.json.skins?.[n.node.skin], A = p.attributes;
  if (!rig || !skin || A.JOINTS_0 === undefined || A.WEIGHTS_0 === undefined) { const b = rig ? rig.carrier(n) : 0; return () => ({ m: n.m, joints: [b, 0, 0, 0], weights: [1, 0, 0, 0] }); }
  if (A.JOINTS_1 !== undefined) r.notes.add('vertices moved by more than four bones follow their first four');
  const J = r.read(A.JOINTS_0), W = r.read(A.WEIGHTS_0), S = rig.skins.get(n.node.skin);
  return (i) => {
    const joints = [0, 1, 2, 3].map((k) => J[i * 4 + k]), raw = [0, 1, 2, 3].map((k) => W[i * 4 + k]), sum = raw.reduce((a, b) => a + b, 0) || 1, weights = sum === 1 && raw[0] === 0 && raw.every((x) => !x) ? [1, 0, 0, 0] : raw.map((x) => x / sum), m = new Array(16).fill(0);
    joints.forEach((j, k) => { if (weights[k]) for (let c = 0; c < 16; c++) m[c] += weights[k] * S.toRest[j][c]; });
    return { m, joints: joints.map((j, k) => (weights[k] ? S.bones[j] : 0)), weights };
  };
}
function addPrimitive(r, p, n, rig, out) {
  if ((p.mode ?? 4) !== 4) { r.notes.add('points, lines and strips were skipped'); return; }
  if (p.extensions?.KHR_draco_mesh_compression) throw new RunbackError('the model is Draco-compressed; export it without compression');
  if (p.targets) r.notes.add('shape keys (morph targets) were left out');
  const get = (k) => (p.attributes[k] === undefined ? null : r.read(p.attributes[k])), P = get('POSITION'), U = get('TEXCOORD_0'), C = get('COLOR_0'), base = out.positions.length / 3, count = P.length / 3, wide = C ? C.length / count : 0;
  if (base + count > MAX_VERTS) throw new RunbackError(`the model has more than ${MAX_VERTS} vertices. Simplify it first`);
  const tint = r.json.materials?.[p.material]?.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1], place = placer(r, p, n, rig);
  const I = p.indices === undefined ? [...Array(count).keys()] : [...r.read(p.indices)], flip = det(n.node.skin === undefined ? n.m : place(0).m) < 0, N = get('NORMAL') || flatNormals(P, I);
  for (let i = 0; i < count; i++) {
    const { m, joints, weights } = place(i), v = mat4.point(m, [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]), [a, b, c] = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
    const s = [0, 4, 8].map((k) => m[k] ** 2 + m[k + 1] ** 2 + m[k + 2] ** 2 || 1), nn = [0, 1, 2].map((k) => m[k] * a / s[0] + m[4 + k] * b / s[1] + m[8 + k] * c / s[2]), l = Math.hypot(...nn) || 1;
    out.positions.push(v[0], v[1], v[2]); out.normals.push(nn[0] / l, nn[1] / l, nn[2] / l); out.uvs.push(U ? U[i * 2] : 0, U ? 1 - U[i * 2 + 1] : 0);
    for (let k = 0; k < 3; k++) out.colors.push(Math.sqrt(Math.max(0, tint[k] * (C ? C[i * wide + k] : 1)))); // stored linear; the engine works with display values
    if (rig) { out.joints.push(...joints); out.weights.push(...weights); }
  }
  const key = p.material ?? -1;
  if (!out.byMaterial.has(key)) out.byMaterial.set(key, []);
  const list = out.byMaterial.get(key);
  for (let i = 0; i + 2 < I.length; i += 3) list.push(base + I[i], base + I[i + (flip ? 2 : 1)], base + I[i + (flip ? 1 : 2)]);
}
const det = (m) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);
function flatNormals(P, I) {
  const N = new Float64Array(P.length);
  for (let t = 0; t + 2 < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], u = [0, 1, 2].map((k) => P[b + k] - P[a + k]), w = [0, 1, 2].map((k) => P[c + k] - P[a + k]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[v + k] += n[k];
  }
  return N;
}
