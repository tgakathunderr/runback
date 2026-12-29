import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, bundle } from './helpers.js';
import { Sim } from '../src/index.js';
import { getMesh, meshBounds, buildMesh } from '../src/assets/mesh.js';
import { simpler } from '../src/assets/simpler.js';
import { buildFrame } from '../src/render/frame.js';
import { renderSoft } from '../src/render/soft.js';

const triangles = (m) => m.indices.length / 3, ball = getMesh({}, 'sphere'), frame = (s, view) => buildFrame(s.world, { size: [320, 180], view, ui: false });
const drawn = (f) => f.draws.reduce((n, d) => n + (d.count ?? d.mesh.indices.length) / 3, 0);
/** A vase of 64 by 128 squares with two materials. */
const vase = { parts: [{ profile: Array.from({ length: 65 }, (_, i) => [0.3 + 0.1 * Math.sin(i / 5), i / 64 - 0.5]), segments: 128 }] };

test('a model gets simpler with fewer pixels, keeps its extent and never opens gaps', () => {
  const mesh = buildMesh({ profile: vase.parts[0].profile, segments: 128 }), counts = [400, 100, 40, 12].map((n) => { const s = simpler(mesh, n); return triangles(s?.mesh || mesh); });
  assert.equal(simpler(mesh, 4000), null, 'close by nothing changes'); assert.deepEqual([...counts].sort((a, b) => b - a), counts); assert.ok(counts[3] < 600, counts.join());
  const small = simpler(mesh, 40).mesh, a = meshBounds(mesh), b = meshBounds(small), size = a.hi[1] - a.lo[1];
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(a.lo[k] - b.lo[k]) < size / 30 && Math.abs(a.hi[k] - b.hi[k]) < size / 30);
  const where = (i) => [0, 1, 2].map((k) => small.positions[i * 3 + k]).join(), edges = new Map();
  for (let i = 0; i < small.indices.length; i += 3) for (let k = 0; k < 3; k++) { const e = [where(small.indices[i + k]), where(small.indices[i + (k + 1) % 3])].sort().join('|'); edges.set(e, (edges.get(e) || 0) + 1); }
  const ends = [a.lo[1], a.hi[1]], open = [...edges].filter(([e, n]) => n === 1 && !e.split('|').every((p) => ends.some((y) => Math.abs(p.split(',')[1] - y) < size / 30)));
  assert.equal(open.length, 0, 'every edge has a triangle on both sides, except at the open ends');
});
test('a simpler person bends without tearing: points at one place hang on the same bones', () => {
  const { mesh } = simpler(getMesh(bundle({}, { meshes: { man: { figure: {} } } }), 'man'), 100), hold = new Map();
  assert.ok(mesh.joints);
  for (let i = 0; i < mesh.positions.length / 3; i++) {
    const at = mesh.positions.subarray(i * 3, i * 3 + 3).join(), by = `${mesh.joints.subarray(i * 4, i * 4 + 4)} ${mesh.weights.subarray(i * 4, i * 4 + 4)}`;
    assert.equal(hold.get(at) ?? by, by); hold.set(at, by);
  }
});
test('small models are left alone', () => { assert.equal(simpler(getMesh({}, 'box'), 1), null); assert.equal(simpler(ball, 100000), null); });
test('far away a crowd costs a fraction and looks the same', () => {
  const people = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`p${i}`, { mesh: { shape: 'man' }, animator: { play: ['walk', 'run', 'wave', 'idle'][i % 4] }, pos: [i * 1.5 - 8, 0, 0] }]));
  const s = new Sim({ bundle: bundle({ ground: { mesh: { size: [400, 1, 400], color: '#447744' }, pos: [0, -0.5, 0] }, ...people }, { meshes: { man: { figure: {} } } }) });
  for (let i = 0; i < 20; i++) s.step({});
  const near = frame(s, { pos: [0, 2, 9], look: [0, 1, 0] }), far = frame(s, { pos: [0, 8, 90], look: [0, 1, 0] }); assert.ok(drawn(far) < drawn(near) * 0.5, `${drawn(far)} of ${drawn(near)} triangles`);
  const full = near.draws.filter((d) => d.part >= 0), whole = { ...far, draws: far.draws.map((d) => { const o = full.find((x) => x.id === d.id && x.part === d.part); return { ...d, mesh: o.mesh, key: o.key, at: o.at, count: o.count }; }) };
  const a = renderSoft(s.bundle, far, { ss: 2 }).data, b = renderSoft(s.bundle, whole, { ss: 2 }).data; let sum = 0, most = 0; a.forEach((x, i) => { const d = Math.abs(x - b[i]); sum += d; if (d > 40) most++; });
  assert.ok(sum / a.length < 0.3 && most < a.length * 0.002, `mean ${sum / a.length}, ${most} far off`);
});
test('light that surfaces pass on does not depend on how far away the camera is', () => {
  const s = sim({ a: { mesh: { shape: 'sphere', glow: 4 }, pos: [0, 1, 0] }, floor: { mesh: { size: [9, 1, 9] }, pos: [0, -0.5, 0] } }, { settings: { bounce: 1 } });
  const meshes = (z) => frame(s, { pos: [0, 3, z], look: [0, 0, 0] }).bounce.draws.map((d) => d.mesh); assert.deepEqual(meshes(6).map(triangles), meshes(200).map(triangles));
});
