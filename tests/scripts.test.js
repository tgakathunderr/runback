import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, bundle, run, errorsIn, near, GROUND } from './helpers.js';
import { transformModule } from '../src/core/script.js';
import { lintScript } from '../src/core/lint.js';
import { checkProject, pretty } from '../src/core/project.js';
import { parsePlan, formatPlan, cleanFrame } from '../src/core/input.js';
import { suggest, parseColor } from '../src/core/schema.js';
import { math, Sim } from '../src/index.js';

const one = (code, extra = {}, opts = {}) => sim({ a: { script: 'a', ...extra } }, { scripts: { a: code }, ...opts });

test('hooks, timers, events and tweens run in order', () => {
  const s = one(`
    export const props = { by: 2 };
    export function start(self, w) { self.state.n = 0; w.after(0.1, 'ping', 5); w.tween(self, 'pos', [6, 0, 0], 0.5, 'linear', 'done'); }
    export function update(self) { self.state.n += self.props.by; }
    export const on = { ping(self, w, x) { self.state.got = x; w.emit('all', 1); }, all(self) { self.state.all = true; }, done(self) { self.state.done = true; } };`);
  run(s, 15);
  assert.ok(near(s.world.get('a').pos[0], 3, 0.25), `half way, at ${s.world.get('a').pos[0]}`);
  const log = run(s, 25), a = s.world.get('a');
  assert.deepEqual([a.state.n, a.state.got, a.state.all, a.state.done, a.pos], [80, 5, true, true, [6, 0, 0]]);
  assert.deepEqual(errorsIn(log), []);
});
test('scripts import each other and share helpers', () => {
  const s = sim({ a: { script: 'a' } }, { scripts: { util: 'export const twice = (x) => x * 2;\nexport default 7;', a: "import seven from './util.js';\nimport { twice as dbl } from './util.js';\nexport function start(self) { self.state.x = dbl(seven); }" } });
  run(s, 1);
  assert.equal(s.world.get('a').state.x, 14);
});
test('spawned prefabs get overrides, children and unique names', () => {
  const s = sim({ a: { script: 'a' } }, { scripts: { gem: 'export const props = { worth: 1 };', a: `export function start(self, w) { w.spawn('gem', { pos: [1, 2, 3] }); w.spawn('gem', { pos: [4, 5, 6], script: { use: 'gem', worth: 9 } }); }` }, prefabs: { gem: { tags: ['gem'], mesh: 'box', children: { glow: { light: { kind: 'point' } } } } } });
  run(s, 2);
  const gems = s.api.all('gem').filter((e) => !e.parent);
  assert.equal(new Set(gems.map((g) => g.name)).size, 2);
  assert.deepEqual([gems[1].pos, gems[1].props.worth, gems[0].child('glow').parent.name], [[4, 5, 6], 9, gems[0].name]);
});
test('starting state in a definition is redirected to props', () => {
  assert.match(errorsIn(run(one("export function start(self, w) { w.spawn({ state: { a: 1 } }); }"), 1))[0], /as props/);
});
test('Math.random and Date follow the seed and the clock, not the computer', () => {
  const code = 'export function update(self) { self.state.r = Math.random(); self.state.t = Date.now(); }', a = one(code), b = one(code);
  run(a, 30); run(b, 30);
  assert.deepEqual({ ...a.world.get('a').state }, { ...b.world.get('a').state });
  assert.ok(near(a.world.get('a').state.t, 29 / 60 * 1000, 1));
});
test('a script error names the file, line and hook, and the game goes on', () => {
  const s = one("export function update(self, w) {\n  const x = 1;\n  w.get('nobody').pos[0] = x;\n}"), log = run(s, 3);
  assert.match(errorsIn(log)[0], /scripts\/a\.js:3 update\(a\): .*did w\.get\(\) find nothing/);
  assert.equal(s.tick, 3);
});
test('writing an unknown property suggests the right one', () => {
  assert.match(errorsIn(run(one('export function update(self) { self.position = 1; }'), 1))[0], /did you mean "pos"/);
});
test('host facilities are refused with an alternative', () => {
  assert.match(errorsIn(run(one("export function start() { setTimeout(() => {}, 5); }"), 1))[0], /w\.after/);
  assert.match(errorsIn(run(one("export function start() { fetch('x'); }"), 1))[0], /offline/);
});
test('an event that emits itself forever is stopped', () => {
  assert.match(errorsIn(run(one("export function start(self, w) { w.emit('x'); }\nexport const on = { x(self, w) { w.emit('x'); } };"), 1))[0], /emitting itself/);
});
test('press clicks buttons and reports a wrong name', () => {
  const s = sim({ go: { ui: { kind: 'button', text: 'Go' }, script: 'b' } }, { scripts: { b: 'export const on = { go(self, w) { w.vars.went = true; } };' } });
  assert.match(errorsIn(run(s, 'press(gp)'))[0], /no such button.*"go"/);
  run(s, 'wait press(go)');
  assert.equal(s.world.vars.went, true);
});
test('changing scene keeps the clock and the vars the new scene does not set', () => {
  const b = bundle({ a: { script: 'a' } }, { scripts: { a: "export function update(self, w) { if (w.tick === 5) { w.vars.gold = 3; w.load('two'); } }" } });
  b.scenes.two = { entities: { b: { pos: [1, 1, 1] } }, vars: { keys: 1 } };
  const s = new Sim({ bundle: b });
  run(s, 10);
  assert.deepEqual([s.world.scene, s.world.vars.gold, s.world.vars.keys, s.tick, s.world.get('a')], ['two', 3, 1, 10, null]);
});
test('ray casts and overlaps find what is there', () => {
  const s = sim({ ground: GROUND, box: { mesh: 'box', body: 'static', pos: [5, 0.5, 0], tags: ['wall'] } });
  run(s, 1);
  const hit = s.api.raycast([0, 0.5, 0], [1, 0, 0]);
  assert.deepEqual([hit.entity.name, Math.round(hit.dist * 100) / 100, hit.normal], ['box', 4.5, [-1, 0, 0]]);
  assert.equal(s.api.raycast([0, 0.5, 0], [1, 0, 0], 50, { ignore: ['wall'] }), null);
  assert.deepEqual(s.api.overlap([5, 0.5, 0], 0.4).map((e) => e.name), ['box']);
});
test('following cameras are in place before the first tick', () => {
  const s = sim({ hero: { pos: [50, 0, 0], character: {} }, cam: { camera: { follow: 'hero', offset: [0, 5, 9] } } });
  assert.deepEqual(s.world.get('cam').pos, [50, 5, 9]);
});

test('module syntax keeps line numbers', () => {
  const { code, names, imports } = transformModule("import {\n a,\n b as c\n} from './x.js';\nexport const y = 1;\nexport { y as z };");
  assert.equal(code.split('\n').findIndex((l) => l.startsWith('const y')), 4);
  assert.deepEqual([names, imports], [['z', 'y'], ['./x.js']]);
});
test('lint catches habits from other engines', () => {
  const found = lintScript('a', 'let score = 0;\nexport function onCollisionEnter() {}\nexport function update(self) {\n  self.pos.x += 1;\n  self.rot[1] = 3;\n}').map((l) => l.msg).join('\n');
  for (const x of [/module-level/, /did you mean "onHit"/, /pos\[0\]/, /returns a copy/]) assert.match(found, x);
});

test('project checks explain mistakes in their own terms', () => {
  const b = bundle({ a: { meshh: 'box' }, b: { mesh: { colour: 'red' } }, c: { body: { mass: 'heavy' } }, d: { prefab: 'nope' }, e: { parent: 'zz' } }, { settings: { gravty: 1 } });
  b.config.main = 'mian';
  b.clips.x = { tracks: { rot: [] } };
  b.meshes.box = { parts: [] };
  b.tests.t = { play: 'rihgt:5' };
  b.sounds.s = { wave: 'sqare' };
  const text = checkProject(b).errors.map((e) => `${e.path}: ${e.msg}`).join('\n');
  for (const x of [/meshh.*"mesh"/, /colour.*"color"/, /mass/, /prefab.*nope/, /no entity called "zz"/, /gravty.*"gravity"/, /no scene called "mian".*"main"/, /tracks/, /built-in primitive/, /"rihgt" isn't an input.*"right"/, /sqare|square/]) assert.match(text, x);
});
test('a clean project has nothing to report', () => {
  assert.deepEqual(checkProject(bundle({ ground: GROUND, hero: { character: {}, mesh: 'capsule', pos: [0, 1, 0] } })), { errors: [], warnings: [] });
});
test('pretty JSON parses back to the same value', () => {
  const x = { a: [1, 2, 3], b: { c: 'x'.repeat(130), d: [{ e: 1 }, { f: null }] }, g: {}, h: [] };
  assert.deepEqual(JSON.parse(pretty(x)), x);
});
test('names are matched despite typos, and colours in every notation', () => {
  assert.equal(suggest('characer', ['camera', 'character', 'clip']), 'character');
  assert.deepEqual([parseColor('#f00'), parseColor('#ff0000'), parseColor([1, 0, 0]), parseColor('nocolour')], [[1, 0, 0], [1, 0, 0], [1, 0, 0], null]);
});

test('input plans survive a round trip', () => {
  const plan = 'right:60 right+jump:10 wait:30 left+up fire move(0.5,1):4 pointer(0.25,-0.5)+fire:2 press(go)';
  assert.equal(formatPlan(parsePlan(plan)), plan);
  assert.deepEqual(parsePlan('2*(jump:2 wait:0.5s)'), [[{ jump: true }, 2], [{}, 30], [{ jump: true }, 2], [{}, 30]]);
});
test('bad plans say what was wrong', () => {
  for (const [plan, why] of [['rihgt:5', /"right"/], ['jump:1.5', /whole ticks/], ['move(1)', /two numbers/], ['jump(1,2)', /can't take/], ['wait:999999', /100000/]]) assert.throws(() => parsePlan(plan), why);
});
test('input from outside is reduced to known, finite values', () => {
  assert.deepEqual(cleanFrame({ move: [9, NaN], jump: 1, evil: 'x', pointer: [0.5, 0.5], ui: {} }), { jump: true, pointer: [0.5, 0.5] });
  assert.deepEqual(cleanFrame({ move: [9, -0.5] }), { move: [1, -0.5] });
});
test('the engine math agrees with the standard library', () => {
  for (let i = -200; i <= 200; i++) {
    const x = i / 13;
    assert.ok(near(math.sin(x), Math.sin(x), 1e-12) && near(math.cos(x), Math.cos(x), 1e-12) && near(math.atan(x), Math.atan(x), 1e-12), `at ${x}`);
    assert.ok(Math.abs(math.exp(x) / Math.exp(x) - 1) < 1e-12 && (x <= 0 || near(math.log(x), Math.log(x), 1e-12)), `at ${x}`);
  }
  assert.ok(near(math.pow(2.5, 3.2), 2.5 ** 3.2, 1e-10));
});
