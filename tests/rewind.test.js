import test from 'node:test';
import assert from 'node:assert/strict';
import { bundle, sim, run, GROUND, FLAT, errorsIn } from './helpers.js';
import { Sim } from '../src/index.js';
import { Timeline } from '../src/agent/timeline.js';
import { checkAll } from '../src/agent/check.js';

/** Run a game straight through, and again from a snapshot in a fresh process-like Sim; both must agree. */
function sameAfterRewind(entities, opts, { at = 30, until = 200, plan = {} } = {}) {
  const b = bundle(entities, opts), live = new Sim({ bundle: b });
  let snap = null;
  for (let i = 0; i < until; i++) { if (i === at) snap = live.snapshot(); live.step(plan[i] || {}); }
  const again = new Sim({ bundle: b });
  again.restore(snap);
  for (let i = at; i < until; i++) again.step(plan[i] || {});
  assert.deepEqual(JSON.parse(JSON.stringify(again.snapshot())), JSON.parse(JSON.stringify(live.snapshot())));
  assert.equal(again.world.hash(), live.world.hash());
  return live;
}

test('a reference to something destroyed becomes null, live and after a rewind', () => {
  const s = sameAfterRewind({ t: { life: 1 }, a: { script: 'keep' } }, { scripts: { keep: `
    export function start(self, w) { self.state.t = w.get('t'); self.state.list = [w.get('t'), self]; w.vars.t = w.get('t'); self.state.n = 0; }
    export function update(self) { if (self.state.t) self.state.n++; }` } }, { at: 90 });
  const a = s.world.get('a');
  assert.equal(a.state.t, null); assert.equal(a.state.list[0], null); assert.equal(a.state.list[1], a);
  assert.equal(s.world.vars.t, null);
  assert.ok(a.state.n > 50 && a.state.n < 70);
});
test('references to entities of the previous scene become null', () => {
  const b = bundle({ a: { script: 'go' } }, { scripts: { go: "export function update(self, w) { w.vars.old = self; if (w.tick === 3) w.load('two'); }" } });
  b.scenes.two = { entities: { z: {} } };
  const s = new Sim({ bundle: b });
  run(s, 10);
  assert.equal(s.world.scene, 'two'); assert.equal(s.world.vars.old, null);
});
test('two names for one object stay one object after a rewind', () => {
  const s = sameAfterRewind({ a: { script: 'alias', body: { kind: 'kinematic' }, mesh: 'box' } }, { scripts: { alias: `
    export function start(self) { self.state.items = [{ hp: 500 }, { hp: 500 }]; self.state.cur = self.state.items[0]; self.state.home = self.pos; self.state.b = self.body; }
    export function update(self) { self.state.cur.hp--; self.pos[0] += 0.1; }` } });
  const { state } = s.world.get('a');
  assert.equal(state.items[0].hp, 300); assert.equal(state.items[1].hp, 500);
});
test('objects that would lose their methods or loop are refused by name', () => {
  const holds = (code) => {
    const s = sim({ a: { script: 'x' } }, { scripts: { x: `class Foe { hit() {} }\nexport function start(self) { ${code} }` } });
    run(s, 1);
    return () => s.snapshot();
  };
  assert.throws(holds('self.state.foe = new Foe();'), /a\.state\.foe holds a Foe/);
  assert.throws(holds('self.state.when = new Date(5);'), /a\.state\.when holds a/);
  assert.throws(holds('self.state.grid = new Float32Array(4);'), /a\.state\.grid holds a Float32Array/);
  assert.throws(holds('const o = {}; o.me = o; self.state.o = o;'), /a\.state\.o\.me contains itself/);
});
test('gravity can be changed by a script and rewinds with everything else', () => {
  const flip = (code) => ({ scripts: { flip: `export function update(self, w) { if (w.tick === 100) { ${code} } }` } });
  for (const code of ['w.gravity[1] = 10;', 'w.gravity = [0, 10, 0];', 'w.gravity = 10;']) {
    const s = sameAfterRewind({ g: { script: 'flip' }, ground: GROUND, ball: { mesh: 'sphere', body: {}, pos: [0, 0.5, 0] } }, flip(code));
    assert.ok(s.world.get('ball').pos[1] > 3, `${code} lifts even a ball that was asleep`);
  }
  const t = new Timeline(bundle({ g: { script: 'flip' } }, flip('w.gravity[1] = 10;')));
  t.play('wait:120'); assert.equal(t.sim.world.gravity[1], 10);
  t.seek(60); assert.equal(t.sim.world.gravity[1], -20);
});
test('a gravity that makes no sense is refused', () => {
  const s = sim({ a: { script: 'x' } }, { scripts: { x: "export function start(self, w) { w.gravity = 'up'; }" } });
  assert.match(errorsIn(run(s, 1))[0], /gravity is a number .* or \[x, y, z\]/);
});
test("editing a copy of the input doesn't rewrite the recorded inputs", () => {
  const t = new Timeline(bundle({ a: { script: 'slow' } }, { scripts: { slow: 'export function update(self, w) { const m = w.input.move; if (m) { m[0] *= 0.5; self.pos[0] += m[0]; } }' } }));
  t.play('right:5');
  assert.equal(t.sim.world.get('a').pos[0], 2.5);
  t.seek(0); t.seek(5);
  assert.equal(t.sim.world.get('a').pos[0], 2.5);
});
test('paths follow the level as it is now, live and after a rewind', () => {
  const rows = ['#########', '#...#...#', '#...#...#', '#...#...#', '#########'];
  const entities = { map: { tilemap: { plane: 'xz', rows, legend: { '#': { color: 'gray' } } }, script: 'open' }, floor: { mesh: { size: [40, 1, 40] }, body: 'static', pos: [4, -0.5, 2] },
    bot: { mesh: 'capsule', character: { control: 'script', speed: 4, radius: 0.3 }, nav: { target: 'goal' }, pos: [1.5, 1, 2.5] }, goal: { pos: [7.5, 1, 2.5] } };
  const scripts = { open: "export function update(self, w) { if (w.tick === 90) self.tilemap.rows = self.tilemap.rows.map((r, i) => (i > 0 && i < 4 ? '#.......#' : r)); }" };
  const s = sameAfterRewind(entities, { scripts }, { at: 60, until: 330 });
  assert.ok(s.world.get('bot').pos[0] > 6, `the bot got to x=${s.world.get('bot').pos[0]}`);
});
test('check plays the way it fuzzes and catches a game that differs after a rewind', () => {
  const leak = "const seen = [];\nexport function update(self, w) { if (w.held('jump')) seen.push(1); self.state.n = seen.length; }";
  const r = checkAll(bundle({ cam: { camera: {} }, a: { mesh: 'box', script: 'leak' } }, { scripts: { leak } }));
  assert.equal(r.ok, false);
  assert.match(r.errors.map((e) => e.msg).join('\n'), /not repeatable.*a\.state\.n/);
});
test('check covers props, tags and names too', () => {
  const s = sim({ a: {} }), h = s.world.hash(), a = s.world.get('a');
  a.tag('x'); const tagged = s.world.hash(); assert.notEqual(tagged, h);
  a.props.k = 1; assert.notEqual(s.world.hash(), tagged);
});
test('2D gravity set as a number still works', () => {
  assert.deepEqual(sim({ a: {} }, { settings: { ...FLAT, gravity: 0 } }).world.gravity, [0, 0, 0]);
});
