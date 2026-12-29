import test from 'node:test';
import assert from 'node:assert/strict';
import { Near } from '../src/physics/near.js';
import { nextRandom, v } from '../src/core/math.js';
import { Timeline } from '../src/agent/timeline.js';
import { sim, run, bundle, GROUND } from './helpers.js';

const dice = (seed) => { let s = seed; return (lo, hi) => { const [next, x] = nextRandom(s); s = next; return lo + x * (hi - lo); }; };
const collider = (i, pick) => {
  const size = [0.2, 1.5, 9, 60, 400][Math.floor(pick(0, 5))], lo = [pick(-90, 90), pick(-20, 20), pick(-90, 90)];
  return { i, slot: -1, kind: pick(0, 1) < 0.4 ? 'static' : 'dynamic', grow: pick(0, 1) < 0.5 ? 0 : pick(0, 2), lo, hi: lo.map((x) => x + size * pick(0.2, 1)) };
};
const overlaps = (a, b) => [0, 1, 2].every((k) => a.lo[k] - a.grow <= b.hi[k] + b.grow && b.lo[k] - b.grow <= a.hi[k] + a.grow);

test('the index finds exactly what looking at everything finds, whatever moves, grows or goes', () => {
  const pick = dice(5), near = new Near();
  let recs = Array.from({ length: 300 }, (_, i) => collider(i, pick));
  recs.forEach((r) => near.put(r));
  for (let round = 0; round < 60; round++) {
    recs = recs.filter(() => pick(0, 1) < 0.95);
    recs.forEach((r, i) => {
      const { slot, kind } = r, d = [pick(-0.2, 0.2), pick(-0.2, 0.2), pick(-0.2, 0.2)];
      r.i = i;
      if (pick(0, 1) < 0.1) Object.assign(r, collider(i, pick), { slot, kind }); else if (pick(0, 1) < 0.6) Object.assign(r, { lo: v.add(r.lo, d), hi: v.add(r.hi, d), grow: pick(0, 1) < 0.5 ? 0 : pick(0, 0.4) }); else return;
      near.put(r);
    });
    near.keep(recs);
    if (round % 4 === 3) { const back = collider(recs.length, pick); recs.push(back); near.put(back); }
    for (const r of recs.filter((_, i) => (i + round) % 5 < 2)) assert.deepEqual(near.beside(r).map((o) => o.i).sort((a, b) => a - b), recs.filter((o) => o !== r && overlaps(r, o)).map((o) => o.i));
    const lo = [pick(-80, 80), pick(-20, 20), pick(-80, 80)], at = { lo, hi: lo.map((x) => x + pick(0, 20)), grow: 0 };
    assert.deepEqual(near.within(at.lo, at.hi, 0), recs.filter((o) => overlaps(at, o)));
    assert.equal(near.size, recs.length);
  }
});

test('the index copes with colliders that are nowhere or far away', () => {
  const near = new Near(), odd = [[NaN, 0, 0], [Infinity, 0, 0], [1e12, 0, 0]].map((lo, i) => ({ i, slot: -1, grow: 0, lo, hi: lo.map((x) => x + 1) }));
  odd.forEach((r) => near.put(r));
  const box = { i: 3, slot: -1, grow: 0, lo: [0, 0, 0], hi: [1, 1, 1] };
  near.put(box);
  assert.ok(near.within([0, 0, 0], [1, 1, 1], 0).includes(box));
  odd.forEach((r) => near.remove(r));
  assert.equal(near.size, 1);
});

test('rays through a big world hit what they hit in a small one', () => {
  const pick = dice(9), entities = Object.fromEntries(Array.from({ length: 700 }, (_, i) => [`b${i}`, { mesh: ['box', 'sphere', 'cylinder'][i % 3], body: 'static', pos: [pick(-60, 60), pick(-10, 10), pick(-60, 60)], scale: pick(0.5, 3) }])), s = sim(entities), { phys } = s;
  run(s, 1);
  let found = 0;
  for (let i = 0; i < 200; i++) {
    const from = [pick(-70, 70), pick(-12, 12), pick(-70, 70)], dir = v.norm([pick(-1, 1), pick(-0.2, 0.2), pick(-1, 1)]), hit = phys.raycast(from, dir, 80);
    const best = phys.recs.flatMap((r) => r.cols.map((c) => phys.rayCol(from, dir, c)).filter((h) => h && h.t <= 80).map((h) => [h.t, r.e.name])).sort((a, b) => a[0] - b[0])[0];
    assert.deepEqual(hit && [hit.dist.toFixed(9), hit.entity.name], best ? [best[0].toFixed(9), best[1]] : null);
    if (hit) found++;
  }
  assert.ok(found > 40, `only ${found} rays hit`);
});

test('what a rewind brings back is solid again', () => {
  const s = sim({ ground: GROUND, table: { mesh: { size: [2, 1, 2] }, body: 'static', pos: [0, 0.5, 0] }, ball: { mesh: 'sphere', body: {}, pos: [0, 3, 0] } });
  run(s, 2);
  const before = s.world.snapshot();
  run(s, 120);
  const landed = s.world.hash();
  s.world.restore(before); s.world.get('table').destroy(); run(s, 200);
  assert.ok(s.world.get('ball').pos[1] < 0.6, 'without the table it falls to the ground');
  s.world.restore(before); run(s, 120);
  assert.equal(s.world.hash(), landed);
});

test('a crowd at rest costs no pairs, and wakes when something hits it', () => {
  const crates = Object.fromEntries(Array.from({ length: 27 }, (_, i) => [`c${i}`, { mesh: 'box', body: {}, pos: [(i % 3) * 1.01, 0.5 + Math.floor(i / 9), Math.floor(i / 3) % 3 * 1.01] }]));
  const s = sim({ ground: GROUND, ...crates });
  run(s, 240);
  assert.deepEqual([s.phys.stats.asleep, s.phys.stats.pairs], [27, 0]);
  s.world.spawn({ mesh: 'sphere', body: { mass: 20, vel: [30, 0, 0] } }, 'ball').pos = [-6, 1, 1];
  run(s, 30);
  assert.ok(s.phys.stats.asleep < 27);
});

test('a path goes around a round pillar wherever it stands now', () => {
  const s = sim({ ground: GROUND, pillar: { mesh: 'sphere', body: 'static', pos: [0, 0.5, 20], scale: 6 } });
  run(s, 1);
  const straight = s.api.path([-8, 0, 0], [8, 0, 0], 0.4);
  s.world.get('pillar').pos = [0, 0.5, 0];
  run(s, 1);
  assert.ok(s.api.path([-8, 0, 0], [8, 0, 0], 0.4).length > straight.length);
});

test('a rewound world goes on exactly like the first time when a platform stops', () => {
  const scripts = { lift: "export function start(self, w) { w.tween(self, 'pos', [0.5, 0, 0], 29 / 60); }", late: 'export function late(self, w) { if (w.tick < 20) self.pos = [w.tick * 0.05, 0, 0]; }' };
  for (const script of Object.keys(scripts)) {
    const line = new Timeline(bundle({ plat: { mesh: { size: [4, 1, 4] }, body: 'kinematic', script }, ball: { mesh: 'box', body: {}, pos: [0, 1, 0] } }, { scripts })), hashes = [];
    for (let i = 0; i < 90; i++) { line.play('wait:1'); hashes[line.tick] = line.sim.world.hash(); }
    for (const at of [10, 20, 30, 45, 60]) { line.seek(at); for (let i = at; i < 90; i++) { assert.equal(line.sim.world.hash(), hashes[i], `${script}: from ${at}, tick ${i}`); if (i < 89) line.sim.step({}); } }
  }
});
test('a ray may be as long as it likes', () => {
  const s = sim({ hero: { character: {}, pos: [0, 1, 0] }, ...Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`b${i}`, { mesh: 'box', body: 'static', pos: [(i % 20) * 3 - 30, -5, Math.floor(i / 20) * 3 - 30] }])), wall: { mesh: { size: [1, 50, 50] }, body: 'static', pos: [5000, 0, 0] } }), t = performance.now();
  s.step({});
  for (const max of [1e7, Infinity]) { assert.equal(s.phys.raycast([0, 20, 0], [0, 1, 0], max), null); assert.equal(s.phys.raycast([50, 20, 0], [1, 0, 0], max).entity.name, 'wall'); }
  assert.ok(performance.now() - t < 500, `${performance.now() - t} ms`);
});
