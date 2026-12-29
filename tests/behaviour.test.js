import test from 'node:test';
import assert from 'node:assert/strict';
import { bundle, sim, run, GROUND, FLAT, errorsIn, near } from './helpers.js';
import { Sim } from '../src/index.js';
import { Timeline } from '../src/agent/timeline.js';
import { explore, fuzz } from '../src/agent/explore.js';
import { checkAll } from '../src/agent/check.js';
import { checkProject } from '../src/core/project.js';
import { parsePlan, formatPlan, cleanFrame } from '../src/core/input.js';

const y = (s, name) => s.world.get(name).pos[1];
const at = (tick, code, hook = 'update') => `export function ${hook}(self, w) { if (w.tick === ${tick}) { ${code} } }`;
const crate = { mesh: 'box', body: {}, pos: [0, 4.5, 0] };

test('a sleeping body falls when what holds it is taken away', () => {
  for (const hook of ['update', 'late']) {
    const s = sim({ ground: GROUND, shelf: { mesh: { size: [3, 1, 3] }, body: 'static', pos: [0, 3.5, 0], script: 'go' }, crate }, { scripts: { go: at(120, 'self.destroy();', hook) } });
    run(s, 110); assert.ok(s.world.get('crate')._.z, 'asleep first'); run(s, 120);
    assert.ok(near(y(s, 'crate'), 0.5, 0.05), `${hook}: rests at ${y(s, 'crate')}`);
  }
});
test('a sleeping body falls when its floor loses the collider, a tile or its solidity', () => {
  const shelf = { mesh: { size: [3, 1, 3] }, body: { kind: 'static' }, pos: [0, 3.5, 0], script: 'go' };
  for (const code of ["self.remove('body');", 'self.body.trigger = true;', 'self.body.offset = [9, 0, 0];']) {
    const s = sim({ ground: GROUND, shelf, crate }, { scripts: { go: at(120, code) } });
    run(s, 240); assert.ok(y(s, 'crate') < 1, `${code} left it at ${y(s, 'crate')}`);
  }
  const s = sim({ map: { tilemap: { rows: ['...', '###', '...', '###'], legend: { '#': { color: 'gray' } } }, script: 'go' }, box: { sprite: { size: [0.8, 0.8] }, body: {}, pos: [1.5, 3.5] } },
    { settings: FLAT, scripts: { go: at(150, "self.tilemap.rows = ['...', '#.#', '...', '###'];") } });
  run(s, 140); const high = y(s, 'box'); run(s, 200);
  assert.ok(high > 3 && y(s, 'box') < 1.6, `${high} then ${y(s, 'box')}`);
});
test('a sleeping body notices a new motor, new gravity and a lost rope', () => {
  const door = { mesh: { size: [2, 2, 0.2] }, body: {}, pos: [0, 1.05, 0], joint: { kind: 'hinge', anchor: [-1, 0, 0], axis: [0, 1, 0] }, script: 'go' };
  const s = sim({ ground: GROUND, door }, { scripts: { go: at(200, 'self.joint.motor = 90; self.joint.torque = 50;') } });
  run(s, 190); assert.ok(s.world.get('door')._.z); run(s, 60);
  assert.ok(Math.abs(s.world.get('door').rot[1]) > 5, `door turned to ${s.world.get('door').rot}`);
  const f = sim({ ground: GROUND, box: { mesh: 'box', body: {}, pos: [0, 0.5, 0], script: 'go' } }, { scripts: { go: at(100, 'self.body.gravity = -1;') } });
  run(f, 200); assert.ok(y(f, 'box') > 3);
  const r = sim({ ground: GROUND, hook: { pos: [0, 6, 0], script: 'go' }, bob: { mesh: 'sphere', body: { drag: 5 }, pos: [0, 4, 0], joint: { kind: 'rope', to: 'hook' } } }, { scripts: { go: at(400, 'self.destroy();', 'late') } });
  run(r, 390); assert.ok(y(r, 'bob') > 3); run(r, 200);
  assert.ok(y(r, 'bob') < 1);
});
test('onExit fires when the other side is destroyed, whenever that happens', () => {
  for (const hook of ['update', 'late']) {
    const s = sim({ plate: { mesh: { size: [2, 1, 2] }, body: { trigger: true }, pos: [0, 0.5, 0], script: 'plate' }, ground: GROUND, box: { mesh: 'box', body: {}, pos: [0, 0.6, 0], script: 'go' } },
      { scripts: { plate: 'export function start(self) { self.state.n = 0; }\nexport function onEnter(self) { self.state.n++; }\nexport function onExit(self, w, other) { self.state.n--; self.state.last = other.name; }', go: at(60, 'self.destroy();', hook) } });
    run(s, 50); assert.equal(s.world.get('plate').state.n, 1);
    run(s, 50); assert.equal(s.world.get('plate').state.n, 0, hook); assert.equal(s.world.get('plate').state.last, 'box');
  }
});
test('onDestroy runs for everything that is destroyed, including from other onDestroy handlers', () => {
  const s = sim({ a: { script: 'first' }, b: { script: 'second' } }, { scripts: {
    first: `${at(2, 'self.destroy();')}\nexport function onDestroy(self, w) { w.get('b').send('fall'); }`,
    second: 'export const on = { fall(self) { self.destroy(); } };\nexport function onDestroy(self, w) { w.vars.gone = self.name; }' } });
  const log = run(s, 5);
  assert.equal(s.world.vars.gone, 'b');
  assert.deepEqual(log.filter((l) => l.type === 'destroy').map((l) => l.text), ['a', 'b']);
});
test('destruction that never ends is stopped', () => {
  const s = sim({ a: { prefab: 'hydra' } }, { prefabs: { hydra: { script: 'hydra' } }, scripts: { hydra: `${at(1, 'self.destroy();')}\nexport function onDestroy(self, w) { w.spawn('hydra').destroy(); }` } });
  assert.match(errorsIn(run(s, 3)).join(), /onDestroy keeps destroying/);
});

test('every press is a press, even one right after another', () => {
  const s = sim({ buy: { ui: { kind: 'button', text: 'Buy' } }, shop: { script: 'shop' } }, { scripts: { shop: 'export const on = { buy(self, w) { w.vars.n = (w.vars.n || 0) + 1; } };' } });
  run(s, '2*(press(buy))'); run(s, 'press(buy)'); assert.equal(s.world.vars.n, 3);
  run(s, 'press(buy):30'); assert.equal(s.world.vars.n, 4);
});
test('plans with presses survive being written down', () => {
  const steps = [[{ ui: 'buy' }, 1], [{ ui: 'buy' }, 1], [{ move: [1, 0] }, 5]], text = formatPlan(steps);
  assert.equal(text, 'press(buy) press(buy) right:5');
  assert.deepEqual(parsePlan(text), steps);
  assert.deepEqual(parsePlan('press(buy)+right:4'), [[{ ui: 'buy', move: [1, 0] }, 1], [{ move: [1, 0] }, 3]]);
});
test('partial tilt means the same number when played, saved and recorded', () => {
  const [[f]] = parsePlan('move(0.12345,0):150');
  assert.deepEqual(f.move, [0.123, 0]);
  assert.deepEqual(parsePlan(formatPlan([[f, 1]]))[0][0], f);
  assert.deepEqual(cleanFrame({ move: [0.98765, 0], pointer: [0.11111, 2] }).move, [0.988, 0]);
});
test('plans that are absurdly long or unbalanced are refused quickly', () => {
  const t0 = Date.now();
  for (const p of ['1000*(wait:100000)', '999*(999*(999*(999*(right))))', 'wait:60000 wait:60000', '9999999*(right)']) assert.throws(() => parsePlan(p), /more than 100000 ticks/, p);
  assert.throws(() => parsePlan('9'.repeat(80000)), /isn't an input/);
  assert.throws(() => parsePlan('3*(right'), /\(.*never closed/); assert.throws(() => parsePlan('right)'), /nothing to close/);
  assert.ok(Date.now() - t0 < 1000);
  assert.deepEqual(parsePlan('2*(jump 2*(right:3 wait))').length, 10);
});

test('explore follows the player into the next level', () => {
  const lane = (script) => ({ entities: { ground: GROUND, hero: { mesh: 'capsule', character: {}, pos: [0, 1, 0] }, door: { mesh: 'box', body: { trigger: true }, pos: [3, 1, 0], script } } });
  const b = bundle({}, { scripts: { next: "export function onEnter(self, w, o) { if (o.is('hero')) w.load('two'); }", flag: "export function onEnter(self, w, o) { if (o.is('hero')) w.win(); }" } });
  b.scenes.main = lane('next'); b.scenes.two = lane('flag');
  const r = explore(new Sim({ bundle: b }), { ms: 8000 });
  assert.equal(r.found, true, `${r.cells} cells, ${r.deaths.length} deaths`);
});
test('whatif works after the game has been won', () => {
  const t = new Timeline(bundle({ a: { script: 'w' } }, { scripts: { w: at(5, 'w.win();') } }));
  t.play('wait:20');
  assert.deepEqual(t.whatif(['right:60']).map((r) => [r.ticks, r.stopped]), [[60, null]]);
});

test('a tween or clip that loses its target says so once and the game goes on', () => {
  const s = sim({ a: { sprite: {}, script: 'x' }, b: { sprite: {}, animator: { play: 'fade' }, script: 'y' } }, { settings: FLAT, clips: { fade: { length: 1, tracks: { 'self.sprite.opacity': [[0, 1], [1, 0]] } } },
    scripts: { x: `export function start(self, w) { w.tween(self, 'sprite.opacity', 0, 1); }\n${at(10, "self.remove('sprite');")}`, y: at(10, "self.remove('sprite');") } });
  const errors = errorsIn(run(s, 60));
  assert.equal(errors.length, 2);
  assert.match(errors.join('\n'), /tween of "sprite\.opacity" on a stopped/); assert.match(errors.join('\n'), /clips\/fade\.json.*b/);
  assert.equal(s.tick, 60);
});
test('animator conditions are tried when files are checked', () => {
  const bad = bundle({ a: { sprite: {}, animator: { rules: [{ when: 'velocity > 1', play: 'run' }] } } }, { clips: { run: { length: 1, tracks: { 'self.pos': [[0, [0, 0, 0]]] } } } });
  assert.match(checkProject(bad).errors.map((e) => e.msg).join('\n'), /velocity is not defined.*speed, vy, grounded/);
  const s = new Sim({ bundle: bad });
  assert.equal(errorsIn(run(s, 5)).length, 1); assert.equal(s.tick, 5);
});
test('clip tracks and eases are checked, and can not reach into prototypes', () => {
  const clips = { a: { tracks: { 'self.constructor.prototype.__proto__.polluted': [[0, 'yes']] } }, b: { tracks: { 'self.pos': [[0, [0, 0, 0]], [1, [1, 0, 0], 'bouncy']] } } };
  const b = bundle({ a: { sprite: {}, animator: { play: 'a' } } }, { clips }), msgs = checkProject(b).errors.map((e) => e.msg).join('\n');
  assert.match(msgs, /can't be used/); assert.match(msgs, /no easing "bouncy"/);
  run(new Sim({ bundle: b }), 3);
  assert.equal({}.polluted, undefined);
});

test('triggers and kinematic bodies move by their velocity', () => {
  const s = sim({ bullet: { mesh: 'sphere', body: { trigger: true, vel: [9, 0, 0] }, pos: [0, 2, 0] }, lift: { mesh: 'box', body: { kind: 'kinematic', vel: [0, 1, 0], spin: [0, 1, 0] }, pos: [5, 0, 5] } });
  run(s, 60);
  assert.ok(near(s.world.get('bullet').pos[0], 9)); assert.ok(near(y(s, 'bullet'), 2)); assert.ok(near(y(s, 'lift'), 1));
  assert.ok(near(s.world.get('lift').rot[1], 57.3, 0.2));
});
test('a flying trigger notices a wall, a resting one ignores the floor it sits in', () => {
  const s = sim({ wall: { mesh: { size: [1, 4, 4] }, body: 'static', pos: [5, 0, 0] }, bullet: { mesh: 'sphere', body: { trigger: true, vel: [9, 0, 0] }, script: 'hit' }, coin: { mesh: 'sphere', body: { trigger: true }, pos: [5, 0, 0], script: 'hit' } },
    { scripts: { hit: 'export function onEnter(self, w, o) { w.vars[self.name] = o.name; if (self.name === "bullet") self.destroy(); }' } });
  run(s, 60);
  assert.deepEqual([s.world.vars.bullet, s.world.vars.coin], ['wall', undefined]);
});
test('setting a velocity that would do nothing is an error with advice', () => {
  const s = sim({ a: { mesh: 'box', script: 'x' }, b: { mesh: 'box', body: 'static', script: 'x' } }, { scripts: { x: 'export function start(self) { self.vel = [5, 0, 0]; }' } }), e = errorsIn(run(s, 1));
  assert.match(e[0], /a has no body or character/); assert.match(e[1], /b is static/);
});
test('check warns when custom inputs leave the character without move or jump', () => {
  const b = bundle({ cam: { camera: {} }, ground: GROUND, hero: { mesh: 'capsule', character: {}, pos: [0, 1, 0] } }, { config: { inputs: { walk: { left: ['KeyA'], right: ['KeyD'] }, dash: ['KeyQ'] } } });
  const w = checkAll(b).warnings.map((x) => x.msg).join('\n');
  assert.match(w, /hero.*"move"/); assert.match(w, /hero.*"jump"/);
});
test('parents that go in circles or do not exist are found before playing', () => {
  const msgs = (e) => checkProject(bundle(e)).errors.map((x) => x.msg).join('\n');
  assert.match(msgs({ a: { parent: 'b' }, b: { parent: 'a' } }), /goes in a circle/);
  assert.match(msgs({ a: { children: { arm: {} } }, b: { parent: 'a/leg' } }), /no entity called "a\/leg"/);
  assert.equal(msgs({ a: { children: { arm: {} } }, b: { parent: 'a/arm' } }), '');
});
test('exports the compiler can not split are explained', () => {
  const lint = (src) => checkProject(bundle({}, { scripts: { x: src } })).errors.map((e) => `${e.path} ${e.msg}`).join('\n');
  assert.match(lint('export const speed = 1; export function update(self, w) {}'), /scripts\/x\.js:1 .*own line/);
  assert.match(lint('const z = 1;\nexport const a = 1, b = 2;'), /scripts\/x\.js:2 .*one name per export/);
  assert.equal(lint('export const a = [1, 2], z = 3;').length > 0, true);
  assert.equal(lint('export const a = [1, 2];\nexport const f = (p, q = 1) => p;'), '');
});
test("a scene's own vars start fresh every time it starts; the rest carries over", () => {
  const code = "export function update(self, w) { if (w.held('fire')) w.load('two'); if (w.held('use')) { w.vars.lives--; w.vars.found = 9; w.vars.score = 7; } }", entities = { a: { script: 'go' } };
  const b = bundle({}, { scripts: { go: code } });
  b.scenes = { main: { vars: { need: 4, found: 0, lives: 3 }, entities }, two: { vars: { need: 3, found: 0 }, entities } };
  const s = new Sim({ bundle: b });
  run(s, 'use fire'); assert.deepEqual({ ...s.world.vars }, { need: 3, found: 0, lives: 2, score: 7 });
  run(s, 'use fire'); assert.deepEqual({ ...s.world.vars }, { need: 3, found: 0, lives: 1, score: 7 });
  assert.deepEqual(b.scenes.two.vars, { need: 3, found: 0 });
});
test('explore remembers what was collected in every scene, not only the first', () => {
  const coin = { sprite: { size: 0.4 }, body: { trigger: true }, script: 'coin' }, floor = { sprite: { size: [16, 1] }, body: 'static', pos: [0, -0.5] };
  const level = (left, coins) => ({ settings: FLAT, vars: { left }, entities: { floor, hero: { character: {}, pos: [0, 0.9] }, ...Object.fromEntries(coins.map((x, i) => [`coin${i}`, { prefab: 'coin', pos: [x, 0.9] }])) } });
  const b = bundle({}, { prefabs: { coin }, scripts: { coin: "export function onEnter(self, w, o) { if (!o.is('hero')) return; self.destroy(); if (--w.vars.left === 0) w.scene === 'main' ? w.load('two') : w.win(); }" } });
  b.scenes = { main: level(1, [2]), two: level(3, [-5, -3, 6]) };
  const r = explore(new Sim({ bundle: b }), { ms: 15000 }), names = r.stages.map((x) => x.name);
  assert.equal(r.found, true); assert.ok(names.some((x) => x.startsWith('two')), names.join());
});
test('explore clicks through a title screen and copes with messages', () => {
  const b = bundle({}, { scripts: { menu: "export const on = { go(self, w) { w.load('two'); } };", far: "export function update(self, w) { w.vars.note = `You are at ${Math.round(self.pos[0])} now`; if (self.pos[0] > 5) w.win(); }" } });
  b.scenes = {
    main: { entities: { menu: { script: 'menu' }, go: { ui: { kind: 'button', text: 'Go' } }, off: { ui: { kind: 'button', text: 'No', visible: false } } } },
    two: { settings: FLAT, vars: { note: '' }, entities: { floor: { sprite: { size: [40, 1] }, body: 'static', pos: [0, -0.5] }, hero: { character: {}, pos: [0, 0.9], script: 'far' } } },
  };
  const s = new Sim({ bundle: b }), r = explore(s, { ms: 10000 });
  assert.equal(r.found, true); assert.match(r.plan, /press\(go\)/); assert.equal(r.stages.length, 2, 'a changing message is not progress');
  run(s, r.plan); assert.equal(s.world.outcome.result, 'win');
});
test('random play and exploring only press buttons that are there', () => {
  const b = bundle({}, { scripts: { menu: "export const on = { go(self, w) { w.load('two'); }, hide(self, w) { w.get('hide').ui.visible = false; } };", far: 'export function update(self, w) { if (self.pos[0] > 5) w.win(); }' } });
  const button = (text) => ({ ui: { kind: 'button', text } });
  b.scenes = { main: { entities: { menu: { script: 'menu' }, go: button('Go'), hide: button('Hide') } }, two: { settings: FLAT, entities: { floor: { sprite: { size: [40, 1] }, body: 'static', pos: [0, -0.5] }, hero: { character: {}, pos: [0, 0.9], script: 'far' } } } };
  for (let seed = 1; seed <= 5; seed++) {
    const wild = fuzz(b, { seed }); assert.deepEqual(wild.errors, []); assert.equal(wild.sim.world.scene, 'two');
    const s = new Sim({ bundle: b }), r = explore(s, { ms: 10000, seed });
    assert.deepEqual([r.found, r.errors], [true, []]); assert.deepEqual(errorsIn(run(s, r.plan)), []);
  }
});
