import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { bundle, GROUND } from './helpers.js';
import { Timeline } from '../src/agent/timeline.js';
import { profile, profileText } from '../src/agent/profile.js';
import { Workspace } from '../src/node/workspace.js';
import { createProject } from '../src/node/create.js';
import { main } from '../src/node/cli.js';
import { tempDir } from './tmp.js';

/** A game with a clock of its own that only its scripts move forward: costs has the milliseconds each one takes. Scripts can't reach a clock, so it is done from outside. */
const world = (costs, entities) => {
  const time = { ms: 0 }, scripts = Object.fromEntries(Object.keys(costs).map((k) => [k, 'export function update(self, w) { if (self.props.fail) throw new Error("no"); }']));
  const line = new Timeline(bundle({ GROUND, ...entities }, { scripts })), fresh = line.fresh.bind(line);
  line.fresh = (b) => {
    const s = fresh(b);
    s.mods = Object.fromEntries(Object.entries(s.mods).map(([k, m]) => [k, { ...m, update: (self, w) => { time.ms += costs[k](w.tick); m.update(self, w); } }]));
    return s;
  };
  return { clock: () => time.ms, line };
};
const SLOW = { slow: (tick) => (tick === 7 ? 40 : 2), quick: () => 0.5 };

test('it says which script takes how long, and which tick was the slowest', () => {
  const { clock, line } = world(SLOW, { a: { script: 'slow' }, b: { script: 'slow' }, c: { script: 'quick' } });
  const r = profile(line, { input: 'wait:20', clock });
  assert.equal(r.ticks, 20); assert.equal(r.worst.tick, 7); assert.ok(Math.abs(r.worst.ms - 80.5) < 1e-9);
  assert.deepEqual(r.scripts.map((s) => s.name), ['slow update', 'quick update']);
  assert.ok(Math.abs(r.scripts[0].ms - (19 * 4 + 80) / 20) < 1e-9); assert.equal(r.scripts[0].calls, 2);
  assert.equal(r.parts[0].name, 'scripts');
  assert.match(profileText(r, { fps: 60 }), /slow update[^\n]*2 calls/); assert.match(profileText(r, { fps: 60 }), /tick 7/);
});
test('it leaves the run as it was', () => {
  const { clock, line } = world(SLOW, { a: { script: 'slow' }, box: { mesh: 'box', body: {}, pos: [0, 5, 0] } });
  line.play('wait:30');
  const before = line.sim.world.hash(), log = line.log.length;
  profile(line, { input: 'wait:10', clock });
  assert.equal(line.sim.world.hash(), before); assert.equal(line.tick, 30); assert.equal(line.end, 30); assert.equal(line.log.length, log); assert.equal(line.sim.probe, null);
  profile(line, { clock });
  assert.equal(line.sim.world.hash(), before); assert.equal(line.tick, 30);
});
test('without an input it measures the run that led here', () => {
  const { clock, line } = world(SLOW, { a: { script: 'slow' } });
  line.play('wait:12');
  const r = profile(line, { clock });
  assert.equal(r.ticks, 12); assert.equal(r.from, 0); assert.equal(r.worst.tick, 7);
});
test('at the very start it lets some time pass', () => {
  const { clock, line } = world(SLOW, { a: { script: 'slow' } });
  assert.ok(profile(line, { clock }).ticks >= 60);
});
test('it counts what there is to simulate and to draw', () => {
  const { clock, line } = world({}, { a: { mesh: 'box', body: {}, pos: [0, 3, 0] }, b: { mesh: 'box', body: {}, pos: [3, 3, 0] }, cam: { camera: {}, pos: [0, 2, 12] } });
  const { counts } = profile(line, { input: 'wait:5', clock });
  assert.equal(counts.entities, 4); assert.equal(counts.bodies, 3); assert.equal(counts.asleep, 0); assert.equal(counts.triangles, 36); assert.ok(counts.batches >= 1 && counts.batches <= 3); assert.ok(counts.bytes > 100);
});
test('a script that fails is timed all the same', () => {
  const { clock, line } = world({ bad: () => 3 }, { a: { script: { use: 'bad', fail: true } } });
  assert.equal(profile(line, { input: 'wait:4', clock }).scripts[0].ms, 3);
});
test('agents can ask for it as a tool and from the command line', async (t) => {
  const root = createProject(path.join(tempDir(t), 'game'), '3d'), ws = new Workspace(root), out = [];
  const { text } = await ws.call('profile', { input: 'right:30' });
  assert.match(text, /30 ticks/); assert.match(text, /physics/); assert.match(text, /triangles/);
  assert.equal(await main(['profile', 'right:20', '--project', root], { out: (s) => out.push(s), err: (s) => out.push(s) }), 0);
  assert.match(out.join('\n'), /20 ticks/);
});
test('an input that lasts no time is refused with a hint', () => {
  const { clock, line } = world({}, { a: {} });
  for (const input of ['wait:0', '   ']) assert.throws(() => profile(line, { input, clock }), /right:120/);
});
