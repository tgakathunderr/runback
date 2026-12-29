import test from 'node:test';
import assert from 'node:assert/strict';
import { bundle, GROUND, near } from './helpers.js';
import { Timeline } from '../src/agent/timeline.js';
import { makeHost } from '../src/node/host.js';

const WALK = { ground: GROUND, hero: { character: { speed: 5 }, mesh: 'capsule', pos: [0, 1, 0] } };
const game = (extra = {}) => bundle({ ...WALK, ...extra.entities }, extra);
const x = (t) => t.sim.world.get('hero').pos[0];

test('seeking to any tick gives exactly the state that was there', () => {
  const t = new Timeline(game()), hashes = [];
  for (const plan of ['right:50', 'right+jump:20', 'left:45']) for (let i = 0; i < 5; i++) {
    hashes.push([t.tick, t.sim.world.hash()]);
    t.play(plan.replace(/\d+$/, (n) => n / 5));
  }
  for (const [tick, hash] of [...hashes].reverse()) { t.seek(tick); assert.equal(t.sim.world.hash(), hash, `tick ${tick}`); }
  t.seek(t.end);
  assert.equal(t.tick, 115);
});
test('playing after a rewind keeps the old future as a branch', () => {
  const t = new Timeline(game());
  t.play('right:60'); const far = x(t);
  t.seek(20); t.play('left:10');
  assert.deepEqual([t.kept, t.end, t.branches.get('run1').inputs.length], ['run1', 30, 60]);
  t.switchTo('run1');
  assert.ok(near(x(t), far, 1e-12));
});
test('branches never overwrite one another', () => {
  const t = new Timeline(game());
  t.play('right:40'); t.save('run1');
  t.seek(10); t.play('wait:5');
  assert.deepEqual([...t.branches.keys()], ['run1', 'run2']);
});
test('whatif compares plans and changes nothing', () => {
  const t = new Timeline(game());
  t.play('wait:20'); const before = t.sim.world.hash();
  const r = t.whatif(['right:30', 'left:30', 'wait:30'], { watch: ["w.get('hero').pos[0] > 1", 'nope.x'] });
  assert.deepEqual(r.map((o) => o.watch[0]), [true, false, false]);
  assert.match(r[0].watch[1], /^error/);
  assert.deepEqual([t.tick, t.sim.world.hash()], [20, before]);
});
test('until, wins and script errors stop a run early and say why', () => {
  const t = new Timeline(game({ entities: { judge: { script: 'judge' } }, scripts: { judge: "export function update(self, w) { if (w.tick === 50) w.win(); if (w.tick === 80) null.x; }" } }));
  assert.deepEqual(t.play('right:100', { until: 'w.tick >= 10' }), { from: 0, ran: 10, stopped: 'until' });
  assert.equal(t.play('right:100').stopped, 'win');
  assert.equal(t.play('right:100').stopped, 'error');
  assert.throws(() => t.play('right:10', { until: 'w.(' }), /isn't a valid expression/);
});
test('rebuilding with edited files replays the same inputs and notices the difference', () => {
  const t = new Timeline(game());
  t.play('right:60');
  assert.equal(t.rebuild(game()).changed, false);
  const fast = game(); fast.scenes.main.entities.hero.character.speed = 9;
  const { next, changed } = t.rebuild(fast);
  assert.equal(changed, true); assert.ok(x(next) > x(t) + 2); assert.equal(next.tick, 60);
});
test('a script that never returns is stopped, named, and the run recovers', () => {
  const t = new Timeline(game({ entities: { bad: { script: 'spin' } }, scripts: { spin: 'export function update(self, w) { if (w.tick === 45) while (true) {} }' } }), { host: { ...makeHost(), guard: (fn, ms) => makeHost().guard(fn, Math.min(ms, 400)) } });
  assert.throws(() => t.play('right:60'), /stopped at tick 45: a script on bad \(spin\) didn't return/);
  assert.equal(t.tick, 45);
  t.seek(10); assert.ok(x(t) > 0.3);
});
test('seeking outside the run and odd branch names are refused', () => {
  const t = new Timeline(game());
  assert.throws(() => t.seek(5), /covers 0 to 0/);
  assert.throws(() => t.save('../x'), /branch names/);
  assert.throws(() => t.switchTo('zz'), /no branch called/);
});
