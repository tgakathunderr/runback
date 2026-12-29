import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, bundle, FLAT } from './helpers.js';
import { checkProject } from '../src/core/project.js';
import { PAINT, readPaint, checkPaint, paintsOf } from '../src/assets/paint.js';
import { finer } from '../src/assets/finer.js';
import { getMesh, meshBounds } from '../src/assets/mesh.js';
import { buildFrame } from '../src/render/frame.js';
import { batchKey } from '../src/render/batch.js';
import { meshVs, meshFs, depthVs } from '../src/render/glsl.js';
import { renderSoft } from '../src/render/soft.js';
import { guide } from '../src/agent/guide.js';

const HERE = { x: 1, y: 2, z: 3, wx: 4, wy: 5, wz: 6, u: 0.25, v: 0.5, nx: 0, ny: 1, nz: 0, t: 2, k: 0.5, c: [0.2, 0.4, 0.6], edge: 0.1, away: 9 };
const color = (text, at = {}) => readPaint({ color: text }).js.color({ ...HERE, ...at }), number = (text, at = {}) => readPaint({ rough: text }).js.rough({ ...HERE, ...at });
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-6, `${why || ''} ${a} is not ${b}`);
const wrong = (paint) => { const errors = []; checkPaint(paint, 'paint', errors); return errors.map((e) => `${e.path}: ${e.msg}`).join('\n'); };
const CAM = { cam: { camera: { fov: 50 }, pos: [0, 0, 5] } }, PLAIN = { settings: { effects: false, ambient: 1, sky: '#000000' } };
const shoot = (s) => renderSoft(s.bundle, buildFrame(s.world, { size: [80, 60], ui: false }), {});
const at = ({ w, h, data }, x, y) => [...data.subarray((Math.floor(y * h) * w + Math.floor(x * w)) * 4, (Math.floor(y * h) * w + Math.floor(x * w)) * 4 + 3)];

test('formulas follow the usual order of signs', () => {
  near(number('1 + 2 * 3 - 4 / 2'), 5); near(number('(1 + 2) * 3'), 9); near(number('-x + y'), 1); near(number('7 % 4'), 3); near(number('-1 % 4'), 3);
  near(number('x < y && z > 2 ? 0.25 : 0.75'), 0.25); near(number('!(x == 1) || y != 2'), 0); near(number('x >= 1 ? y <= 1 ? 1 : 2 : 3'), 2);
});
test('functions give what they should, on numbers and on colours', () => {
  near(number('clamp(3)'), 1); near(number('clamp(-3, -1, 1)'), -1); near(number('mix(2, 4, k)'), 3); near(number('smooth(0, 1, 0.5)'), 0.5); near(number('step(2, 1.9)'), 0);
  near(number('len(3, 4)'), 5); near(number('fract(2.75)'), 0.75); near(number('sqrt(-4)'), 0); near(number('pow(2, 3) + floor(1.9) + abs(-1) + min(1, 2) + max(1, 2)'), 13); near(number('grey(white)'), 1);
  assert.deepEqual(color('c * 2').map((x) => Number(x.toFixed(6))), [0.4, 0.8, 1.2]); assert.deepEqual(color('mix(#000000, #ffffff, 0.5)'), [0.5, 0.5, 0.5]);
  assert.deepEqual(color('red'), color(JSON.parse('"red"'))); assert.deepEqual(color('0.5'), [0.5, 0.5, 0.5]); assert.deepEqual(color('x > 0 ? vec(1, 2, 3) : 0'), [1, 2, 3]);
});
test('noise stays between 0 and 1, changes gently and is the same every time', () => {
  for (const f of ['noise', 'clouds', 'cells']) for (let i = 0; i < 300; i++) {
    const text = `${f}(x, y, z)`, p = { x: i * 0.37 - 50, y: i * 0.91 - 90, z: -i * 0.13 }, a = number(text, p), b = number(text, { ...p, x: p.x + 0.001 });
    assert.ok(a >= 0 && a <= 1, `${f} ${a}`); assert.ok(Math.abs(a - b) < 0.02, `${f} jumps`); assert.equal(a, number(text, p));
  }
  assert.notEqual(number('noise(x)', { x: 0.5 }), number('noise(x)', { x: 7.5 }));
});
test('what has no answer is 0 instead of breaking the picture', () => {
  assert.equal(number('x / 0'), 0); assert.equal(number('0 / 0'), 0); assert.deepEqual(color('vec(1 / 0, 2, 0 / 0)'), [0, 2, 0]);
});
test('a mistake in a formula is explained, with what to write instead', () => {
  assert.match(wrong({ colour: 'c' }), /paint has no "colour": .*color/); assert.match(wrong({ color: 'nois(x)' }), /no nois\(\).*noise/); assert.match(wrong({ color: 'noise' }), /noise needs its values in brackets/);
  assert.match(wrong({ rough: 'c' }), /rough is one number.*grey/); assert.match(wrong({ color: 'mix(c, red)' }), /mix\(\) takes 3 values, not 2/); assert.match(wrong({ color: 'x +' }), /missing at the end/);
  assert.match(wrong({ color: '(x' }), /expected "\)" at the end/); assert.match(wrong({ color: 'x y' }), /didn't expect "y"/); assert.match(wrong({ color: 'x; y' }), /can't have ";"/); assert.match(wrong({ color: '#12' }), /isn't a colour/);
  assert.match(wrong({ move: 'vec(edge, 0, 0)' }), /"edge" can't be used to move corners/); assert.match(wrong({ color: 'speed' }), /"speed" isn't known here/); assert.match(wrong({ color: 'noise(c)' }), /needs numbers, not a colour/);
  assert.match(wrong({ color: true }), /expected a formula/); assert.match(wrong({ k: 'x' }), /k is a number/); assert.match(wrong('red'), /paint is a table of formulas/); assert.match(wrong([]), /paint is a table/);
  assert.match(wrong({ color: '('.repeat(200) }), /nested too deeply/); assert.match(wrong({ color: '-'.repeat(400) }), /nested too deeply/); assert.match(wrong({ color: `x${'+x'.repeat(800)}` }), /at most 1000/);
  assert.equal(wrong({ color: 'c', opacity: 1, k: 3 }), '');
});
test('names that every object has are not taken for functions or fields', () => {
  for (const n of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) { assert.match(wrong({ color: `${n}(x)` }), /there is no/, n); assert.match(wrong({ color: n }), /isn't known here/, n); }
  assert.match(wrong({ toString: 'c' }), /paint has no "toString"/);
});
test('a project with a wrong formula is refused, naming the place', () => {
  const { errors } = checkProject(bundle({ wall: { mesh: { paint: { color: 'nose(x)' } } } }));
  assert.match(errors.map((e) => `${e.path} ${e.msg}`).join(), /wall\.mesh\.paint\.color .*noise/);
  assert.match(checkProject(bundle({ wall: { sprite: { paint: { glows: '1' } } } })).errors.map((e) => `${e.path} ${e.msg}`).join(), /wall\.sprite\.paint\.glows .*glow/);
});
test('each formula becomes shader code with the same names and no others', () => {
  const p = readPaint({ color: 'mix(c, #ff8800, noise(x, 2))', move: 'vec(0, sin(t), 0)', opacity: 'k > 0.5' });
  assert.match(p.gl, /vec3 colorOf\(.*mix\(p_c,vec3\(1\.,0\.5\d+,0\.\),vec3\(noise\(vec3\(p_x,2\.,0\.\)\)\)\)/); assert.match(p.gl, /float opacityOf\(.*\(p_k>0\.5\?1\.:0\.\)/); assert.match(p.gl, /vec3 moveOf\(/);
  for (const code of [meshVs(p), meshFs(p, false), meshFs(p, true), depthVs(p), meshVs(null), meshFs(null, false), depthVs(null)]) assert.equal((code.match(/[{]/g) || []).length, (code.match(/[}]/g) || []).length);
  assert.equal(meshFs(null, false).includes('colorOf'), false); assert.equal(readPaint(null), null); assert.equal(readPaint({ k: 1 }), null); assert.equal(readPaint({ color: 'c' }), readPaint({ color: 'c', k: 4 }));
});
test('color, opacity and k show in the picture, and scripts can change k', () => {
  const s = sim({ ...CAM, wall: { mesh: { size: [9, 9, 0.2], color: '#0000ff', shadow: false, paint: { k: 0, color: 'x < 0 ? #ff0000 : c', opacity: 'y > k * 9 - 4.5 ? 1 : 0' } }, script: 'fade' } }, { ...PLAIN, scripts: { fade: 'export function update(self, w) { if (w.tick === 2) self.mesh.paint.k = 1; }' } });
  const left = at(shoot(s), 0.25, 0.5), right = at(shoot(s), 0.75, 0.5);
  assert.ok(left[0] > 60 && left[2] < 20, `left is red: ${left}`); assert.ok(right[2] > 60 && right[0] < 40, `right is blue: ${right}`);
  const back = s.snapshot(); for (let i = 0; i < 4; i++) s.step({});
  assert.deepEqual(at(shoot(s), 0.25, 0.5), [0, 0, 0]); s.restore(back); assert.deepEqual(at(shoot(s), 0.25, 0.5), left);
});
test('paint works on sprites in flat scenes', () => {
  const s = sim({ cam: { camera: { ortho: 2 } }, a: { sprite: { size: 3, color: '#ffffff', paint: { color: 'v > 0.5 ? #00ff00 : #ff0000' } } } }, { settings: { ...FLAT, mode: '2d' } }), p = shoot(s);
  assert.deepEqual(at(p, 0.5, 0.3).map((x) => x > 128), [false, true, false]); assert.deepEqual(at(p, 0.5, 0.7).map((x) => x > 128), [true, false, false]);
});
test('bumps change the light, and glow lights up in the dark', () => {
  const wall = (paint, ambient = 0) => shoot(sim({ ...CAM, sun: { light: { kind: 'sun', shadow: false, dir: [0.8, -0.2, -1] } }, wall: { mesh: { size: [9, 9, 0.2], color: 'white', shadow: false, paint } } }, { settings: { ...PLAIN.settings, ambient } }));
  const flat = wall({ rough: 1 }), bumpy = wall({ rough: 1, bump: '0.3 * sin(x * 5)' }), spread = (p) => { const row = Array.from({ length: 20 }, (_, i) => at(p, 0.2 + i * 0.03, 0.5)[0]); return Math.max(...row) - Math.min(...row); };
  assert.ok(spread(flat) < 12 && spread(bumpy) > 40, `${spread(flat)}, ${spread(bumpy)}`);
  const dark = sim({ ...CAM, wall: { mesh: { size: [9, 9, 0.2], color: 'black', paint: { glow: 'x > 0', glowColor: '#00ff00' } } } }, { settings: { ...PLAIN.settings, ambient: 0 } });
  const [right, left] = [at(shoot(dark), 0.75, 0.5), at(shoot(dark), 0.25, 0.5)]; assert.ok(right[1] > 150 && right[0] < 60 && left[1] < 30, `${right}, ${left}`);
});
test('move bends a plain shape, which gets corners enough by itself', () => {
  const plane = getMesh({}, 'plane', [1, 1, 1]), fine = finer(plane);
  assert.equal(plane.indices.length / 3, 2); assert.ok(fine.indices.length / 3 >= 2000 && finer(plane) === fine); assert.deepEqual(meshBounds(fine), meshBounds(plane));
  const many = getMesh({}, 'sphere', [1, 1, 1]); assert.equal(finer(many), many);
  const high = (paint) => { const p = shoot(sim({ ...CAM, a: { mesh: { shape: 'box', size: [3, 0.4, 0.4], color: 'white', paint } } }, PLAIN)); return Array.from({ length: 60 }, (_, y) => at(p, 0.5, (y + 0.5) / 60)[0] > 60).indexOf(true); };
  assert.ok(high({ move: 'vec(0, 1, 0)' }) < high({}) - 8, 'it is drawn a metre higher');
});
test('something that a formula carries into view is drawn, and so is its shadow', () => {
  const box = buildFrame(sim({ ...CAM, a: { mesh: { paint: { move: 'vec(0, 12, 0)' } }, pos: [0, -12, 0] } }).world, { ui: false }).draws[0], still = buildFrame(sim({ ...CAM, a: { mesh: {}, pos: [0, -12, 0] } }).world, { ui: false }).draws[0];
  assert.equal(box.seen, true); assert.equal(still.seen, false);
});
test('numbers that no graphics card can hold are refused', () => {
  assert.match(wrong({ rough: '1e400' }), /1e400 is too large/); assert.match(wrong({ rough: '9e37' }), /too large/); assert.equal(wrong({ rough: '1e21 + 0.0000001 + 5e-9' }), '');
  for (const m of meshFs(readPaint({ rough: '1e21 + 0.0000001 + 5e-9' }), false).matchAll(/roughOf\(vec3 L.*return sane\((.*)\);/g)) assert.equal(m[1], '((1e+21+1e-7)+5e-9)');
});
test('every paint of a game is found once, wherever it is, to be made ready ahead of time', () => {
  const a = { color: 'c * 2' }, b = { glow: 'x' }, found = paintsOf(bundle({ one: { mesh: { paint: a } }, two: { children: { deep: { mesh: { paint: { ...a, k: 3 } } } } } }, { prefabs: { p: { sprite: { paint: b } }, plain: { mesh: 'box' } } }));
  assert.deepEqual(found.map((x) => x.paint.key), ['color=c * 2', 'glow=x']); assert.equal(found[1].part.paint, b);
});
test('things with the same formulas are drawn together, others apart', () => {
  const s = sim({ ...CAM, a: { mesh: { paint: { k: 0, color: 'c * k' } } }, b: { mesh: { color: 'red', paint: { k: 1, color: 'c * k' } }, pos: [1, 0, 0] }, c: { mesh: { paint: { color: 'c' } }, pos: [-1, 0, 0] } }), f = buildFrame(s.world, { size: [80, 60], ui: false });
  const keys = Object.fromEntries(f.draws.map((d) => [s.world.byId.get(d.id).name, batchKey(d)]));
  assert.equal(keys.a, keys.b); assert.notEqual(keys.a, keys.c);
});
test('paint changes nothing in the world but its own numbers', () => {
  const run = (paint) => { const s = sim({ floor: { mesh: { size: [9, 1, 9], ...paint }, body: 'static', pos: [0, -2, 0] }, ball: { mesh: 'sphere', body: {} } }); for (let i = 0; i < 90; i++) { s.step({}); buildFrame(s.world); } return s.world.get('ball').pos; };
  assert.deepEqual(run({}), run({ paint: { move: 'vec(0, 3, 0)' } }));
});
test('the guide explains every field and function, and knows the word shader', () => {
  const text = guide('paint'); for (const n of [...Object.keys(PAINT), 'noise', 'clouds', 'cells', 'smooth', 'edge', 'wx', 'away']) assert.ok(text.includes(n), n);
  assert.equal(guide('shader'), text);
  for (const [, recipe] of text.matchAll(/"(?:color|bump|glow|opacity|move)": "([^"]+)"/g)) assert.doesNotThrow(() => readPaint({ [/^vec/.test(recipe) ? 'move' : 'color']: recipe }), recipe);
});
