import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, bundle, run, FLAT, GROUND } from './helpers.js';
import { checkProject } from '../src/core/project.js';
import { buildMesh } from '../src/assets/mesh.js';
import { getSprite } from '../src/assets/sprite.js';
import { buildFrame } from '../src/render/frame.js';
import { renderSoft } from '../src/render/soft.js';
import { spread, remembered } from '../src/render/scatter.js';
import { observe } from '../src/agent/observe.js';

const TUFT = { mesh: { shape: 'cone', size: [0.1, 0.4, 0.1] } }, CAM = { cam: { camera: {}, pos: [0, 4, 12], rot: [-15, 0, 0] } };
const grass = (scatter = {}, more = {}) => ({ ...TUFT, scatter: { count: 100, area: [20, 10, 20], ...scatter }, ...more });
const field = (scatter, world = {}, more) => sim({ ...CAM, ground: { ...GROUND, tags: 'earth' }, grass: grass(scatter, more), ...world }, { meshes: { man: { figure: { height: 1.7 } } } });
const places = (s) => { const e = s.world.get('grass'); return spread(s.world, e, s.world.xform(e)); };
const copies = (s) => buildFrame(s.world, { ui: false }).draws.filter((d) => d.strewn);

test('copies stand on the ground below, inside their area, each a little different', () => {
  const all = places(field());
  assert.equal(all.length, 100);
  for (const { p, s } of all) { assert.ok(Math.abs(p[0]) <= 10 && Math.abs(p[2]) <= 10); assert.ok(Math.abs(p[1] - 0.2 * s[1]) < 1e-6, `its foot is on the ground: ${p}`); assert.ok(s[0] >= 0.8 && s[0] <= 1.25); }
  assert.ok(new Set(all.map((x) => x.s[0])).size > 90); assert.ok(new Set(all.map((x) => x.q[1])).size > 90);
});
test('the same scene always has the same copies, and another seed gives others', () => {
  assert.deepEqual(places(field()), places(field())); assert.notDeepEqual(places(field()), places(field({ seed: 2 })));
});
test('they keep off what has another tag, is too steep, or is not there', () => {
  const roof = { roof: { mesh: { size: [10, 0.2, 20] }, body: 'static', pos: [-5, 3, 0] } }, high = (s) => places(s).filter((x) => x.p[1] > 2).length;
  assert.ok(high(field({}, roof)) > 20); assert.equal(high(field({ on: 'earth' }, roof)), 0);
  assert.equal(places(field({ steep: 20 }, { ground: { ...GROUND, rot: [30, 0, 0] } })).length, 0); assert.ok(places(field({ steep: 40 }, { ground: { ...GROUND, rot: [30, 0, 0] } })).length > 40);
  assert.equal(places(field({}, { ground: { mesh: { size: [60, 1, 60] }, pos: [0, -0.5, 0] } })).length, 0, 'something without a body is no ground');
});
test('gap keeps them apart, patches leaves bare ground, sink and lean set how they stand', () => {
  const apart = places(field({ gap: 1.5 })); let least = Infinity;
  apart.forEach((a, i) => apart.slice(i + 1).forEach((b) => { least = Math.min(least, Math.hypot(a.p[0] - b.p[0], a.p[2] - b.p[2])); }));
  assert.ok(least >= 1.5 && apart.length > 30, `${least}, ${apart.length}`);
  const cells = (s) => new Set(places(s).map(({ p }) => `${Math.floor(p[0] / 4)},${Math.floor(p[2] / 4)}`)).size;
  assert.ok(cells(field({ patches: 0.9, count: 300 })) < cells(field({ count: 300 }))); assert.ok(places(field({ sink: 0.1 })).every((x) => x.p[1] < 0.2 * x.s[1]));
  const slope = { ground: { ...GROUND, rot: [30, 0, 0] } }, up = ({ q: [x, y, z] }) => 1 - 2 * (x * x + z * z) + 0 * y;
  assert.ok(places(field({ turn: false }, slope)).every((x) => up(x) > 0.999)); assert.ok(places(field({ turn: false, lean: 1 }, slope)).every((x) => Math.abs(up(x) - Math.cos(Math.PI / 6)) < 0.01));
});
test('far ones are not drawn, and thin out before', () => {
  const s = field({ area: [4, 10, 60], count: 400, far: 30 }), at = copies(s).map((d) => 12 - d.m[14]);
  assert.ok(Math.max(...at) < 30 && at.length < 400); assert.ok(at.filter((x) => x < 15).length > at.filter((x) => x > 20).length); assert.equal(copies(field({ area: [4, 10, 60], count: 400, far: 0 })).length, 400);
});
test('they are laid out once, and again when the ground or the entity changes', () => {
  const s = field({ far: 0 }), one = copies(s);
  run(s, 5); assert.ok(copies(s).every((d, i) => d.m === one[i].m), 'kept from frame to frame');
  s.world.get('grass').pos = [3, 0, 0]; assert.notDeepEqual(copies(s)[0].m, one[0].m);
  s.world.get('grass').pos = [0, 0, 0]; s.world.get('grass').scatter.count = 10; assert.equal(copies(s).length, 10);
  s.world.get('grass').mesh.color = 'red'; assert.equal(copies(s).length, 10); s.world.get('ground').destroy(); run(s, 1); assert.equal(copies(s).length, 0);
});
test('they follow the ground when it moves, changes its shape or tag, or comes back in a rewind', () => {
  const s = field({ on: 'earth', far: 0 }), ground = s.world.get('ground'), high = () => copies(s).map((d) => d.m[13])[0], first = high(), before = s.snapshot();
  ground.pos = [0, 2.5, 0]; run(s, 1); assert.ok(Math.abs(high() - first - 3) < 1e-6, `${high()}`);
  s.restore(before); assert.equal(high(), first); s.world.get('ground').mesh.size = [60, 3, 60]; run(s, 1); assert.ok(Math.abs(high() - first - 1) < 1e-6);
  s.world.get('ground').tags = []; run(s, 1); assert.equal(copies(s).length, 0);
  const tiles = sim({ cam: { camera: {} }, map: { tilemap: { rows: ['....', '####'], legend: { '#': { color: 'green' } } } }, grass: { sprite: { size: 0.2, color: 'green' }, scatter: { count: 20, area: [4, 10, 0] }, pos: [2, 2, 0] } }, { settings: { ...FLAT, mode: '2d' } });
  const low = copies(tiles)[0].m[13]; tiles.world.get('map').tilemap.rows = ['####', '####']; run(tiles, 1); assert.ok(Math.abs(copies(tiles)[0].m[13] - low - 1) < 1e-6);
});
test('copies of things that are gone are forgotten, and copies with a skeleton keep moving', () => {
  const s = sim({ ...CAM, ground: GROUND, maker: { script: 'maker' } }, { prefabs: { tuft: grass({ count: 5 }) }, scripts: { maker: "export function update(self, w) { w.get('t')?.destroy(); w.spawn('tuft', { name: 't' }); }" } });
  for (let i = 0; i < 20; i++) { s.step({}); assert.ok(copies(s).length <= 10); } assert.ok(remembered(s.world) <= 2, `${remembered(s.world)}`);
  const man = field({ count: 3, far: 0 }, {}, { mesh: 'man', animator: { play: 'run' } }), one = [...copies(man)[0].skin]; run(man, 10); assert.notDeepEqual([...copies(man)[0].skin], one);
});
test('drawing them changes nothing in the world, even the first time in the middle of a game', () => {
  const play = (draw) => { const s = field({}, { ball: { mesh: 'sphere', body: {}, pos: [0, 3, 0] } }); for (let i = 0; i < 80; i++) { s.step({}); if (draw(i)) buildFrame(s.world); } return s.world.hash(); };
  const never = play(() => false); assert.equal(play(() => true), never); assert.equal(play((i) => i > 40 && i % 3), never);
});
test('they show in the software picture and count as their entity', () => {
  const s = field({ count: 400 }, {}, { mesh: { shape: 'cone', size: [0.3, 1, 0.3], color: '#ff0000' } }), r = renderSoft(s.bundle, buildFrame(s.world, { size: [160, 90], ui: false }), {});
  let red = 0; for (let i = 0; i < r.data.length; i += 4) if (r.data[i] > r.data[i + 1] * 2) red++;
  assert.ok(red > 200, `${red}`);
});
test('in 2D sprites stand on the tiles', () => {
  const s = sim({ cam: { camera: { ortho: 6 } }, map: { tilemap: { rows: ['#..#', '####'], legend: { '#': { color: 'green' } } } }, grass: { sprite: { size: [0.2, 0.4], color: 'green' }, scatter: { count: 60, area: [8, 10, 0] }, pos: [2, 2, 0] } }, { settings: { ...FLAT, mode: '2d' } }), all = places(s);
  assert.ok(all.length > 20); assert.deepEqual([...new Set(all.map(({ p, s: k }) => Math.round((p[1] - 0.2 * k[1]) * 100) / 100))].sort(), [1, 2]); assert.ok(all.every((x) => x.p[2] === 0));
});
test('scatter without something to draw, or with a body, is refused with advice', () => {
  const why = (e) => checkProject(bundle({ grass: e })).errors.map((x) => `${x.path} ${x.msg}`).join();
  assert.match(why({ scatter: {} }), /grass\.scatter scatter draws copies of a mesh or sprite/); assert.match(why({ mesh: 'cone', body: 'static', scatter: {} }), /copies have no body.*w\.spawn/); assert.match(why({ mesh: 'cone', scatter: { count: 9000 } }), /count/);
});
test('round parts take a number of sides, others say that they have none', () => {
  const corners = (part) => buildMesh({ parts: [part] }).indices.length / 3;
  assert.ok(corners({ shape: 'cone', sides: 3 }) < 12); for (const shape of ['cylinder', 'cone', 'sphere', 'torus']) assert.ok(corners({ shape, sides: 5 }) < corners({ shape, sides: 30 }), shape);
  assert.throws(() => corners({ shape: 'box', sides: 3 }), /a box has none/); assert.throws(() => corners({ sides: 3 }), /a box has none/);
});
test('files that would draw nothing are explained instead of accepted', () => {
  const sprite = (x) => () => getSprite({ sprites: { a: x } }, 'a');
  assert.throws(sprite({ dots: ['red', 'blue'] }), /unknown "dots"/); assert.throws(sprite({}), /nothing to draw.*rows/); assert.throws(sprite({ rows: [] }), /nothing to draw/); assert.throws(sprite({ frames: [] }), /nothing to draw/);
  assert.throws(sprite({ checker: ['red'] }), /two colours/); assert.throws(sprite({ stripes: ['red', 'nocolour'] }), /two colours/); assert.ok(sprite({ rows: ['r'] })());
  for (const m of [{}, { foo: 1 }]) assert.throws(() => buildMesh(m), /a mesh needs one of parts/);
  assert.throws(() => buildMesh({ parts: [] }), /at least one part/); assert.throws(() => buildMesh({ profile: [] }), /at least two \[radius, y\]/); assert.throws(() => buildMesh({ heights: [[0, 1], [2]] }), /equally long/);
});
test('slow motion is the person\'s time: the world plays the same, rewinds, and a new scene starts at normal speed', () => {
  const play = (code) => { const s = sim({ ground: GROUND, ball: { mesh: 'sphere', body: {}, pos: [0, 3, 0], script: 'slow' } }, { scripts: { slow: `export function update(self, w) { ${code} }` } }); return [s, run(s, 60)]; };
  const [slow] = play('if (w.tick === 10) w.speed = 0.3;'), [plain] = play(''), before = slow.snapshot();
  assert.equal(slow.world.speed, 0.3); assert.equal(plain.world.speed, 1); assert.deepEqual(slow.world.get('ball').pos, plain.world.get('ball').pos); assert.notEqual(slow.world.hash(), plain.world.hash());
  slow.api.speed = 2; slow.restore(before); assert.equal(slow.api.speed, 0.3); assert.match(observe(slow), /SPEED 0\.3/);
  const { speed, ...old } = before; slow.restore(old); assert.equal(slow.world.speed, 1, `an older snapshot without it (${speed}) works`);
  for (const wrong of [0, -1, 9, 'fast', '2', NaN]) assert.match(play(`w.speed = ${JSON.stringify(wrong)};`)[1].filter((l) => l.type === 'error').map((l) => l.text).join(), /0\.05.*4/);
});
