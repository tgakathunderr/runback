import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/index.js';
import { checkProject } from '../src/core/project.js';
import { areasOf } from '../src/core/areas.js';
import { explore } from '../src/agent/explore.js';
import { observe } from '../src/agent/observe.js';
import { bundle, run, GROUND, errorsIn } from './helpers.js';

const floor = { mesh: { size: [20, 1, 20] }, body: 'static', pos: [0, -0.5, 0] }, hero = { mesh: 'capsule', character: { speed: 20, accel: 400 }, pos: [0, 1, 0] };
const coin = { mesh: 'sphere', body: { trigger: true }, script: 'coin', pos: [0, 1, 3] };
const scripts = {
  coin: 'export function onEnter(self, w, o) { if (o.name === "hero") { w.vars.coins = (w.vars.coins || 0) + 1; self.destroy(); } }',
  lamp: 'export function start(self, w) { self.state.n = 0; w.after(1, "tick"); }\nexport const on = { tick(self, w) { self.state.n++; self.state.post = w.get("post").name; w.after(1, "tick"); } };',
};
const camp = { settings: { sky: 'red' }, vars: { coins: 0 }, entities: { floor, coin, post: { mesh: 'box', body: 'static', pos: [4, 0.5, 4] }, lamp: { mesh: 'box', script: 'lamp', pos: [-4, 0.5, -4] }, crate: { mesh: 'box', body: {}, pos: [4, 0.5, -4] },
  hero, eye: { camera: {} }, sun: { light: {} }, title: { ui: 'Camp' }, sword: { parent: 'hero', mesh: 'box' }, label: { ui: { text: 'Post', follow: 'post' } } } };
/** A long road with a camp 100 units away from the start. */
const world = (over = {}, extra = {}) => ({ ...bundle({}, { scripts }), ...extra, scenes: { main: { entities: { road: { ...GROUND, mesh: { size: [600, 1, 6] } }, hero }, areas: { camp: { scene: 'camp', pos: [100, 0, 10], reach: 30 } }, ...over }, camp, ...extra.scenes } });
const play = (b, opts) => new Sim({ bundle: b, ...opts }), names = (s) => s.world.list.map((e) => e.name), go = (s, x, n = 40) => { s.world.get('hero').pos = [x, 1, 0]; return run(s, n); };

test('an area comes when a player gets near, at its place in the world, and goes when they leave', () => {
  const s = play(world());
  assert.deepEqual(names(s), ['road', 'hero']);
  const log = go(s, 80);
  assert.ok(log.some((l) => l.type === 'area' && l.text === 'camp is here'));
  assert.deepEqual(s.world.get('camp/post').pos, [104, 0.5, 14]);
  go(s, 0);
  assert.deepEqual(names(s), ['road', 'hero']);
});

test('what a scene needs only when it is played by itself stays out of the big world', () => {
  const s = play(world());
  go(s, 80);
  assert.deepEqual(names(s).filter((n) => n.startsWith('camp/')).sort(), ['camp/coin', 'camp/crate', 'camp/floor', 'camp/label', 'camp/lamp', 'camp/post']);
  assert.deepEqual(names(play(world(), { scene: 'camp' })).length, 11, 'alone it is complete');
});

test('an area is found again just as it was left: things taken, moved, counted and still to come', () => {
  const s = play(world());
  go(s, 80);
  s.world.get('camp/coin').destroy();
  s.world.get('camp/crate').pos = [95, 0.5, 6];
  run(s, 100);
  const before = { n: s.world.get('camp/lamp').state.n, ids: s.world.list.map((e) => e.id), crate: s.world.get('camp/crate').pos };
  go(s, 0, 400);
  assert.equal(s.world.get('camp/lamp'), null);
  go(s, 80, 2);
  assert.equal(s.world.get('camp/coin'), null);
  assert.deepEqual(s.world.list.map((e) => e.id), before.ids);
  assert.ok(Math.abs(s.world.get('camp/crate').pos[0] - before.crate[0]) < 0.01);
  assert.ok(s.world.get('camp/lamp').state.n - before.n <= 1, 'time stood still there');
  const n = s.world.get('camp/lamp').state.n;
  run(s, 121);
  assert.equal(s.world.get('camp/lamp').state.n, n + 2, 'and goes on now');
});

test('scripts in an area find their neighbours by the names in their own scene', () => {
  const s = play(world()), log = go(s, 80, 100);
  assert.deepEqual(errorsIn(log), []);
  assert.equal(s.world.get('camp/lamp').state.post, 'camp/post');
});

test('rewinding across arrivals and departures gives the same world, also in another run', () => {
  const s = play(world()), at = [];
  for (const x of [0, 80, 0, 80]) { go(s, x, 50); at.push([s.world.snapshot(), s.world.hash()]); }
  const other = play(world());
  for (const [snap, hash] of at) for (const sim of [s, other]) { sim.restore(structuredClone(snap)); assert.equal(sim.world.hash(), hash); }
  s.restore(at[1][0]); go(s, 0, 50); assert.equal(s.world.hash(), at[2][1]);
  other.restore(structuredClone(at[2][0])); go(other, 80, 50); assert.equal(other.world.hash(), at[3][1]);
});

test('things that came along with a player stay, and are not there twice when the area returns', () => {
  const s = play(world());
  go(s, 80);
  s.world.get('hero').pos = [0, 1, 0]; s.world.get('camp/crate').pos = [2, 0.6, 0];
  run(s, 60);
  assert.deepEqual(names(s), ['road', 'hero', 'camp/crate']);
  go(s, 80);
  assert.equal(names(s).filter((n) => n === 'camp/crate').length, 1);
  assert.equal(s.world.list.filter((e) => e.area === 'camp').length, 5);
});

test('what a script in an area makes belongs to the area', () => {
  const s = play(world({}, { scripts: { ...scripts, lamp: 'export function start(self, w) { w.spawn({ mesh: "box" }, { pos: self.pos }, "moth"); }' } }));
  go(s, 80); go(s, 0);
  assert.equal(s.world.get('moth'), null);
  go(s, 80);
  assert.equal(names(s).filter((n) => n === 'moth').length, 1);
});

test('leaving an area ends what was touched there, and what others remember of it', () => {
  const watcher = 'export function onEnter(self, w, o) { if (o.name !== "camp/ball") return; self.state.in = o; w.vars.log = "in"; }\nexport function onExit(self, w, o) { if (o.name === "camp/ball") w.vars.log = "out"; }';
  const b = world({ entities: { hero, long: { body: { kind: 'kinematic', trigger: true, size: [300, 4, 4] }, script: 'watch' }, road: GROUND } }, { scripts: { watch: watcher }, scenes: { camp: { entities: { floor, ball: { mesh: 'sphere', body: { kind: 'kinematic' }, pos: [0, 1, -10] } } } } });
  const s = play(b);
  go(s, 80);
  assert.equal(s.world.vars.log, 'in');
  go(s, 0);
  assert.equal(s.world.vars.log, 'out');
  assert.equal(s.world.get('long').state.in, null);
});

test('a joint in an area holds on to the place it was made for', () => {
  const camp2 = { entities: { bell: { mesh: 'box', body: {}, pos: [0, 3, 0], joint: { kind: 'rope', length: 2, toAnchor: [0, 5, 0] } }, chain: { mesh: 'box', body: {}, pos: [0, 1.5, 0], joint: { kind: 'rope', length: 1.6, to: 'bell' } } } };
  const s = play(world({}, { scenes: { camp: camp2 } }));
  go(s, 80, 240);
  const alone = play(world({}, { scenes: { camp: camp2 } }), { scene: 'camp' });
  run(alone, 240);
  for (const n of ['bell', 'chain']) for (const [k, off] of [100, 0, 10].entries()) assert.ok(Math.abs(s.world.get(`camp/${n}`).pos[k] - off - alone.world.get(n).pos[k]) < 0.01, `${n} at ${s.world.get(`camp/${n}`).pos}`);
});

test('a map lays out a huge world of which only the neighbourhood is there', () => {
  const rows = Array.from({ length: 100 }, (_, r) => Array.from({ length: 100 }, (_, c) => 'ab.'[(r * 7 + c) % 3]).join(''));
  const s = play(world({ entities: { hero: { ...hero, pos: [1000, 1, 1000] }, base: { body: { kind: 'static', size: [4000, 1, 4000] }, pos: [2000, -1.5, 2000] } }, areas: { land: { map: rows, legend: { a: 'camp', b: 'camp' }, tile: 40, reach: 75 } } }));
  const here = () => new Set(s.world.list.map((e) => e.area).filter(Boolean));
  const first = here();
  assert.ok(first.size > 5 && first.size < 20, `${first.size} areas`);
  assert.ok(first.has('land_24_24') || first.has('land_25_25') || first.has('land_25_24'));
  let most = 0;
  for (let i = 0; i < 300; i++) { s.step({ move: [1, 0] }); most = Math.max(most, s.world.list.length); }
  assert.ok(most < 200, `${most} things at once`);
  assert.notDeepEqual([...here()].sort(), [...first].sort());
});

test('teleporting into a distant area lands on its floor', () => {
  const s = play(world());
  s.world.get('hero').pos = [100, 1, 14];
  run(s, 60);
  assert.ok(s.world.get('hero').pos[1] > 0.5);
});

test('a new scene starts without the areas of the old one, and a restart brings them back fresh', () => {
  const s = play(world());
  go(s, 80);
  s.world.get('camp/coin').destroy(); run(s, 2);
  s.api.load('main'); run(s, 2);
  assert.deepEqual([names(s), s.world.areas], [['road', 'hero'], {}]);
  go(s, 80, 1);
  assert.ok(s.world.get('camp/coin'));
});

test('what saying goodbye to an area destroys is gone in the same tick, so a rewind agrees', () => {
  const b = world({ entities: { hero, road: GROUND, long: { body: { kind: 'kinematic', trigger: true, size: [300, 4, 4] }, script: 'watch' }, flag: { mesh: 'box' } } }, { scripts: { watch: 'export function onExit(self, w, o) { if (o.name === "camp/ball") { self.state.last = w.get("flag"); w.destroy("flag"); } }' }, scenes: { camp: { entities: { floor, ball: { mesh: 'sphere', body: { kind: 'kinematic' }, pos: [0, 1, -10] } } } } });
  const s = play(b);
  go(s, 80);
  s.world.get('hero').pos = [0, 1, 0];
  for (let i = 0; i < 30; i++) { s.step({}); const snap = structuredClone(s.snapshot()), hash = s.world.hash(); s.restore(snap); assert.equal(s.world.hash(), hash, `tick ${s.tick}`); }
  assert.equal(s.world.get('flag'), null);
});

test('without a player or camera nothing leaves', () => {
  const s = play(world());
  go(s, 80);
  s.world.get('hero').destroy();
  run(s, 60);
  assert.deepEqual(s.areas.here, ['camp']);
});

test('check explains mistakes in areas', () => {
  const bad = world({ areas: { hero: { scene: 'camp' }, x: { scene: 'cmap' }, y: { scene: 'main' }, z: {}, m: { map: ['ab'], legend: { a: 'camp' } }, n: { scene: 'camp', rech: 3 }, flat: { scene: 'flat' }, deep: { scene: 'deep' } } }, { scenes: { flat: { settings: { mode: '2d' }, entities: {} }, deep: { areas: { a: { scene: 'camp' } }, entities: {} } } });
  const text = checkProject(bad).errors.map((e) => `${e.path}: ${e.msg}`).join('\n');
  for (const part of [/areas\.hero: .*entity/, /areas\.x\.scene: .*"camp"/, /areas\.y.*itself/, /areas\.z: .*scene.*map/, /areas\.m.*"b"/, /areas\.n\.rech: .*reach/, /areas\.flat.*2d/, /areas\.deep.*areas of its own/]) assert.match(text, part);
  assert.deepEqual(checkProject(world()).errors, []);
});

test('an agent sees which areas are here, and explore finds what lies in them', () => {
  const s = play(world());
  assert.match(observe(s), /areas here: none of 1/);
  go(s, 80);
  assert.match(observe(s), /areas here: camp \(1 of 1\)/);
  const lane = { ...GROUND, mesh: { size: [30, 1, 3] } }, nook = { entities: { floor: { ...floor, mesh: { size: [4, 1, 4] } }, coin: { ...coin, pos: [0, 1, 0] } } };
  const b = world({ entities: { hero: { ...hero, character: { speed: 8 } }, lane }, areas: { a: { scene: 'nook', pos: [13, 0, 0], reach: 5 }, b: { scene: 'nook', pos: [-13, 0, 0], reach: 5 } } }, { scenes: { nook } });
  const found = explore(play(b), { goal: 'w.vars.coins >= 2', ms: 30000 });
  assert.ok(found.found, JSON.stringify(found).slice(0, 300));
});
test('a dot or a space is empty unless the legend gives it a scene', () => {
  const names = (legend) => areasOf({ areas: { land: { map: ['a. ', '...'], legend } } }).map((a) => a.name);
  assert.deepEqual(names({ a: 'camp' }), ['land_0_0']); assert.deepEqual(names({ a: 'camp', '.': 'field' }), ['land_0_0', 'land_1_0', 'land_0_1', 'land_1_1', 'land_2_1']);
});
