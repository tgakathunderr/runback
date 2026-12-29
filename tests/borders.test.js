import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/index.js';
import { checkProject } from '../src/core/project.js';
import { bundle, run, errorsIn, GROUND } from './helpers.js';

/** What happens at the borders of areas: things on ground that isn't there, things that leave their area, names that meet. */
const ground = { mesh: { size: [40, 1, 40] }, body: 'static', pos: [0, -0.5, 0] }, box = { mesh: 'box', body: {}, pos: [0, 0.5, 0] };
const hero = { character: { speed: 20, accel: 400 }, pos: [0, 1, 0] };
const world = (main, scenes, extra = {}) => ({ ...bundle({}, extra), scenes: { main, ...scenes } });
const play = (b) => new Sim({ bundle: b }), errors = (b) => checkProject(b).errors.map((e) => `${e.path}: ${e.msg}`);
const walk = (s, x, n = 200) => { s.world.get('hero').pos = [x, 1, 0]; return run(s, n); };
const yard = { entities: { hero, home: ground }, areas: { far: { scene: 'far', pos: [500, 0, 0], reach: 40 } } };

test('things over an area that is away wait instead of falling out of the world', () => {
  const s = play(world({ ...yard, entities: { ...yard.entities, chest: { ...box, pos: [500, 0.5, 0] }, ball: { mesh: 'sphere', body: { vel: [1, 3, 0] }, pos: [505, 5, 0] }, guard: { character: { control: 'script', move: [1, 0, 0] }, pos: [495, 1, 3] }, stone: { ...box, pos: [100, 3, 0] } } }, { far: { entities: { ground } } }));
  run(s, 600);
  assert.deepEqual([s.world.get('chest').pos, s.world.get('ball').pos, s.world.get('guard').pos], [[500, 0.5, 0], [505, 5, 0], [495, 1, 3]]);
  assert.equal(s.world.get('stone'), null, 'where no area lies either, things fall as ever');
  walk(s, 480, 30); assert.ok(s.world.get('ball').pos[1] !== 5 && s.world.get('guard').pos[0] > 495.2, 'they go on when the area is here'); walk(s, 480, 300);
  assert.ok(Math.abs(s.world.get('chest').pos[1] - 0.5) < 0.05 && Math.abs(s.world.get('ball').pos[1] - 0.5) < 0.05);
});
test('in 2D, too, and things under the lowest point of an area still fall', () => {
  const settings = { mode: '2d', killY: -30 }, slab = { sprite: { size: [40, 1] }, body: 'static', pos: [0, -0.5, 0] }, crate = { sprite: {}, body: {} };
  const s = play(world({ settings, entities: { hero: { ...hero, character: {} }, home: slab, up: { ...crate, pos: [500, 9, 0] }, low: { ...crate, pos: [500, -5, 0] } }, areas: { far: { scene: 'far', pos: [500, 0, 0], reach: 40 } } }, { far: { settings: { mode: '2d' }, entities: { slab } } }));
  run(s, 300); assert.deepEqual([s.world.get('up').pos, s.world.get('low')], [[500, 9, 0], null]);
});
test('something carried out of its area waits when the ground under it goes away', () => {
  const s = play(world({ entities: { hero: { ...hero, character: { gravity: 0 } } }, areas: { a: { scene: 'far', pos: [100, 0, 0], reach: 40 }, b: { scene: 'plain', pos: [140, 0, 0], reach: 40 } } }, { far: { entities: { ground, crate: box } }, plain: { entities: { ground } } }));
  walk(s, 118, 30); s.world.get('a/crate').pos = [150, 0.5, 0]; walk(s, 185);
  const crate = s.world.get('a/crate'); assert.deepEqual([crate.area, s.areas.here], ['', ['b']]);
  walk(s, 0, 900); assert.deepEqual(s.areas.here, []); assert.ok(Math.abs(crate.pos[0] - 150) < 0.1 && Math.abs(crate.pos[1] - 0.5) < 0.1, crate.pos.join());
});
test('what comes along out of an area still finds its old neighbours, and jointed things stay together', () => {
  const far = { entities: { ground, cart: { ...box, pos: [0, 0.5, 0], script: 'caller' }, flag: { ...box, pos: [0, 1.6, 0], joint: { to: 'cart', kind: 'fixed' } }, tail: { ...box, pos: [-30, 0.5, 0], joint: { to: 'cart', kind: 'rope', length: 60 } } } };
  const s = play(world({ ...yard, entities: { hero, home: { ...GROUND, mesh: { size: [2000, 1, 40] } } } }, { far }, { scripts: { caller: 'export function update(self, w) { self.state.flag = w.get("flag")?.name; }' } }));
  walk(s, 480, 30); for (const [n, x] of [['cart', 420], ['flag', 420], ['tail', 375]]) s.world.get(`far/${n}`).pos[0] = x; const log = walk(s, 418, 300);
  const [cart, flag, tail] = ['cart', 'flag', 'tail'].map((n) => s.world.get(`far/${n}`)); assert.deepEqual([s.areas.here, cart?.area, tail?.area, errorsIn(log)], [[], '', '', []]);
  assert.equal(s.world.get('cart', flag), cart); assert.equal(cart.state.flag, 'far/flag'); assert.ok(Math.abs(flag.pos[1] - cart.pos[1] - 1.1) < 0.1, 'the joint holds');
  const at = s.snapshot(), h = s.world.hash(); run(s, 20); s.restore(at); assert.deepEqual([s.world.hash(), s.world.get('cart', s.world.get('far/flag'))?.name], [h, 'far/cart']);
});
test('names of squares and other areas or entities must not meet', () => {
  const scenes = { one: { entities: { ground } }, two: { entities: { ground } } }, map = { map: ['xx'], legend: { x: 'one' } };
  assert.match(errors(world({ entities: { hero }, areas: { a: map, a_0_0: { scene: 'two', pos: [10, 0, 0] } } }, scenes)).join('\n'), /areas\.a_0_0.*"a_0_0".*square/);
  assert.match(errors(world({ entities: { hero, a_1_0: {} }, areas: { a: map } }, scenes)).join('\n'), /areas\.a.*entity.*"a_1_0"/);
  assert.deepEqual(errors(world({ entities: { hero }, areas: { a: map, b_0_0: { scene: 'two' } } }, scenes)), []);
});
test('the place of an area can be written like any other place', () => {
  const at = (pos) => play(world({ ...yard, areas: { far: { scene: 'far', pos, reach: 1000 } } }, { far: { entities: { ground } } })).world.get('far/ground').pos;
  assert.deepEqual(at({ x: 200, y: 0, z: 5 }), [200, -0.5, 5]); assert.deepEqual(at([200, 3]), [200, 2.5, 0]);
});
test('cameras, suns and screens that hang on other things stay out of the big world as well', () => {
  const post = { mesh: 'box', children: { eye: { camera: {} }, sun: { light: {} }, bulb: { light: { kind: 'point' }, children: { note: { ui: 'x' } } } } }, far = { entities: { ground, post, post2: { prefab: 'post' }, onEye: { parent: 'post/eye', mesh: 'box' }, tiles: { tilemap: { rows: ['p'], legend: { p: { prefab: 'post' } } } } } };
  const s = play(world({ ...yard, areas: { far: { scene: 'far', reach: 100 } } }, { far }, { prefabs: { post } }));
  const names = s.world.list.map((e) => e.name).filter((n) => n.startsWith('far/')); assert.ok(names.includes('far/post/bulb') && names.includes('far/post2/bulb'), names.join()); assert.deepEqual(names.filter((n) => /eye|sun|note/i.test(n)), []);
});
test('a statue with the tag hero does not bring the land around it', () => {
  const s = play(world({ entities: { hero }, areas: { land: { map: Array(12).fill('ssssssssssss'), legend: { s: 'square' }, tile: 40, reach: 30 } } }, { square: { entities: { ground, statue: { mesh: 'box', tags: ['hero'], pos: [3, 1, 3] } } } }));
  run(s, 30); assert.ok(s.areas.here.length <= 4, `${s.areas.here.length} areas`);
});
test('a thousand areas open quickly, and a reach that would bring more is explained', () => {
  const rows = (n) => Array(n).fill('s'.repeat(n)), big = (n, reach) => world({ entities: { hero: { ...hero, pos: [600, 1, 600] } }, areas: { land: { map: rows(n), legend: { s: 'square' }, reach } } }, { square: { entities: { ground } } });
  const t = performance.now(), s = play(big(30, 2000)); assert.equal(s.areas.here.length, 900); assert.ok(performance.now() - t < 2500, `${(performance.now() - t).toFixed(0)} ms`); assert.deepEqual(s.world.list.map((e) => e.id), s.world.list.map((e) => e.id).sort((a, b) => a - b));
  assert.match(errors(big(60, 1e9)).join('\n'), /areas\.land\.reach.*3600.*at once/); assert.deepEqual(errors(big(60, 100)), []);
});
