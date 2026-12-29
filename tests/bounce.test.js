import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, bundle, run, FLAT } from './helpers.js';
import { checkProject } from '../src/core/project.js';
import { makeHost } from '../src/node/host.js';
import { buildFrame } from '../src/render/frame.js';
import { renderSoft } from '../src/render/soft.js';
import { gatherLight, reader, spareTime } from '../src/render/bounce.js';
import { sceneBounds, entityBounds } from '../src/render/camera.js';
import { quat, v } from '../src/core/math.js';

const NIGHT = { ambient: 0, sky: '#000000', effects: false, bounce: 1 };
const block = (size, pos, color = '#dddddd', more = {}) => ({ mesh: { size, color, ...more }, pos });
/** A room of 6 metres whose front is open. */
const ROOM = { floor: block([6.8, 0.4, 6.8], [0, -0.2, 0]), roof: block([6.8, 0.4, 6.8], [0, 6.2, 0]), back: block([6.8, 6, 0.4], [0, 3, -3.2]), left: block([0.4, 6, 6], [-3.2, 3, 0], '#dd3333'), right: block([0.4, 6, 6], [3.2, 3, 0], '#33bb33'), cam: { camera: { look: [0, 3, 0] }, pos: [0, 3, 11] } };
const LAMP = { lamp: block([1.6, 0.1, 1.6], [0, 5.95, 0], '#ffffff', { glow: 12 }) };
const frame = (s) => buildFrame(s.world, { size: [160, 90] });
const shoot = (s) => renderSoft(s.bundle, frame(s), {});
const world = (entities, settings = NIGHT) => sim(entities, { settings });
/** Red, green and blue that reach a place on a surface facing one way. */
function light(s, at, facing) { const out = [0, 0, 0, 0]; reader(gatherLight(frame(s).bounce))(at, facing, facing, out); return out; }
const sum = (c) => c[0] + c[1] + c[2];
const UP = [0, 1, 0];

test('coloured walls tint what is near them', () => {
  const s = world({ ...ROOM, ...LAMP }), left = light(s, [-2.6, 0, 0], UP), right = light(s, [2.6, 0, 0], UP);
  assert.ok(left[0] > left[1] * 1.15, `red near the red wall: ${left}`); assert.ok(right[1] > right[0] * 1.02, `green near the green one: ${right}`);
});
test('glowing things light a room by themselves, and nothing invents a sun', () => {
  const lit = world({ ...ROOM, ...LAMP }), dark = world(ROOM, { ...NIGHT, bounce: 1 });
  assert.equal(frame(lit).sun, null); assert.ok(sum(light(lit, [0, 0, 0], UP)) > 0.5);
  assert.ok(frame(dark).sun, 'a scene without any light still gets one, so that something can be seen');
});
test('a closed room is dark, and a window lets the day in', () => {
  const walls = (open) => ({ ...ROOM, sun: { light: { dir: [0, -1, 0.001], shadow: true } }, front: block([6.8, 6, 0.4], [0, 3, 3.2]), ...(open ? { front: block([6.8, 3, 0.4], [0, 1.5, 3.2]) } : {}) }), day = { ambient: 0.6, effects: false, bounce: 1 };
  const closed = sum(light(world(walls(false), day), [0, 0, -1], UP)), open = sum(light(world(walls(true), day), [0, 0, -1], UP)), outside = sum(light(world({ floor: ROOM.floor, cam: ROOM.cam }, day), [0, 0, 0], UP));
  assert.ok(closed < 0.02, `closed: ${closed}`); assert.ok(open > 0.1, `open: ${open}`); assert.ok(outside > open * 1.5, `outside: ${outside}`);
});
test('an open field looks the same with and without bounced light', () => {
  const field = { ground: block([60, 1, 60], [0, -0.5, 0], '#808080'), sun: { light: { power: 0.001 } }, cam: { camera: { look: [0, 0, 0] }, pos: [0, 6, 8] } }, mid = (bounce) => [...shoot(world(field, { effects: false, bounce })).data.slice((60 * 160 + 80) * 4, (60 * 160 + 80) * 4 + 3)];
  const off = mid(0), on = mid(1);
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(off[c] - on[c]) <= 6, `${off} against ${on}`);
});
test('a glowing ball lights the floor about as strongly as geometry says, however fine the grid is', () => {
  for (const wide of [4, 14, 90]) for (const [dx, dz] of [[2, 0], [1.4, 1.4], [4, 0], [-3, 2]]) {
    const s = world({ floor: block([wide * 2, 0.4, wide * 2], [0, -0.2, 0], '#000000'), ball: { mesh: { shape: 'sphere', size: 0.8, color: '#ffffff', glow: 20 }, pos: [0.1, 1, 0.1] }, cam: { camera: { look: [0, 0, 0] }, pos: [0, 5, 8] } });
    const far = dx * dx + dz * dz + 1, exact = 20 * 0.4 ** 2 / (far * Math.sqrt(far)), [got] = light(s, [0.1 + dx, 0, 0.1 + dz], UP);
    assert.ok(got / exact > 0.5 && got / exact < 1.7, `floor of ${wide * 2} m, ${Math.hypot(dx, dz).toFixed(1)} m away: ${got.toFixed(3)} instead of ${exact.toFixed(3)}`);
  }
});
test('a small lamp gives as much light whatever shares its cell', () => {
  const hall = { floor: block([20, 0.4, 20], [0, -0.2, 0], '#202020'), cam: ROOM.cam }, ember = block([0.4, 0.4, 0.4], [0.25, 0.25, 0.25], '#ffffff', { glow: 10 }), at = (more) => sum(light(world({ ...hall, ember, ...more }), [3, 0, 0.25], UP));
  const alone = at({}), crowded = at({ a: block([0.1, 0.1, 0.8], [0.1, 0.05, 0.25], '#202020'), b: block([0.8, 0.1, 0.1], [0.25, 0.05, 0.1], '#202020'), c: block([0.1, 0.1, 0.8], [0.4, 0.05, 0.25], '#202020') });
  assert.ok(alone > 0.01 && Math.abs(crowded / alone - 1) < 0.25, `${alone} alone, ${crowded} among others`);
});
test('glowing parts send out light of their own colour', () => {
  const s = sim({ floor: ROOM.floor, cam: ROOM.cam, lamp: { mesh: { shape: 'lamp' }, pos: [0, 1, 0] } }, { settings: NIGHT, meshes: { lamp: { parts: [{ shape: 'sphere', size: 0.8, color: '#ff4000', glow: 20 }] } } });
  const [r, g, blue] = light(s, [1.5, 0, 0], UP);
  assert.ok(r > 0.1 && g < r * 0.2 && blue < 0.01, `${[r, g, blue]}`);
});
test('light does not pass through walls', () => {
  const s = world({ ...ROOM, ...LAMP, yard: block([20, 0.4, 20], [0, -0.7, 0]) });
  assert.ok(sum(light(s, [0, -0.5, -5.5], UP)) < sum(light(s, [0, 0, 0], UP)) * 0.03);
});
test('what a lamp shines on passes its light on, but not what a wall hides from it', () => {
  // Read just below the ceiling, facing up: the lamp can't reach that directly, so all of it has bounced.
  const bulb = (light) => ({ light: { color: '#ffffff', power: 3, range: 12, ...light }, pos: [-1.5, 3, 0] }), at = (more) => { const s = world({ ...ROOM, ...more }); return light(s, [-1.5, 6, 0], [0, -1, 0]); };
  const point = at({ bulb: bulb({ kind: 'point' }) }), off = at({ bulb: bulb({ kind: 'point', range: 0.2 }) }), away = at({ bulb: bulb({ kind: 'spot', dir: [0, 0, 1], angle: 20 }) }), down = at({ bulb: bulb({ kind: 'spot', dir: [0, -1, 0], angle: 40 }) });
  assert.ok(sum(point) > 0.1 && sum(off) < 0.001, `${point} with the lamp, ${off} from one that reaches nothing`); assert.ok(sum(down) > sum(away) * 2, `${down} down at the floor, ${away} out of the front`);
  const wall = { wall: block([0.6, 6, 6], [0, 3, 0]) }, open = world({ ...ROOM, bulb: bulb({ kind: 'point' }) }), shut = world({ ...ROOM, ...wall, front: block([6.8, 6, 0.4], [0, 3, 3.2]), bulb: bulb({ kind: 'point' }) });
  assert.ok(sum(light(shut, [2, 0, 0], UP)) < sum(light(open, [2, 0, 0], UP)) * 0.1);
});
test('a texture tints the light like a colour does', () => {
  const brick = { sprites: { brick: { rows: ['rr', 'rr'], palette: { r: '#ff0000' } } } }, s = sim({ ...ROOM, ...LAMP, back: block([6.8, 6, 0.4], [0, 3, -3.2], '#ffffff', { texture: 'brick' }) }, { settings: NIGHT, ...brick }), [r, g] = light(s, [0, 0, -2.4], UP);
  assert.ok(r > g * 1.15, `${r} red, ${g} green`);
});
test('more bounce means more light', () => {
  const at = (bounce) => sum(light(world({ ...ROOM, ...LAMP }, { ...NIGHT, bounce }), [0, 6, 2], [0, -1, 0]));
  assert.ok(at(2) > at(1) * 1.1 && at(1) > at(0.5) * 1.1, `${[at(0.5), at(1), at(2)]}`);
});
test('without the setting nothing is worked out, nor in 2D', () => {
  assert.equal(frame(world(ROOM, { ...NIGHT, bounce: 0 })).bounce, null);
  assert.equal(frame(world({ hero: { sprite: {} } }, { ...FLAT, bounce: 1 })).bounce, null);
});
test('an empty scene has no light to pass on', () => {
  const s = world({ cam: ROOM.cam });
  assert.equal(gatherLight(frame(s).bounce), null); shoot(s);
});
test('the light depends only on the scene, not on what was drawn before', () => {
  const s = world({ ...ROOM, ...LAMP }), fresh = world({ ...ROOM, ...LAMP }), first = shoot(s).data.slice();
  s.world.get('left').mesh.color = '#3333dd'; const blue = shoot(s).data.slice();
  s.world.get('left').mesh.color = '#dd3333';
  assert.notDeepEqual(blue, first); assert.deepEqual(shoot(s).data, first); assert.deepEqual(shoot(fresh).data, first);
});
test('looking changes nothing in the world', () => {
  const s = world({ ...ROOM, ...LAMP, ball: { mesh: { shape: 'sphere' }, body: {}, pos: [0, 3, 0] } }), before = s.world.hash();
  shoot(s); assert.equal(s.world.hash(), before);
});
test('moving things receive light but do not hold up the grid', () => {
  const s = world({ ...ROOM, ...LAMP, ball: { mesh: { shape: 'sphere', color: '#ffffff' }, body: {}, pos: [0, 3, 0] } }), a = gatherLight(frame(s).bounce);
  run(s, 10);
  assert.ok(s.world.get('ball').pos[1] < 2.99); assert.equal(gatherLight(frame(s).bounce), a, 'the same grid serves on');
  const img = shoot(s), id = s.world.get('ball').id, i = img.ids.indexOf(id);
  assert.ok(i >= 0 && img.data[i * 4] > 20, 'the ball is lit');
});
test('with a time limit the result is the same in the end, and changes glide', () => {
  const s = world({ ...ROOM, ...LAMP }), exact = gatherLight(frame(world({ ...ROOM, ...LAMP })).bounce).data;
  let g = null;
  for (let i = 0; i < 3000 && !g; i++) g = gatherLight(frame(s).bounce, 1);
  assert.deepEqual(g.data, exact);
  const was = g.data.slice(), seen = new Set([g.version]);
  s.world.get('left').mesh.color = '#3333dd';
  const goal = gatherLight(frame(world({ ...ROOM, left: { ...ROOM.left, mesh: { ...ROOM.left.mesh, color: '#3333dd' } }, ...LAMP })).bounce).data, far = (d) => { let m = 0; for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i] - goal[i])); return m; };
  const steps = [far(was)];
  for (let i = 0; i < 3000 && steps.at(-1) > 0; i++) { g = gatherLight(frame(s).bounce, 1); if (!seen.has(g.version)) { seen.add(g.version); steps.push(far(g.data)); } }
  assert.equal(steps.at(-1), 0, 'it arrives');
  assert.ok(steps.length > 10, `in ${steps.length} steps`); for (let i = 1; i < steps.length; i++) assert.ok(steps[i] <= steps[i - 1] + 1e-6, 'and never moves away');
});
test('a picture that is late already gives less time to the light, but never none', () => {
  assert.equal(spareTime(), 4); assert.equal(spareTime(2), 4); assert.equal(spareTime(6), 2); assert.equal(spareTime(7.5), 1); assert.equal(spareTime(500), 1);
});
test('a new scene does not start with the light of the old one', () => {
  const b = { ...bundle({ ...ROOM, ...LAMP, go: { script: 'go' } }, { settings: NIGHT, scripts: { go: 'export function update(self, w) { if (w.tick === 3) w.load("next"); }' } }) };
  b.scenes = { ...b.scenes, next: { entities: { ...ROOM, small: block([0.2, 0.2, 0.2], [0, 1, 0], '#ffffff', { glow: 0.01 }) }, settings: NIGHT } };
  const s = sim({}); s.bundle = b; const t = new s.constructor({ bundle: b });
  gatherLight(frame(t).bounce, Infinity); run(t, 5);
  assert.equal(t.world.scene, 'next'); assert.ok(sum(light(t, [0, 0, 0], UP)) < 0.05);
});
test('in a large scene the grid lies around what the camera looks at', () => {
  const wide = (cam) => gatherLight(frame(world({ ground: block([300, 1, 300], [0, -0.5, 0]), ...LAMP, cam })).bounce), mid = (g) => [0, 2].map((k) => g.origin[k] + g.n[k] * g.side / 2);
  const near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 14);
  assert.ok(near(mid(wide({ camera: { look: [100, 0, 50] }, pos: [100, 12, 62] })), [100, 50]));
  assert.ok(near(mid(wide({ camera: { ortho: 20, look: [-60, 0, 80] }, pos: [-60, 90, 81] })), [-60, 80]));
});
test('the setting is checked', () => {
  const errors = (bounce) => checkProject(bundle({}, { settings: { bounce } }), makeHost()).errors.map((e) => `${e.path}: ${e.msg}`).join('\n');
  assert.equal(errors(1), ''); assert.match(errors(5), /bounce/); assert.match(errors('yes'), /bounce/);
});
test('bounds follow turned and scaled things exactly', () => {
  const s = sim({ a: { mesh: { size: [2, 1, 4] }, pos: [3, 1, -2], rot: [20, 50, -35], scale: [1, 2, 0.5] } }), e = s.world.get('a'), b = entityBounds(s.world, e), pts = [];
  for (let i = 0; i < 8; i++) pts.push(v.add(e.pos, quat.rotate(e.q, [(i & 1 ? 1 : -1), (i & 2 ? 1 : -1), (i & 4 ? 1 : -1)])));
  for (let k = 0; k < 3; k++) { assert.ok(Math.abs(b.lo[k] - Math.min(...pts.map((p) => p[k]))) < 1e-9); assert.ok(Math.abs(b.hi[k] - Math.max(...pts.map((p) => p[k]))) < 1e-9); }
  assert.deepEqual(sceneBounds(s.world), b); assert.equal(sceneBounds(sim({}).world).empty, true);
});
