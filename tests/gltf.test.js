import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { importGltf } from '../src/node/gltf.js';
import { decodeJpeg } from '../src/node/jpeg.js';
import { encodePng } from '../src/node/png.js';
import { Workspace } from '../src/node/workspace.js';
import { mat4, quat } from '../src/core/math.js';
import { invert, skinMatrices, skinMesh } from '../src/assets/rig.js';
import { getMesh } from '../src/assets/mesh.js';
import { poseRig } from '../src/systems/pose.js';
import { buildFrame } from '../src/render/frame.js';
import { renderSoft } from '../src/render/soft.js';
import { tempDir, tempProject } from './tmp.js';
import { sim, run, near } from './helpers.js';

const JPEGS = JSON.parse(fs.readFileSync(new URL('./jpegs.json', import.meta.url)));
/** Collects typed arrays into one buffer with accessors for them. */
class Pack {
  constructor() { this.parts = []; this.size = 0; this.views = []; this.accessors = []; }
  view(b) { const pad = (4 - (b.length % 4)) % 4; this.views.push({ buffer: 0, byteOffset: this.size, byteLength: b.length }); this.parts.push(b, Buffer.alloc(pad)); this.size += b.length + pad; return this.views.length - 1; }
  add(list, type, Kind = Float32Array) {
    const wide = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type], flat = Kind.from(list.flat());
    this.accessors.push({ bufferView: this.view(Buffer.from(flat.buffer)), componentType: { Float32Array: 5126, Uint16Array: 5123, Uint8Array: 5121 }[Kind.name], count: flat.length / wide, type });
    return this.accessors.length - 1;
  }
  write(file, json) {
    fs.writeFileSync(file, JSON.stringify({ asset: { version: '2.0' }, ...json, accessors: this.accessors, bufferViews: this.views, buffers: [{ byteLength: this.size, uri: `data:application/octet-stream;base64,${Buffer.concat(this.parts).toString('base64')}` }] }));
    return file;
  }
}
const Q = (x, y, z) => quat.euler([x, y, z]), P = [[0, 0, 0], [40, 0, 0], [40, 100, 0], [0, 100, 0], [0, 200, 0], [40, 200, 0]], W = [[1, 0, 0, 0], [1, 0, 0, 0], [0.5, 0.5, 0, 0], [0.5, 0.5, 0, 0], [0, 1, 0, 0], [0, 1, 0, 0]];
const TIMES = [0, 0.5, 1], TURN = [Q(0, 0, 0), Q(0, 0, 40), Q(10, 0, 80)], MOVE = [[0, 0, 0], [0, 20, 0], [0, 0, 10]];
const ARMATURE = { translation: [1, 0, 2], rotation: Q(0, 30, 0), scale: [0.01, 0.01, 0.01] }, REST = { root: { t: [0, 0, 0], q: Q(0, 0, 15) }, tip: { t: [0, 100, 0], q: Q(0, 0, 0) } };
const at = (t, q, s = [1, 1, 1]) => mat4.compose(t, q, s), bindRoot = at([0, 0, 0], Q(0, 0, 0)), bindTip = at([0, 100, 0], Q(0, 0, 0));
/** Centimetre-sized strip with two joints under a scaled, turned armature, whose nodes don't rest in the bind pose. */
function strip(file, change = (x) => x) {
  const p = new Pack(), image = p.view(encodePng({ w: 2, h: 2, data: [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 0, 255] })), photo = p.view(Buffer.from(JPEGS.plain, 'base64'));
  const prim = { attributes: { POSITION: p.add(P, 'VEC3'), TEXCOORD_0: p.add(P.map(([x, y]) => [x / 40, y / 200]), 'VEC2'), JOINTS_0: p.add(P.map(() => [0, 1, 0, 0]), 'VEC4', Uint8Array), WEIGHTS_0: p.add(W, 'VEC4') }, indices: p.add([0, 1, 2, 0, 2, 3, 3, 2, 5, 3, 5, 4], 'SCALAR', Uint16Array), material: 0 };
  return p.write(file, change({
    scenes: [{ nodes: [0, 3] }], skins: [{ joints: [1, 2], inverseBindMatrices: p.add([invert(bindRoot), invert(bindTip)], 'MAT4') }],
    nodes: [{ name: 'Armature', ...ARMATURE, children: [1] }, { name: 'mixamorig:Hips', translation: REST.root.t, rotation: REST.root.q, children: [2] }, { name: 'Tip.L', translation: REST.tip.t }, { name: 'Body', mesh: 0, skin: 0, translation: [50, 50, 50] }],
    meshes: [{ primitives: [prim] }], images: [{ name: 'Skin', mimeType: 'image/png', bufferView: image }, { mimeType: 'image/jpeg', bufferView: photo }], textures: [{ source: 0 }, { source: 1 }],
    materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.4 }, normalTexture: { index: 1 }, doubleSided: true }],
    animations: [{ name: 'Swing|Arm', samplers: [{ input: p.add(TIMES, 'SCALAR'), output: p.add(TURN, 'VEC4') }, { input: p.add(TIMES, 'SCALAR'), output: p.add(MOVE, 'VEC3'), interpolation: 'STEP' }], channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }, { sampler: 1, target: { node: 1, path: 'translation' } }] }],
  }));
}
/** Where the standard says each vertex is: the weighted joint matrices, ignoring the mesh's own node. */
function expected(turn, move) {
  const root = mat4.mul(at(ARMATURE.translation, ARMATURE.rotation, ARMATURE.scale), at(move, REST.root.q)), tip = mat4.mul(root, at(REST.tip.t, turn)), M = [mat4.mul(root, invert(bindRoot)), mat4.mul(tip, invert(bindTip))];
  return P.map((v, i) => [0, 1, 2].map((k) => M.reduce((s, m, j) => s + W[i][j] * mat4.point(m, v)[k], 0)));
}
const same = (a, b, eps = 2e-3) => a.forEach((x, i) => assert.ok(near(x, b[i], eps), `${a} is not ${b}`));

test('an imported skeleton bends exactly as the standard says, whatever its scale and rest pose', (t) => {
  const r = importGltf(strip(path.join(tempDir(t), 'a.gltf')), { name: 'strip' }), [name] = Object.keys(r.clips);
  assert.equal(name, 'strip_swing_arm');
  assert.deepEqual(Object.keys(r.mesh.bones), ['Armature', 'mixamorig_Hips', 'Tip_L']);
  const s = sim({ a: { mesh: 'strip', animator: { play: name, fade: 0 } } }, { meshes: { strip: r.mesh }, clips: r.clips, sprites: Object.fromEntries(r.images.map((i) => [i.name, { decoded: { ...i, frames: 1 } }])) });
  const check = (turn, move) => {
    const e = s.world.get('a'), { rig, m } = poseRig(s.world, e), out = skinMesh(getMesh(s.bundle, 'strip'), skinMatrices(rig, m)).positions;
    expected(turn, move).forEach((want, i) => same([...out.slice(i * 3, i * 3 + 3)], want));
  };
  run(s, 15);
  check(quat.slerp(TURN[0], TURN[1], 0.5), MOVE[0]);
  run(s, 30);
  check(quat.slerp(TURN[1], TURN[2], 0.5), MOVE[1]);
});
test('textures, normal maps and materials come along, shrunk to a size that suits a game', (t) => {
  const r = importGltf(strip(path.join(tempDir(t), 'a.gltf')), { name: 'strip', textureSize: 16 }), [m] = r.mesh.materials;
  assert.deepEqual([m.texture, m.normal, m.rough, m.two], ['strip_skin', 'strip_2', 0.4, true]);
  assert.deepEqual(r.images.map((i) => [i.name, i.w, i.h]), [['strip_skin', 2, 2], ['strip_2', 16, 10]]);
  assert.deepEqual([...r.images[0].data.slice(0, 4)], [255, 0, 0, 255]);
  assert.deepEqual(r.mesh.groups, [[0, 12, 0]]);
});
test('keys that add nothing are left out', (t) => {
  const file = path.join(tempDir(t), 'a.gltf'), p = new Pack(), n = 61, times = Array.from({ length: n }, (_, i) => i / 30);
  p.write(file, { scenes: [{ nodes: [0] }], nodes: [{ name: 'door', mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: p.add([[0, 0, 0], [1, 0, 0], [0, 1, 0]], 'VEC3') } }] }],
    animations: [{ samplers: [{ input: p.add(times, 'SCALAR'), output: p.add(times.map((x) => [x < 1 ? x : 2 - x, 0, 0]), 'VEC3') }, { input: p.add(times, 'SCALAR'), output: p.add(times.map(() => [0, 0, 0, 1]), 'VEC4') }], channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }, { sampler: 1, target: { node: 0, path: 'rotation' } }] }] });
  const [clip] = Object.values(importGltf(file, { name: 'door' }).clips);
  assert.deepEqual(clip.tracks, { 'bone:door.pos': [[0, [0, 0, 0]], [1, [1, 0, 0]], [2, [0, 0, 0]]] });
  assert.equal(clip.ease, 'linear');
});
test('importing a model into a project leaves it ready to use, and drawable', async (t) => {
  const root = tempProject(t), ws = new Workspace(root), text = (await ws.call('import', { file: strip(path.join(tempDir(t), 'strip.gltf')) })).text;
  assert.match(text, /strip_swing_arm/); assert.match(text, /sprites\/strip_skin\.png/);
  assert.ok(fs.existsSync(path.join(root, 'sprites', 'strip_skin.png')));
  await ws.call('edit', { changes: [{ file: 'scenes/main.json', json: { entities: { a: { mesh: 'strip', animator: 'strip_swing_arm' }, cam: { camera: {}, pos: [1, 1, 5] } } } }] });
  assert.deepEqual(ws.session.project.check(ws.session.host).errors, []);
  ws.session.sync();
  const w = ws.session.timeline.sim.world, f = buildFrame(w, { size: [60, 60], view: { pos: [1, 1, 5], look: [1, 1, 0] } }), r = renderSoft(ws.session.project.bundle, f, {}), seen = new Set();
  r.ids.forEach((id, i) => { if (id) seen.add([0, 1, 2].map((k) => (r.data[i * 4 + k] > 90 ? 1 : 0)).join('')); });
  assert.ok(seen.has('100') && seen.has('010') && seen.has('001'), `the texture's colours show: ${[...seen]}`);
});
test('JPEG files decode in every common form', () => {
  for (const kind of ['plain', 'small', 'progressive', 'grey']) {
    const r = decodeJpeg(Buffer.from(JPEGS[kind], 'base64'));
    assert.deepEqual([r.w, r.h], [40, 24]);
    for (let y = 0; y < 24; y += 5) for (let x = 0; x < 40; x += 7) {
      const c = [x * 6, y * 10, 200 - x * 3], g = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2], o = (y * 40 + x) * 4;
      c.forEach((v, i) => assert.ok(Math.abs(r.data[o + i] - (kind === 'grey' ? g : v)) < 11, `${kind} at ${x},${y}`));
    }
  }
  assert.throws(() => decodeJpeg(Buffer.from(JPEGS.cmyk, 'base64')), /4 colour channels/);
  assert.throws(() => decodeJpeg(Buffer.from('hello')), /not a JPEG/);
});
test('a damaged or odd model is refused with a reason', (t) => {
  const dir = tempDir(t), file = (n, change) => strip(path.join(dir, `${n}.gltf`), change);
  assert.throws(() => importGltf(file('a', (j) => ({ ...j, extensionsRequired: ['EXT_meshopt_compression'] }))), /EXT_meshopt_compression/);
  assert.throws(() => importGltf(file('b', (j) => ({ ...j, skins: [{ joints: [1, 9] }] }))), /node 9/);
  const r = importGltf(file('c', (j) => ({ ...j, images: [{ mimeType: 'image/webp', bufferView: 2 }, j.images[1]] })), { name: 'c' });
  assert.match(r.notes.join('\n'), /webp/);
  assert.equal(r.mesh.materials[0].texture, undefined);
});
