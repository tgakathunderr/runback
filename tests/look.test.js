import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, bundle, FLAT, near } from './helpers.js';
import { checkProject } from '../src/core/project.js';
import { makeHost } from '../src/node/host.js';
import { buildFrame } from '../src/render/frame.js';
import { renderSoft } from '../src/render/soft.js';
import { buildMesh } from '../src/assets/mesh.js';
import { getSprite, isSmooth } from '../src/assets/sprite.js';
import { PATTERN_NAMES } from '../src/assets/textures.js';
import { tone, TONES, readEffects } from '../src/render/look.js';

const CAM = { camera: { look: [0, 0, 0] }, pos: [0, 0, 10] }, DARK = { ambient: 0, sky: '#000000', effects: false };
const shoot = (s, size = [160, 90]) => renderSoft(s.bundle, buildFrame(s.world, { size }), {});
const pixel = (img, x = img.w >> 1, y = img.h >> 1) => [...img.data.slice((y * img.w + x) * 4, (y * img.w + x) * 4 + 3)];
const sum = (c) => c[0] + c[1] + c[2];
const problems = (entities, opts) => checkProject(bundle(entities, opts), makeHost()).errors.map((e) => `${e.path}: ${e.msg}`).join('\n');

test('metal reflects the sky, plastic mostly shows its own colour', () => {
  const at = (metal) => pixel(shoot(sim({ wall: { mesh: { size: 6, color: '#ffffff', metal, rough: 0.1 }, rot: [-35, 0, 0] }, cam: CAM, sun: { light: { power: 0.001 } } }, { settings: { sky: { top: '#ff0000', bottom: '#ff0000' }, ambient: 0.5, effects: false } })));
  const metal = at(1), plastic = at(0);
  assert.ok(metal[0] > metal[1] * 4, `metal shows a red sky: ${metal}`); assert.ok(plastic[1] > metal[1] + 40, `plastic stays pale: ${plastic}`);
});
test('smoother surfaces have smaller, brighter highlights', () => {
  const peak = (rough) => { const img = shoot(sim({ ball: { mesh: { shape: 'sphere', size: 6, color: '#202020', rough } }, sun: { light: { dir: [0, 0, -1] } }, cam: CAM }, { settings: DARK })); return { mid: sum(pixel(img)), side: sum(pixel(img, 92, 45)) }; };
  const shiny = peak(0.15), matte = peak(0.9);
  assert.ok(shiny.mid > matte.mid + 200); assert.ok(shiny.side < matte.side + 10);
});
test('a normal map turns the light without changing the shape', () => {
  const sprites = { ridge: { rows: ['wwwwkkkk'] }, bumps: { bumps: 'ridge', strength: 2 } }, wall = (normal) => ({ wall: { mesh: { size: [8, 8, 1], color: '#808080', normal } }, sun: { light: { dir: [1, 0, -1] } }, cam: CAM });
  const flat = shoot(sim(wall(''), { sprites, settings: DARK })), rough = shoot(sim(wall('bumps'), { sprites, settings: DARK }));
  const row = (img) => Array.from({ length: 40 }, (_, i) => sum(pixel(img, 60 + i, 45))), spread = (l) => Math.max(...l) - Math.min(...l);
  assert.ok(spread(row(flat)) < 12); assert.ok(spread(row(rough)) > 60);
  assert.deepEqual([...flat.ids], [...rough.ids]);
});
test('spotlights cast shadows', () => {
  const at = (more) => pixel(shoot(sim({ wall: { mesh: { size: [20, 20, 1], color: 'white' } }, lamp: { light: { kind: 'spot', power: 4, range: 20, dir: [0, 0, -1] }, pos: [0, 3, 9] }, ...more, cam: { camera: { look: [0, 3, 0] }, pos: [6, 3, 12] } }, { settings: DARK })));
  const lit = sum(at({})), dark = sum(at({ block: { mesh: { size: [1.5, 1.5, 0.2] }, pos: [0, 3, 4] } }));
  assert.ok(lit > 150 && dark < 20, `${lit} against ${dark}`);
});
test('a large scene gets sharp shadows nearby and coarser ones further away', () => {
  const small = sim({ a: { mesh: 'box' }, cam: CAM }), big = sim({ ...Object.fromEntries([...Array(20)].map((_, i) => [`t${i}`, { mesh: 'box', pos: [0, 0, -i * 10] }])), floor: { mesh: { size: [400, 1, 400] }, pos: [0, -1, 0] }, cam: CAM });
  const maps = (s) => buildFrame(s.world, { size: [160, 90] }).sun.maps.map((m) => m.r);
  assert.equal(maps(small).length, 1);
  const [a, b, c] = maps(big); assert.ok(a < 15 && b > a * 2 && c > b * 2, `${[a, b, c]}`);
});
test('bright things shine onto what is around them, ordinary colours do not', () => {
  const near2 = (glow, effects) => sum(pixel(shoot(sim({ lamp: { mesh: { shape: 'sphere', size: 3, color: '#ffffff', glow } }, sun: { light: { power: 0.0001 } }, cam: CAM }, { settings: { ambient: 0, sky: '#000000', effects } }), [320, 180]), 160, 180 / 2 - 34));
  assert.ok(near2(8, { bloom: 1 }) > 60); assert.equal(near2(8, false), 0); assert.ok(near2(0.9, { bloom: 1 }) <= 1);
});
test('corners are darker than open ground', () => {
  const corner = (ao) => { const img = shoot(sim({ floor: { mesh: { size: [20, 1, 20], color: '#ffffff' }, pos: [0, -0.5, 0] }, wall: { mesh: { size: [20, 8, 1], color: '#ffffff' }, pos: [0, 4, -0.5] }, sun: { light: { power: 0.0001 } }, cam: { camera: { look: [0, 0, 1] }, pos: [0, 5, 6] } }, { settings: { ambient: 0.4, effects: { ao, bloom: 0 } } }), [320, 180]); let low = 999; for (let y = 60; y < 120; y++) low = Math.min(low, sum(pixel(img, 160, y))); return { low, open: sum(pixel(img, 160, 150)) }; };
  const with1 = corner(1), without = corner(0);
  assert.ok(with1.low < without.low - 25, `${with1.low} against ${without.low}`); assert.ok(Math.abs(with1.open - without.open) < 12);
});
test('tone mapping keeps ordinary colours exact and never clips bright ones flat', () => {
  const c = [0.5, 0.2, 0.7]; tone(c, 'natural'); assert.deepEqual(c, [0.5, 0.2, 0.7]);
  const a = [2, 0.1, 0.1], b = [8, 0.4, 0.4]; tone(a, 'natural'); tone(b, 'natural');
  assert.ok(a[0] < b[0] && b[0] <= 1 && b[1] > a[1], 'brighter light moves towards white');
  for (const kind of TONES) { const x = [50, 50, 50]; tone(x, kind); if (kind !== 'none') assert.ok(x[0] <= 1); }
});
test('2D pictures show colours exactly as written, unless effects are asked for', () => {
  const make = (settings) => sim({ s: { sprite: { color: '#3366cc', size: [4, 4], glow: settings.effects ? 4 : 1 } }, cam: { camera: { ortho: 3 } } }, { settings: { ...FLAT, sky: '#000', ...settings } });
  assert.deepEqual(pixel(shoot(make({}))), [0x33, 0x66, 0xcc]);
  assert.equal(readEffects({}, true).on, false);
  assert.ok(sum(pixel(shoot(make({ effects: { bloom: 1 } }), [320, 180]), 160, 180 / 2 - 64)) > 5);
});
test('the sky follows the camera, with clouds, stars and a sun', () => {
  const up = (sky, dir = [0, -1, 0]) => shoot(sim({ sun: { light: { dir } }, cam: { camera: {}, rot: [40, 0, 0] } }, { settings: { sky, effects: false } }), [240, 136]);
  const plain = up({ top: '#204080', bottom: '#a0c0e0' }), cloudy = up({ top: '#204080', bottom: '#a0c0e0', clouds: 1 }), night = up({ top: '#000000', bottom: '#000000', stars: 1, sun: false }), sunny = up({ top: '#204080', bottom: '#a0c0e0' }, [0, -Math.sin(40 * Math.PI / 180), Math.cos(40 * Math.PI / 180)]);
  assert.ok(pixel(plain, 120, 5)[0] < pixel(plain, 120, 130)[0], 'paler towards the horizon');
  const differ = (a, b) => a.data.reduce((n, x, i) => n + (Math.abs(x - b.data[i]) > 8 ? 1 : 0), 0);
  assert.ok(differ(plain, cloudy) > 2000); assert.ok(night.data.some((x, i) => i % 4 < 3 && x > 120)); assert.ok(sum(pixel(sunny)) > sum(pixel(plain)) + 150);
});
test('parts of one mesh can have materials of their own', () => {
  const m = buildMesh({ parts: [{ shape: 'box', color: '#f00' }, { shape: 'sphere', metal: 1, rough: 0.2 }, { shape: 'box', pos: [2, 0, 0] }, { shape: 'box', pos: [4, 0, 0], glow: 3 }] });
  assert.deepEqual(m.materials, [{}, { metal: 1, rough: 0.2 }, { glow: 3 }]);
  assert.equal(m.groups[0][1], 72); assert.equal(m.groups.reduce((n, g) => n + g[1], 0), m.indices.length);
  const s = sim({ a: { mesh: { shape: 'thing', rough: 0.5 } }, cam: CAM }, { meshes: { thing: { parts: [{ metal: 1, rough: 0.2 }, { glow: 3 }] } } }), d = buildFrame(s.world, { size: [16, 9] }).draws;
  assert.deepEqual(d.map((x) => [x.metal, x.rough, x.glow]), [[1, 0.5, 0], [0, 0.5, 3]], 'the component wins where it says something');
  assert.equal(buildMesh({ parts: [{ shape: 'box' }] }).materials, undefined);
});
test('coloured meshes keep their colours unless a tint is given', () => {
  const s = (color) => buildFrame(sim({ a: { mesh: { shape: 'thing', ...color } }, cam: CAM }, { meshes: { thing: { parts: [{ color: '#f00' }] } } }).world, { size: [16, 9] }).draws[0].color;
  assert.deepEqual(s({}), [1, 1, 1]); assert.deepEqual(s({ color: '#000' }), [0, 0, 0]);
});
test('mistakes in materials, sky, effects and patterns are explained', () => {
  const text = problems({ a: { mesh: 'm' } }, { meshes: { m: { parts: [{ shape: 'box', texture: 'woood', metal: 4 }] }, r: { positions: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], materials: [{ shine: 1 }], groups: [[0, 9, 0]] } }, sprites: { wood: { pattern: 'wod' }, b: { bumps: 'nothing' } }, settings: { sky: { top: '#00f', cluods: 1 }, effects: { blom: 1, tone: 'filmic' } } });
  for (const want of [/texture.*woood.*wood/s, /metal.*1/, /no "shine"/, /groups are/, /no pattern "wod".*wood/, /bumps names the sprite/, /cluods.*clouds/, /blom.*bloom/, /filmic.*film/]) assert.match(text, want);
  assert.match(problems({ a: { mesh: 'box' } }, { settings: { effects: 3, sky: { clouds: 1 } } }), /expected false, or a table[\s\S]*/);
});
test('patterns repeat without a seam', () => {
  for (const kind of PATTERN_NAMES) {
    const b = { sprites: { p: { pattern: kind, colors: ['#000', '#fff'], size: 128, cells: 4 } } }, { data, w, h } = getSprite(b, 'p'), at = (x, y) => data[(y * w + x) * 4];
    const jump = (x) => { let n = 0; for (let y = 0; y < h; y++) n += Math.abs(at(x, y) - at((x + 1) % w, y)) + Math.abs(at(y, x) - at(y, (x + 1) % h)); return n; };
    const seam = jump(w - 1), inside = Math.max(...Array.from({ length: w - 1 }, (_, x) => jump(x)));
    assert.ok(seam <= inside * 1.1, `${kind}: ${seam} at the edge, at most ${inside} inside`);
    assert.ok(isSmooth(b, 'p'));
  }
});
test('what the camera cannot see is skipped, but still casts shadows', () => {
  const s = sim({ front: { mesh: 'box' }, behind: { mesh: 'box', pos: [0, 0, 30] }, cam: CAM }), f = buildFrame(s.world, { size: [160, 90] });
  assert.deepEqual(f.draws.map((d) => d.seen), [true, false]);
});
test('the most noticeable lights are used when there are too many', () => {
  const lamps = Object.fromEntries([...Array(40)].map((_, i) => [`l${i}`, { light: { kind: 'point' }, pos: [0, 0, -i * 5] }])), f = buildFrame(sim({ ...lamps, cam: CAM }).world, { size: [16, 9] });
  assert.equal(f.lights.length, 24); assert.ok(f.lights.every((l) => l.p[2] >= -23 * 5)); assert.ok(near(f.lights[0].color[0], 3));
});
