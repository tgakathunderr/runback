import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, near, GROUND } from './helpers.js';
import { quat, v } from '../src/core/math.js';
import { balance, partShapes } from '../src/physics/parts.js';

const TABLE = { parts: [{ size: [2, 0.2, 2], pos: [0, 0.9, 0] }, ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => ({ size: [0.2, 0.8, 0.2], pos: [x * 0.85, 0.4, z * 0.85] }))] };
const BUCKET = { parts: [{ size: [1, 0.1, 1], pos: [0, 0.05, 0] }, ...[[-1, 0], [1, 0], [0, -1], [0, 1]].map(([x, z]) => ({ size: [x ? 0.1 : 1, 1, z ? 0.1 : 1], pos: [x * 0.45, 0.5, z * 0.45] }))] };
const meshes = { table: TABLE, bucket: BUCKET }, of = (s, n) => s.world.get(n);
const thing = (shape, more = {}, body = {}) => ({ mesh: { shape }, body: { shape: 'parts', ...body }, ...more });

test('there is room under a table, and it carries what lies on it', () => {
  const s = sim({ ground: GROUND, table: thing('table', { pos: [0, 0.05, 0] }, { mass: 10 }), ball: { mesh: { shape: 'sphere', size: 0.6 }, body: { vel: [3, 0, 0] }, pos: [-3, 0.3, 0] }, cup: { mesh: { size: 0.3 }, body: {}, pos: [0.6, 1.3, 0.6] } }, { meshes });
  let least = 9; for (let i = 0; i < 120; i++) { s.step({}); least = Math.min(least, v.len(v.sub(of(s, 'ball').pos, [0, 0.3, 0]))); }
  assert.ok(least < 0.1, `the ball got as near as ${least}`); assert.ok(of(s, 'ball').pos[0] > 1.2, 'and out on the other side'); run(s, 200);
  assert.ok(near(of(s, 'cup').pos[1], 1.15, 0.03), `the cup is at ${of(s, 'cup').pos}`); assert.ok(near(of(s, 'table').pos[1], 0, 0.03)); assert.ok(of(s, 'table')._.z && of(s, 'cup')._.z, 'both sleep');
});
test('balls stay in a bucket, also when it is carried away', () => {
  const s = sim({ ground: GROUND, bucket: thing('bucket', { pos: [0, 0.05, 0] }, { kind: 'kinematic' }), ...Object.fromEntries([0, 1, 2, 3].map((i) => [`b${i}`, { mesh: { shape: 'sphere', size: 0.3 }, body: {}, pos: [(i % 2 - 0.5) * 0.35, 0.8 + i * 0.4, 0.1] }])) }, { meshes });
  run(s, 120); of(s, 'bucket').body.vel = [1, 0.5, 0]; run(s, 120); const at = of(s, 'bucket').pos; assert.ok(at[0] > 1.9);
  for (const i of [0, 1, 2, 3]) { const d = v.sub(of(s, `b${i}`).pos, at); assert.ok(Math.abs(d[0]) < 0.4 && d[1] > 0.1 && d[1] < 1 && Math.abs(d[2]) < 0.4, `ball ${i} is at ${d} in the bucket`); }
});
test('a rod goes through a ring, which can hang on it', () => {
  const s = sim({ rod: { mesh: { size: [4, 0.2, 0.2] }, body: { kind: 'static' }, pos: [0, 3, 0] }, ring: thing('torus', { mesh: { shape: 'torus', size: [1.4, 0.8, 1.4] }, rot: [0, 0, 90], pos: [0, 2.8, 0] }) });
  run(s, 400); const { pos } = of(s, 'ring'); assert.ok(pos[1] > 2 && pos[1] < 2.9, `the ring is at ${pos}`);
});
test('a thing with one heavy end tips over', () => {
  const hammer = { parts: [{ size: [0.2, 0.2, 2] }, { size: [1, 0.8, 0.6], pos: [0, 0, 1.2] }] };
  const s = sim({ ground: GROUND, edge: { mesh: { size: [2, 1, 2] }, body: { kind: 'static' }, pos: [0, 0.5, -1.2] }, hammer: thing('hammer', { pos: [0, 1.1, -0.4] }) }, { meshes: { hammer } });
  const { q } = of(s, 'hammer'); assert.ok(near(quat.rotate(q, [0, 0, 1.2])[1], 0, 0.01)); run(s, 200);
  assert.ok(quat.rotate(of(s, 'hammer').q, [0, 0, 1.2])[1] < -0.4, 'the middle of the handle lies on the edge, but the head pulls it down');
});
test('centre, volume and inertia of parts are those of the whole', () => {
  const whole = balance(partShapes([{ size: [2, 1, 3] }], [1, 1, 1], [0, 0, 0])), halves = balance(partShapes([{ size: [1, 1, 3], pos: [-0.5, 0, 0] }, { size: [1, 1, 3], pos: [0.5, 0, 0] }], [1, 1, 1], [0, 0, 0]));
  assert.ok(near(whole.volume, 6, 1e-9) && near(halves.volume, 6, 1e-9)); for (const i of [0, 1, 2]) { assert.ok(near(halves.com[i], 0, 1e-9)); assert.ok(near(halves.spin[i], whole.spin[i], 1e-6)); }
  assert.deepEqual(whole.spin.map((x) => +(12 / x).toFixed(6)), [10, 13, 5], 'as in a book: (y² + z²) m / 12');
  const ball = balance(partShapes([{ shape: 'sphere', size: 2, pos: [1, 2, 3] }], [1, 1, 1], [0, 0, 1])); assert.deepEqual(ball.com.map((x) => +x.toFixed(6)), [1, 2, 4]); for (const x of ball.spin) assert.ok(near(1 / x, 0.4, 1e-6));
});
test('a turned and stretched part still has its volume, also in a mirror', () => {
  for (const k of [[1, 1, 1], [2, 1, 0.5], [-1, 1, 1], [-2, -1, -3]]) for (const shape of ['box', 'cylinder', 'cone', 'wedge', 'capsule', 'sphere', 'torus']) {
    const part = { shape, size: [1, 1.2, 0.8], rot: [20, 40, 60], pos: [1, 2, 3] }, { volume, axes } = balance(partShapes([part], k, [0, 0, 0])), plain = balance(partShapes([{ ...part, rot: [0, 0, 0] }], [1, 1, 1], [0, 0, 0]));
    assert.ok(near(volume, plain.volume * Math.abs(k[0] * k[1] * k[2]), (1e-3 + plain.volume * 0.1) * Math.abs(k[0] * k[1] * k[2])), `${shape} by ${k}: ${volume} instead of ${plain.volume}`); assert.ok(near(Math.hypot(...axes), 1, 1e-6));
    for (const { t, h } of partShapes([part], k, [0, 0, 0])) if (t === 'hull') {
      const n = h.V.length / 3, mid = [0, 1, 2].map((a) => h.V.reduce((sum, x, i) => sum + (i % 3 === a ? x / n : 0), 0)); h.D.forEach((d, i) => assert.ok(d > v.dot(mid, [...h.N.slice(i * 3, i * 3 + 3)]), `${shape} by ${k} is inside out`));
    }
  }
});
test('a lopsided thing spins on without gaining speed', () => {
  const s = sim({ boomerang: thing('l', { pos: [0, 5, 0] }, { gravity: 0, spinDrag: 0, spin: [0.5, 3, 1] }) }, { meshes: { l: { parts: [{ size: [2, 0.1, 0.4], pos: [1, 0, 0] }, { size: [0.4, 0.1, 2], pos: [0, 0, 1] }] } } });
  const e = of(s, 'boomerang'), { com } = s.phys.rec(e.id) || (s.step({}), s.phys.rec(e.id)), middle = () => v.add(e.pos, quat.rotate(e.q, com)), from = middle(); run(s, 600);
  assert.ok(v.len(v.sub(middle(), from)) < 0.05, 'its centre of mass stays where it is'); assert.ok(v.len(e.body.spin) > 1.5 && v.len(e.body.spin) < 5, `spins at ${e.body.spin}`);
});
test('things made of parts go on the same after a rewind', () => {
  const s = sim({ ground: GROUND, ...Object.fromEntries([0, 1, 2, 3].map((i) => [`t${i}`, thing('table', { pos: [i * 0.3, 1 + i * 1.6, 0], rot: [i * 25, i * 40, 0] })])) }, { meshes });
  run(s, 60); const snap = s.world.snapshot(), on = () => { run(s, 200); return s.world.hash(); }, first = on(); s.restore(snap); assert.equal(on(), first);
});
test('a boat made of parts floats, and a ray goes between them', () => {
  const s = sim({ sea: { zone: { kind: 'water', size: [20, 10, 20] }, pos: [0, -5, 0] }, boat: thing('bucket', { pos: [0, 0.5, 0] }, { mass: 0.2 }), table: thing('table', { pos: [6, 2, 0] }, { kind: 'static' }) }, { meshes });
  run(s, 600); const y = of(s, 'boat').pos[1]; assert.ok(y > -1.2 && y < 0.3, `it floats at ${y}`);
  assert.equal(s.phys.raycast([4, 2.4, 0], [1, 0, 0], 4), null, 'under the table'); assert.equal(s.phys.raycast([4, 2.9, 0], [1, 0, 0], 4)?.entity.name, 'table');
});
test('a body of parts says what it needs', () => {
  assert.throws(() => sim({ a: { body: { shape: 'parts' } } }), /needs a mesh/); assert.throws(() => sim({ a: thing('vase') }, { meshes: { vase: { profile: [[0.2, 0], [0.4, 1]] } } }), /no list of parts/);
  assert.throws(() => sim({ a: thing('wall') }, { meshes: { wall: { parts: Array(65).fill({}) } } }), /65 solid pieces.*at most 64/);
});
test('a single part balances around its own middle, too', () => {
  const ledge = { mesh: { size: [0.8, 1, 1] }, body: { kind: 'static' }, pos: [1, 0.5, 0] };
  for (const part of [{ size: [2, 0.4, 0.4], pos: [1, 0, 0] }, { shape: 'tube', path: [[0, 0, 0, 0.2], [2, 0, 0, 0.2]] }]) {
    const s = sim({ ledge, rod: thing('rod', { pos: [0, 1.21, 0] }) }, { meshes: { rod: { parts: [part] } } }); run(s, 90);
    assert.ok(near(of(s, 'rod').pos[1], 1.2, 0.05), `${part.shape || 'box'}: the ledge is under its middle, but it lies at ${of(s, 'rod').pos}`);
  }
  const s = sim({ rod: thing('rod', { pos: [0, 5, 0] }) }, { meshes: { rod: { parts: [{ size: [4, 0.2, 0.2], rot: [0, 0, 45] }] } } }); s.step({});
  const { spin } = s.phys.rec(of(s, 'rod').id).poise; assert.deepEqual(spin.map((x) => Math.round(x * 100) / 100).sort((a, b) => a - b), [0.75, 0.75, 150]);
});
test('things without a size stay finite and stop nobody', () => {
  const flat = { parts: [{ size: [1, 0, 1] }, { size: [0, 1, 0] }] }, ball = { mesh: { shape: 'sphere' }, body: {}, pos: [0, 4, 0] };
  for (const a of [thing('flat', { pos: [0, 2, 0] }), thing('flat', { pos: [0, 2, 0], scale: 0 }), thing('flat', { pos: [0, 2, 0], mesh: { shape: 'flat', size: [0, 0, 0] } }), { mesh: 'box', body: {}, scale: 0, pos: [0, 2, 0] }]) {
    const s = sim({ ground: GROUND, a, ball }, { meshes: { flat } }); run(s, 240);
    assert.deepEqual(s.world.log.filter((l) => l.type === 'error'), []); assert.ok(of(s, 'a').pos[1] < 1, `it hangs at ${of(s, 'a').pos}`); assert.ok(of(s, 'ball').pos[1] < 1.7);
  }
});
test('a capsule among the parts is a real one, whichever way it points', () => {
  const at = (rot) => balance(partShapes([{ shape: 'capsule', size: [1, 3, 1], rot }], [1, 1, 1], [0, 0, 0])), up = at([0, 0, 0]), many = 24;
  // the same body in thin slices
  const slices = Array.from({ length: many * 6 }, (_, i) => { const y = (i + 0.5) / (many * 6) * 3 - 1.5, over = Math.max(0, Math.abs(y) - 1), r = Math.sqrt(Math.max(0, 0.25 - over * over)); return [y, r, Math.PI * r * r * 3 / (many * 6)]; });
  const m = slices.reduce((s, x) => s + x[2], 0), side = slices.reduce((s, [y, r, w]) => s + w * (y * y + r * r / 4), 0) / m, own = slices.reduce((s, [, r, w]) => s + w * r * r / 2, 0) / m;
  assert.ok(near(up.volume, m, 0.001)); up.spin.forEach((x, i) => assert.ok(near(1 / x, i === 1 ? own : side, 0.001), `${1 / x} and not ${i === 1 ? own : side}`));
  assert.deepEqual(at([20, 30, 70]).spin.map((x) => x.toFixed(4)).sort(), up.spin.map((x) => x.toFixed(4)).sort());
  const s = sim({ ground: GROUND, a: thing('log', { pos: [0, 1, 0] }) }, { meshes: { log: { parts: [{ shape: 'capsule', size: [0.6, 2, 0.6], rot: [0, 0, 90] }] } } }); run(s, 200); assert.ok(near(of(s, 'a').pos[1], 0.3, 0.02), `it lies at ${of(s, 'a').pos}`);
});
test('parts collide the way they are drawn', () => {
  const top = (part, x, z = 0, mesh = {}) => { const s = sim({ a: thing('m', { mesh: { shape: 'm', ...mesh } }, { kind: 'static' }) }, { meshes: { m: { parts: [part] } } }); return s.phys.raycast([x, 5, z], [0, -1, 0], 10)?.point[1]; };
  const slope = { shape: 'wedge', size: [1, 1, 1] }; assert.ok(top(slope, 0, -0.4) > 0.3 && top({ ...slope, size: [1, 1, -1] }, 0, 0.4) > 0.3, 'a negative size turns a part round');
  assert.ok(near(top({ shape: 'sphere', size: [2, 1, 1], rot: [0, 0, 90] }, 0, 0, { size: [0.5, 1, 1] }), 1, 0.02), 'a turned and stretched ball is no ball');
  const s = sim({ a: { mesh: { shape: 'capsule', size: [1, 3, 1] }, body: { shape: 'parts', kind: 'static' } } }); assert.ok(near(s.phys.raycast([5, 1, 0], [-1, 0, 0], 10).point[0], 0.5, 0.02), 'a capsule has straight sides');
});
test('mistakes in parts are explained, also while the game runs', () => {
  const ring = { shape: 'torus' }; assert.throws(() => sim({ a: thing('chain') }, { meshes: { chain: { parts: Array(6).fill(ring) } } }), /72 solid pieces.*at most 64/);
  const s = sim({ a: thing('table') }, { meshes: { ...meshes, vase: { profile: [[0.2, 0], [0.4, 1]] } } }); s.step({}); of(s, 'a').mesh.shape = 'vase';
  assert.throws(() => s.step({}), /"vase" has no list of parts/); assert.throws(() => partShapes([{ shape: 'tube' }], [1, 1, 1], [0, 0, 0]), /path|points/);
});
