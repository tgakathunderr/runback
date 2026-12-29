import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, GROUND, FLAT, near, errorsIn } from './helpers.js';

const hero = (extra = {}, pos = [0, 0.91, 0]) => ({ mesh: { shape: 'capsule', size: [0.8, 1.8, 0.8] }, character: extra, pos });
const at = (s, n = 'hero') => s.world.get(n).pos;
const wall = (size, pos, rest = {}) => ({ mesh: { size }, body: { kind: 'static' }, pos, ...rest });

test('walks at its speed and stops', () => {
  const s = sim({ ground: GROUND, hero: hero() });
  run(s, 'wait:10 right:60');
  assert.ok(near(at(s)[0], 5.7, 0.4), `x=${at(s)[0]}`);
  run(s, 'wait:30');
  assert.equal(s.world.get('hero').vel[0], 0);
  assert.ok(near(at(s)[1], 0.9, 0.01));
});

test('jump reaches exactly the requested height', () => {
  for (const h of [1, 2, 3.5]) {
    const s = sim({ ground: GROUND, hero: hero({ jump: h }) });
    run(s, 'wait:10');
    let top = 0;
    for (let i = 0; i < 90; i++) { s.step({ jump: true }); top = Math.max(top, at(s)[1] - 0.9); }
    assert.ok(near(top, h, 0.03), `wanted ${h}, got ${top}`);
  }
});

test('holding jump does not bounce; double jump needs jumps: 2', () => {
  const s = sim({ ground: GROUND, hero: hero({ jumps: 2 }) }), one = sim({ ground: GROUND, hero: hero() });
  const peak = (x) => {
    let top = 0;
    for (const f of [...Array(15).fill({ jump: true }), {}, ...Array(60).fill({ jump: true })]) {
      x.step(f);
      top = Math.max(top, at(x)[1] - 0.9);
    }
    return top;
  };
  run(s, 'wait:5'); run(one, 'wait:5');
  assert.ok(peak(s) > 3, 'double jump goes higher');
  assert.ok(near(peak(one), 2, 0.05), 'single jump stays single');
});

test('climbs stairs but not a wall', () => {
  const ents = { ground: GROUND, hero: hero(), wall: wall([1, 1, 4], [-3, 0.5, 0]) };
  for (let i = 0; i < 6; i++) ents[`s${i}`] = wall([1, 0.3 * (i + 1), 4], [2 + i, 0.15 * (i + 1), 0]);
  const up = sim(ents), stop = sim(ents);
  run(up, 'wait:5 right:75');
  assert.ok(at(up)[1] > 2.3, `climbed to ${at(up)[1]}`);
  run(stop, 'wait:5 left:90');
  assert.ok(near(at(stop)[0], -2.1, 0.02), `wall stops at ${at(stop)[0]}`);
});

test('stands still on a slope and refuses steep ones', () => {
  const s = sim({ ramp: wall([20, 1, 6], [0, 0, 0], { rot: [0, 0, 30] }), hero: hero({}, [0, 2.5, 0]) });
  run(s, 'wait:60');
  const p = [...at(s)];
  run(s, 'wait:120');
  assert.ok(Math.abs(at(s)[0] - p[0]) < 1e-6, 'drifted');
  const steep = sim({ ground: GROUND, ramp: wall([20, 1, 6], [8, 2, 0], { rot: [0, 0, 65] }), hero: hero() });
  run(steep, 'right:180');
  assert.ok(at(steep)[1] < 1.6, `climbed to ${at(steep)[1]}`);
});

test('walks down stairs and slopes without leaving the ground', () => {
  const s = sim({ ramp: wall([20, 1, 6], [0, 0, 0], { rot: [0, 0, -25] }), hero: hero({}, [-5, 4.5, 0]) });
  run(s, 'wait:40');
  for (let i = 0; i < 60; i++) { s.step({ move: [1, 0] }); assert.ok(s.world.get('hero').grounded, `airborne at tick ${i}`); }
});

test('rides moving platforms, including upward', () => {
  const s = sim({ lift: { mesh: { size: [3, 0.5, 3] }, body: { kind: 'kinematic' }, mover: { path: [[0, 0, 0], [4, 3, 0]], speed: 2.5 } }, hero: hero({}, [0, 1.16, 0]) });
  run(s, 'wait:100');
  const d = at(s)[0] - s.world.get('lift').pos[0];
  assert.ok(Math.abs(d) < 0.1, `offset ${d}`);
  assert.ok(s.world.get('hero').grounded);
});

test('shoves light crates, not heavy ones', () => {
  const crate = (mass) => sim({ ground: GROUND, hero: hero(), crate: { mesh: 'box', body: { mass }, pos: [1.5, 0.5, 0] } });
  const light = crate(1), heavy = crate(500);
  run(light, 'wait:5 right:60'); run(heavy, 'wait:5 right:60');
  assert.ok(at(light, 'crate')[0] > 3, `light moved to ${at(light, 'crate')[0]}`);
  assert.ok(at(heavy, 'crate')[0] < 1.6, `heavy moved to ${at(heavy, 'crate')[0]}`);
});

test('2D platformer: tilemap floors, walls and prefab tiles', () => {
  const s = sim({ map: { tilemap: { rows: ['#........#', '#...o....#', '##########'], legend: { '#': { color: 'gray' }, o: { prefab: 'coin' } } } }, hero: { sprite: { size: [0.8, 0.9] }, character: { radius: 0.4, height: 0.9 }, pos: [1.6, 1.5] } },
    { settings: FLAT, prefabs: { coin: { sprite: {}, tags: ['coin'], body: { trigger: true, size: [0.6, 0.6, 1] }, script: 'coin' } }, scripts: { coin: 'export function onEnter(self, w, other) { if (other.is("hero")) { w.vars.coins = (w.vars.coins || 0) + 1; self.destroy(); } }' } });
  const log = run(s, 'wait:10 right:120');
  assert.deepEqual(errorsIn(log), []);
  assert.equal(s.world.vars.coins, 1);
  assert.ok(near(at(s)[0], 8.6, 0.02), `stopped at ${at(s)[0]}`);
  assert.equal(at(s)[2], 0);
});

test('two characters block each other', () => {
  const s = sim({ ground: GROUND, hero: hero(), other: { ...hero({ control: 'script' }), pos: [3, 0.91, 0] } });
  run(s, 'wait:5 right:60');
  assert.ok(at(s)[0] < 2.25, `x=${at(s)[0]}`);
});
