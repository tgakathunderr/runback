import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, FLAT, near } from './helpers.js';
import { buildFrame } from '../src/render/frame.js';
import { entityBounds, sceneBounds } from '../src/render/camera.js';
import { controlAt } from '../src/render/menu.js';
import { renderSoft } from '../src/render/soft.js';
import { visible } from '../src/agent/observe.js';

const CAM = { camera: { look: [0, 0, 0] }, pos: [0, 0, 10] };
const shoot = (s, opts = {}) => {
  const size = opts.size || [160, 90];
  return renderSoft(s.bundle, buildFrame(s.world, { size, ...opts }), { width: size[0], height: size[1] });
};
const pixel = (img, x, y) => [...img.data.slice((y * img.w + x) * 4, (y * img.w + x) * 4 + 3)];
const count = (img, id) => img.ids.reduce((n, x) => n + (x === id ? 1 : 0), 0);

test('a box in front of the camera covers the pixels it should', () => {
  const s = sim({ box: { mesh: { shape: 'box', size: 2, color: 'red' } }, cam: CAM }), img = shoot(s), id = s.world.get('box').id;
  assert.equal(img.ids[45 * 160 + 80], id); assert.equal(img.ids[0], 0);
  const [r, g] = pixel(img, 80, 45); assert.ok(r > 90 && r > g * 2, `red was ${r},${g}`);
  assert.deepEqual(visible(s, img).names, ['box']);
});
test('nearer things hide farther ones, whatever the order in the file', () => {
  for (const names of [['a', 'b'], ['b', 'a']]) {
    const parts = { a: { mesh: { size: 2 }, pos: [0, 0, 0] }, b: { mesh: { size: 2 }, pos: [0, 0, 4] } }, s = sim({ ...Object.fromEntries(names.map((n) => [n, parts[n]])), cam: CAM });
    assert.equal(shoot(s).ids[45 * 160 + 80], s.world.get('b').id);
  }
});
test('see-through things show what is behind them', () => {
  const back = { mesh: { size: 4, color: 'red', glow: 1 }, pos: [0, 0, -4] }, clear = sim({ back, glass: { mesh: { size: 2, color: 'blue', opacity: 0.3 } }, cam: CAM }), solid = sim({ back, glass: { mesh: { size: 2, color: 'blue' } }, cam: CAM });
  assert.ok(pixel(shoot(clear), 80, 45)[0] > pixel(shoot(solid), 80, 45)[0] + 60);
});
test('the sun casts shadows on the floor', () => {
  const at = (blocker) => {
    const s = sim({ ground: { mesh: { shape: 'box', size: [30, 1, 30], color: 'white' }, pos: [0, -0.5, 0] }, sun: { light: { kind: 'sun', dir: [0, -1, 0] } }, ...blocker, cam: { camera: { look: [0, 0, 0] }, pos: [0, 6, 12] } }), img = shoot(s);
    return pixel(img, 80, 45)[0];
  };
  const lit = at({}), shaded = at({ roof: { mesh: { size: [6, 0.2, 6] }, pos: [0, 9, 0] } });
  assert.ok(lit > shaded + 25, `lit ${lit}, shaded ${shaded}`);
});
test('point lights brighten what is close to them', () => {
  const at = (x) => {
    const s = sim({ wall: { mesh: { size: [20, 20, 1], color: 'white' } }, lamp: { light: { kind: 'point', power: 3, range: 6 }, pos: [x, 0, 2] }, cam: CAM }, { settings: { ambient: 0.1 } });
    return pixel(shoot(s), 80, 45)[1];
  };
  assert.ok(at(0) > at(9) + 20);
});
test('sprites draw their picture, flip, and respect layers', () => {
  const sprites = { two: { rows: ['rb'], palette: { r: '#ff0000', b: '#0000ff' } } }, make = (flip) => sim({ s: { sprite: { image: 'two', size: [4, 2], flip } }, cam: { camera: { ortho: 3 } } }, { sprites, settings: FLAT });
  const plain = shoot(make(false)), flipped = shoot(make(true));
  assert.ok(pixel(plain, 60, 45)[0] > 150 && pixel(plain, 100, 45)[2] > 150); assert.ok(pixel(flipped, 60, 45)[2] > 150);
  const layers = sim({ top: { sprite: { color: 'red', layer: 5 } }, under: { sprite: { color: 'blue', size: [3, 3] } }, cam: { camera: { ortho: 3 } } }, { settings: FLAT });
  assert.equal(shoot(layers).ids[45 * 160 + 80], layers.world.get('top').id);
});
test('interface text, bars and buttons are laid out where they say', () => {
  const s = sim({ score: { ui: { text: 'Coins {coins}', anchor: 'top-left' } }, hp: { ui: { kind: 'bar', value: 'hp', max: 10, anchor: 'top-right' } }, go: { ui: { kind: 'button', text: 'Go', anchor: 'center' } }, cam: CAM }, { vars: { coins: 7, hp: 5 } });
  const f = buildFrame(s.world, { size: [960, 540] }), by = Object.fromEntries(f.ui.map((u) => [u.name, u]));
  assert.equal(by.score.text[0].s, 'Coins 7'); assert.equal(by.hp.fill, 0.5); assert.ok(by.score.x < 100 && by.hp.x > 600);
  assert.equal(controlAt(f, 0, 0, [960, 540]).name, 'go'); assert.equal(controlAt(f, 0.9, -0.9, [960, 540]), null);
  const img = shoot(s, { size: [320, 180] }); let ink = 0;
  for (let y = 0; y < 20; y++) for (let x = 0; x < 90; x++) if (pixel(img, x, y).every((c) => c > 230)) ink++;
  assert.ok(ink > 20, `only ${ink} bright pixels where the score should be`);
});
test('labels follow their entity on screen', () => {
  const place = (x) => {
    const s = sim({ hero: { mesh: 'box', pos: [x, 0, 0] }, tag: { ui: { text: 'me', follow: 'hero' } }, cam: CAM });
    return buildFrame(s.world).ui[0].x;
  };
  assert.ok(place(2) > place(-2) + 100);
});
test('views frame the whole scene from their side', () => {
  const s = sim({ a: { mesh: 'box', pos: [-20, 0, 0] }, b: { mesh: 'box', pos: [20, 5, 3] } });
  for (const view of ['auto', 'top', 'front']) {
    const img = shoot(s, { view });
    for (const n of ['a', 'b']) assert.ok(count(img, s.world.get(n).id) > 0, `${n} missing from ${view}`);
  }
});
test('smooth drawing lands between two ticks', () => {
  const s = sim({ a: { mesh: 'box' } }), e = s.world.get('a'), prev = new Map([[e.id, { p: [0, 0, 0], q: [0, 0, 0, 1] }]]);
  e.pos = [1, 0, 0];
  assert.ok(near(buildFrame(s.world, { prev, alpha: 0.25 }).draws[0].m[12], 0.25));
});
test('tilemaps are drawn and bounded tile by tile', () => {
  const s = sim({ map: { tilemap: { rows: ['##', '#.'], legend: { '#': { color: 'gray' } } } }, cam: { camera: { ortho: 3 }, pos: [1, 1, 5] } }, { settings: FLAT }), map = s.world.get('map');
  const b = entityBounds(s.world, map); assert.deepEqual([b.lo.slice(0, 2), b.hi.slice(0, 2)], [[0, 0], [2, 2]]);
  assert.ok(count(shoot(s), map.id) > 100); assert.equal(sceneBounds(sim({}).world).empty, true);
});
test('particles are born, drawn and die with their emitter', () => {
  const s = sim({ fire: { particles: { rate: 60, life: 0.4 } }, cam: CAM }), id = () => s.world.get('fire').id;
  run(s, 30);
  assert.ok(buildFrame(s.world).draws.filter((d) => d.id === -id()).length > 5);
  s.world.get('fire').destroy(); run(s, 1);
  assert.equal(buildFrame(s.world).draws.length, 0);
});
test('prefabs in a tilemap can stand off the tile centre', () => {
  const s = sim({ map: { tilemap: { rows: ['c'], plane: 'xz', legend: { c: { prefab: 'coin' } } } } }, { prefabs: { coin: { mesh: 'box', pos: [0, 0.75, 0] } } }), c = s.world.list.find((e) => e.from === 'coin'), flat = sim({ map: { tilemap: { rows: ['c'], plane: 'xz', legend: { c: { prefab: 'coin' } } } } }, { prefabs: { coin: { mesh: 'box' } } }).world.list.find((e) => e.from === 'coin');
  assert.ok(near(c.worldPos[1] - flat.worldPos[1], 0.75) && near(c.worldPos[0], flat.worldPos[0]));
});
test('a texture that slides moves on by itself and repeats', () => {
  const at = (ticks) => { const s = sim({ cam: { camera: {} }, sea: { mesh: { size: [4, 1, 4], color: 'white', scroll: [0.5, -0.25] } } }); run(s, ticks); return buildFrame(s.world, { size: [64, 36] }).draws.find((d) => d.slide).slide; };
  assert.deepEqual(at(0).map(Math.abs), [0, 0]);
  const [x, y] = at(60);
  assert.ok(near(x, 0.5, 0.01) && near(y, 0.25, 0.01), `${x}, ${y}`); // the picture is read from the other side, so that it seems to move along
  assert.ok(near(((at(120)[0] % 1) + 1) % 1, 0, 0.02) || near(((at(120)[0] % 1) + 1) % 1, 1, 0.02));
  assert.equal(buildFrame(sim({ cam: { camera: {} }, box: { mesh: 'box' } }).world, { size: [64, 36] }).draws.some((d) => d.slide), false);
});
