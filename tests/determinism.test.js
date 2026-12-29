import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, GROUND, FLAT, errorsIn } from './helpers.js';
import * as M from '../src/core/math.js';

const busy = () => {
  const ents = { ground: GROUND, hero: { mesh: 'capsule', character: {}, pos: [0, 0.91, 5], script: 'hero' }, lift: { mesh: { size: [3, 0.4, 3] }, body: { kind: 'kinematic' }, mover: { path: [[0, 0, 0], [0, 3, 0]] }, pos: [6, 0.2, 0] },
    door: { mesh: { size: [2, 2, 0.2] }, body: {}, pos: [-6, 1.2, 0], joint: { kind: 'hinge', anchor: [-1, 0, 0], axis: [0, 1, 0] } }, chaser: { mesh: 'capsule', character: { control: 'script', speed: 3 }, nav: 'hero', pos: [-3, 0.91, -5] }, cam: { camera: { follow: 'hero' } } };
  for (let i = 0; i < 12; i++) ents[`b${i}`] = { mesh: i % 3 ? 'box' : 'sphere', body: { bounce: 0.3 }, pos: [(i % 4) * 0.9, 1 + i * 0.8, (i % 3) * 0.5], rot: [i * 11, i * 7, 0] };
  return sim(ents, { scripts: { hero: `
    export const props = { every: 20 };
    export function start(self, w) { self.state.shots = 0; w.after(0.5, 'beat'); }
    export function update(self, w, dt) {
      if (w.tick % self.props.every === 0) { const s = w.spawn({ mesh: { shape: 'sphere', size: 0.3 }, body: { vel: [w.range(-5, 5), 6 * Math.random(), -8] }, life: 1.5, tags: ['shot'] }, { pos: v.add(self.pos, [0, 1.5, 0]) }); self.state.last = s; self.state.shots++; }
    }
    export const on = { beat(self, w) { w.vars.beats = (w.vars.beats || 0) + 1; w.tween(self, 'scale', [1, 1 + Math.sin(w.time) * 0.1, 1], 0.2); w.after(0.5, 'beat'); } };` } });
};
const PLAN = 'wait:20 right:40 right+jump:10 up:50 left+jump:3 wait:60 down:40';

test('the same inputs give the same world, tick for tick', () => {
  const a = busy(), b = busy();
  assert.deepEqual(errorsIn(run(a, PLAN)), []);
  run(b, PLAN);
  assert.equal(a.world.hash(), b.world.hash());
  assert.ok(a.world.vars.beats > 5);
});

test('a different seed gives a different world', () => {
  const a = busy(), b = busy();
  b.world.rng = 99;
  run(a, 60); run(b, 60);
  assert.notEqual(a.world.hash(), b.world.hash());
});

test('rewinding to any tick and replaying reproduces the future exactly', () => {
  const s = busy(), frames = [], hashes = [], snaps = {};
  for (let i = 0; i < 240; i++) {
    if ([1, 37, 100, 171].includes(i)) snaps[i] = JSON.parse(JSON.stringify(s.snapshot()));
    const f = { move: [Math.sign(Math.sin(i / 20)), Math.sign(Math.cos(i / 33))], jump: i % 50 < 5 };
    frames.push(f); s.step(f); hashes.push(s.world.hash());
  }
  for (const t of Object.keys(snaps).map(Number)) {
    s.restore(snaps[t]);
    for (let i = t; i < 240; i++) { s.step(frames[i]); assert.equal(s.world.hash(), hashes[i], `from ${t}, diverged at tick ${i}`); }
  }
});

test('sleeping bodies stay asleep across a rewind', () => {
  const s = sim({ ground: GROUND, a: { mesh: 'box', body: {}, pos: [0, 0.5, 0] }, b: { mesh: 'box', body: {}, pos: [0, 1.5, 0] }, ball: { mesh: 'sphere', body: { vel: [4, 0, 0] }, pos: [-20, 0.5, 0] } });
  run(s, 150);
  assert.ok(s.phys.stats.asleep >= 2);
  const snap = s.snapshot();
  run(s, 200); const h = s.world.hash();
  s.restore(snap); run(s, 200);
  assert.equal(s.world.hash(), h);
});

test('snapshots are detached from the live world', () => {
  const s = busy(); run(s, 30);
  const snap = s.snapshot(), before = JSON.stringify(snap);
  run(s, 60);
  assert.equal(JSON.stringify(snap), before);
});

test('state that cannot be rewound is refused with an explanation', () => {
  const s = sim({ a: { script: 'x' } }, { scripts: { x: 'export function start(self) { self.state.cb = () => 1; }' } });
  run(s, 1);
  assert.throws(() => s.snapshot(), /a\.state\.cb holds a function/);
});

test('2D scenes rewind too', () => {
  const s = sim({ floor: { sprite: { size: [20, 1] }, body: { kind: 'static' } }, a: { sprite: {}, body: {}, pos: [0, 5], rot: 30 }, hero: { sprite: {}, character: { height: 1 }, pos: [3, 3] } }, { settings: FLAT });
  run(s, 20); const snap = s.snapshot(); run(s, 'left:80 left+jump:20'); const h = s.world.hash();
  s.restore(snap); run(s, 'left:80 left+jump:20');
  assert.equal(s.world.hash(), h);
});

test('engine math agrees with the platform to the last few bits', () => {
  for (let i = -5000; i < 5000; i++) {
    const x = i * 0.0173, y = Math.abs(x) + 1e-4;
    for (const f of ['sin', 'cos', 'atan']) assert.ok(Math.abs(M[f](x) - Math[f](x)) < 1e-14, `${f}(${x})`);
    assert.ok(Math.abs(M.log(y) - Math.log(y)) < 1e-14); assert.ok(Math.abs(M.exp(x / 20) / Math.exp(x / 20) - 1) < 1e-14);
    assert.ok(Math.abs(M.pow(y, 1.7) / Math.pow(y, 1.7) - 1) < 1e-13); assert.ok(Math.abs(M.atan2(x, 1 - y) - Math.atan2(x, 1 - y)) < 1e-14);
  }
  assert.equal(M.atan2(0, -1), Math.PI); assert.ok(Number.isNaN(M.asin(2))); assert.equal(M.pow(2, 10), 1024); assert.equal(M.exp(1000), Infinity);
});
