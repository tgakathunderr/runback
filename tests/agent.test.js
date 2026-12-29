import test from 'node:test';
import assert from 'node:assert/strict';
import { bundle, sim, run, GROUND, FLAT } from './helpers.js';
import { observe, inspect, events, ascii, brief } from '../src/agent/observe.js';
import { explore, fuzz, defaultActions } from '../src/agent/explore.js';
import { checkAll, runTest } from '../src/agent/check.js';
import { guide, TOPIC_NAMES } from '../src/agent/guide.js';
import { outline } from '../src/agent/outline.js';
import { COMPONENT_NAMES } from '../src/core/components.js';
import { makeHost } from '../src/node/host.js';
import { Sim } from '../src/index.js';
import { buildFrame } from '../src/render/frame.js';

const LEVEL = { ground: GROUND, hero: { character: {}, mesh: 'capsule', tags: ['player'], pos: [0, 1, 0] }, goal: { body: { kind: 'static', trigger: true, size: [1, 2, 1] }, pos: [6, 1, 0], script: 'goal' }, cam: { camera: { follow: 'hero' } } };
const GOAL = { goal: "export function onEnter(self, w, other) { if (other.is('player')) w.win(); }" };

test('observe leads with the player and folds crowds', () => {
  const crowd = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`rock_${i}`, { prefab: 'rock', pos: [i * 2, 1, 5] }])), s = sim({ ...LEVEL, ...crowd }, { scripts: GOAL, prefabs: { rock: { mesh: 'box', body: {} } }, vars: { gold: 2 } });
  run(s, 30);
  const lines = observe(s).split('\n');
  assert.match(lines[0], /^main tick 30/); assert.match(lines[1], /gold: 2/); assert.match(lines[2], /^hero .*grounded/);
  assert.match(lines.join('\n'), /also: rock x5/);
});
test('inspect shows what differs from the defaults and what is touching', () => {
  const s = sim(LEVEL, { scripts: GOAL });
  run(s, 30);
  const text = inspect(s, s.world.get('hero'));
  assert.match(text, /tags player/); assert.match(text, /touching ground/);
});
test('event logs collapse repeats and put errors first', () => {
  const log = [{ tick: 1, type: 'log', text: 'hi' }, ...[2, 3, 4].map((tick) => ({ tick, type: 'error', text: 'boom' }))];
  assert.equal(events(log), 't2 ERROR boom (x3)\nt1 log hi');
});
test('the text map puts things where they are', () => {
  const s = sim({ map: { tilemap: { rows: ['#....#', '######'], legend: { '#': { color: 'gray' } } } }, hero: { character: {}, sprite: {}, tags: ['player'], pos: [2.5, 1.5] } }, { settings: FLAT }), rows = ascii(s).split('\n').slice(1);
  const heroRow = rows.findIndex((r) => r.includes('@'));
  assert.ok(heroRow >= 0 && rows[heroRow].indexOf('@') > rows[heroRow].indexOf('#') && rows[heroRow].indexOf('@') < rows[heroRow].lastIndexOf('#'), rows.join('\n'));
});
test('brief never prints more than it was asked to', () => {
  assert.ok(brief({ a: Array(500).fill('long text') }, 80).length <= 80);
});

test('explore finds a way, and the plan really works', () => {
  const s = sim(LEVEL, { scripts: GOAL });
  run(s, 5);
  const before = s.world.hash(), r = explore(s, { ms: 15000 });
  assert.equal(r.found, true); assert.equal(s.world.hash(), before);
  run(s, r.plan);
  assert.equal(s.world.outcome.result, 'win');
});
test('explore admits when it finds nothing', () => {
  const r = explore(sim({ ...LEVEL, wall: { mesh: { size: [1, 30, 80] }, body: 'static', pos: [3, 15, 0] } }, { scripts: GOAL }), { ms: 700 });
  assert.equal(r.found, false); assert.ok(r.cells > 5 && r.spots.length > 5);
});
test('explore reports script crashes with inputs that reproduce them', () => {
  const b = { ...GOAL, trap: "export function onEnter(self, w, other) { if (other.is('player')) other.nothing.x = 1; }" }, ents = { ...LEVEL, trap: { body: { kind: 'static', trigger: true, size: [1, 2, 9] }, pos: [2.5, 1, 0], script: 'trap' } }, s = sim(ents, { scripts: b });
  const r = explore(s, { ms: 15000 });
  assert.equal(r.errors.length >= 1, true);
  const again = sim(ents, { scripts: b });
  assert.ok(run(again, r.errors[0].plan).some((l) => l.type === 'error' && l.text === r.errors[0].text));
});
test('only buttons the game listens to are tried', () => {
  const s = sim(LEVEL, { scripts: { ...GOAL, x: "export function update(self, w) { if (w.pressed('fire')) w.log('x'); }" } });
  const a = defaultActions(s);
  assert.ok(a.includes('fire') && a.includes('jump') && !a.includes('use'));
  assert.equal(fuzz(s.bundle, { ticks: 100 }).errors.length, 0);
});

test('check passes a healthy project and runs its tests', () => {
  const b = bundle(LEVEL, { scripts: GOAL });
  b.tests = { win: { play: 'right:90', expect: "w.outcome === 'win'" }, far: { steps: [{ play: 'right:10', expect: ["w.get('hero').pos[0] > 100"] }] } };
  const r = checkAll(b, { host: makeHost() });
  assert.deepEqual([r.ok, r.errors, r.tests.map((t) => t.ok)], [false, [], [true, false]]);
  assert.match(r.tests[1].fails[0], /expected .* > 100, but .* is 0/);
});
test('check catches state that cannot be rewound', () => {
  const r = checkAll(bundle({ a: { script: 'a' }, cam: { camera: {} } }, { scripts: { a: 'const memory = { n: 0 };\nexport function update(self) { memory.n += 1; self.pos[0] = memory.n; }' } }));
  assert.match(r.errors[0].msg, /not repeatable.*module-level/);
});
test('check notices a camera that shows nothing and a hidden player', () => {
  const away = { ...LEVEL, cam: { camera: {}, pos: [0, 500, 0], rot: [0, 0, 0] } }, blocked = { ...LEVEL, cam: { camera: { look: [0, 1, 0] }, pos: [0, 2, 12] }, wall: { mesh: { size: [20, 12, 1] }, body: 'static', pos: [0, 6, 6] } };
  assert.match(checkAll(bundle(away, { scripts: GOAL })).warnings.map((w) => w.msg).join(), /sees nothing/);
  assert.match(checkAll(bundle(blocked, { scripts: GOAL })).warnings.map((w) => w.msg).join(), /can hardly see hero.*wall/);
});
test('a test that never reaches its condition fails', () => {
  const b = bundle(LEVEL, { scripts: GOAL }); b.tests = { t: { play: 'wait:20', until: 'w.outcome' } };
  assert.match(runTest(b, 't').fails[0], /never reached/);
});

test('the manual covers every topic and component', () => {
  for (const t of [...TOPIC_NAMES, ...COMPONENT_NAMES]) assert.ok(guide(t).length > 40, t);
  assert.throws(() => guide('charcter'), /"character"/);
});
test('the outline names everything in a project', () => {
  const b = bundle(LEVEL, { scripts: GOAL, prefabs: { rock: { mesh: 'box' } }, sounds: { ping: {} } }), text = outline(b);
  for (const x of ['hero [0, 1, 0]', 'prefabs/rock.json', 'scripts/goal.js', 'onEnter', 'sounds/  ping']) assert.ok(text.includes(x), `${x}\n${text}`);
});
test('for explore a ticking clock is no achievement', () => {
  const s = sim({ ground: GROUND, hero: { character: {}, pos: [0, 0.9, 0] }, time: { script: 'clock' } }, { scripts: { clock: 'export function update(self, w) { w.vars.clock = Math.floor(w.tick / 30); self.state.t = w.tick; }' } });
  const r = explore(s, { goal: 'false', ticks: 4000 });
  assert.equal(r.found, false);
  assert.equal(r.stages.length, 1);
});
test('explore finds teamwork: one player holds the door that another walks through', () => {
  const scripts = {
    plate: "export function start(self) { self.state.on = false; }\nexport function onEnter(self, w) { self.state.on = true; w.get('door').pos = [6, 9, 0]; }\nexport function onExit(self, w) { self.state.on = false; w.get('door').pos = [6, 2, 0]; }",
    goal: 'export function onEnter(self, w) { w.win(); }',
  };
  const s = sim({ ground: GROUND, a: { character: { player: 1 }, pos: [0, 0.9, -1] }, b: { character: { player: 2 }, pos: [0, 0.9, 1] }, plate: { body: { trigger: true, size: [1.5, 2, 1.5] }, pos: [-4, 1, 0], script: 'plate' }, door: { body: { kind: 'kinematic', size: [1, 4, 60] }, pos: [6, 2, 0] }, goal: { body: { trigger: true, size: [1, 2, 60] }, pos: [9, 1, 0], script: 'goal' } }, { scripts, config: { players: 2 } });
  s.step({}); const r = explore(s, { ms: 30000 }); assert.ok(r.found, `${r.cells} situations, ${r.ticks} ticks`); assert.match(r.plan, /p2\./);
});
test('the guide explains water, cars and languages with files that work', () => {
  for (const [topic, words] of [['water', ['"kind": "water"', 'scroll', 'dive', 'swimming']], ['cars', ['"wheel"', '"behind": true', 'handbrake']], ['languages', ['texts/en.json', 'w.saved.language', '"@']], ['look', ['trail', '|water', '"paint"']], ['testing', ['profile']]]) {
    const text = guide(topic);
    for (const w of words) assert.ok(text.includes(w), `${topic} says nothing of ${w}`);
    for (const line of text.split('\n')) for (const [, name, json] of line.matchAll(/((?:scenes|prefabs|texts|sprites)\/\w+\.json) (\{.*\})$/g)) assert.doesNotThrow(() => JSON.parse(json), `${topic}: ${name}`);
  }
});
/** The files and the entities that a guide topic writes out. */
function written(topic) {
  const out = { files: {}, things: {} };
  for (const line of guide(topic).split('\n')) {
    const file = line.match(/^  (\w+)\/([\w]+)\.json (\{.*\})$/), thing = line.match(/^  ("\w+": \{.*\})$/);
    if (file) (out.files[file[1]] ??= {})[file[2]] = JSON.parse(file[3]);
    if (thing) Object.assign(out.things, JSON.parse(`{${thing[1]}}`));
  }
  return out;
}
test('the car in the guide drives', () => {
  const { files, things } = written('cars'), b = bundle({ road: { mesh: { size: [90, 1, 300] }, body: 'static', pos: [0, -0.5, 100] }, van: { prefab: 'van', pos: [0, 1, 0] }, ...things }, files);
  assert.deepEqual(checkAll(b, { tests: false }).errors, []);
  const s = new Sim({ bundle: b });
  run(s, 'wait:60 up:120 up+right:30');
  assert.match(observe(s), /van .*4 of 4 wheels down/); assert.ok(s.world.get('van').pos[2] > 15 && s.world.get('van').pos[0] < -0.5);
});
test('things float and sink in the water of the guide as it says', () => {
  const { files, things } = written('water'), crate = (mass, x) => ({ mesh: 'box', body: { mass }, pos: [x, 0.5, 0] });
  const b = bundle({ ...things, floor: { mesh: { size: [50, 1, 50] }, body: 'static', pos: [0, -5, 0] }, crate: crate(1, 0), rock: crate(5, 4), cam: { camera: { look: 'crate' }, pos: [0, 4, 9] } }, files);
  assert.deepEqual(checkAll(b, { tests: false }).errors, []);
  const s = new Sim({ bundle: b });
  run(s, 600);
  assert.ok(Math.abs(s.world.get('crate').pos[1]) < 0.08, `${s.world.get('crate').pos[1]}`); assert.ok(s.world.get('rock').pos[1] < -3.9);
});
test('the texts in the guide say what they should', () => {
  const { files, things } = written('languages'), b = bundle({ cam: { camera: {} }, ...things, n: { ui: { text: '@found' } } }, { ...files, vars: { keys: 1, time: 9 } });
  assert.deepEqual(checkAll(b, { tests: false }).errors, []);
  assert.deepEqual(buildFrame(new Sim({ bundle: b }).world, { lang: 'de' }).ui.map((u) => u.text.map((l) => l.s).join()), ['Los', 'Noch 1 Schlüssel']);
});
