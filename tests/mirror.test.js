import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, bundle, FLAT } from './helpers.js';
import { checkProject } from '../src/core/project.js';
import { buildFrame } from '../src/render/frame.js';
import { renderSoft } from '../src/render/soft.js';

const LOOK = { ambient: 0.4, sky: { top: '#4070d0', bottom: '#c0d8f0' } }, CAM = { cam: { camera: { fov: 60 }, pos: [0, 2, 7], rot: [-10, 0, 0] } };
const room = (floor = {}, effects) => sim({ ...CAM, floor: { mesh: { size: [20, 0.4, 20], color: '#334455', rough: 0.1, ...floor }, pos: [0, -0.2, 0] }, lamp: { mesh: { size: [1, 2, 1], color: '#ff2010', glow: 2 }, pos: [0, 1, -1] } }, { settings: { ...LOOK, ...(effects !== undefined && { effects }) } });
const frame = (s) => buildFrame(s.world, { size: [160, 90], ui: false }), shoot = (s) => renderSoft(s.bundle, frame(s), {});
/** The colour of a place in the picture, 0..1 from its top left. */
const at = ({ w, h, data }, x, y) => [...data.subarray((Math.floor(y * h) * w + Math.floor(x * w)) * 4, (Math.floor(y * h) * w + Math.floor(x * w)) * 4 + 3)];
const same = (a, b) => assert.deepEqual(Buffer.from(shoot(a).data), Buffer.from(shoot(b).data));

test('a smooth floor shows what stands on it, a rough one does not', () => {
  const on = at(shoot(room()), 0.5, 0.68), off = at(shoot(room({}, { reflections: 0 })), 0.5, 0.68), beside = at(shoot(room()), 0.2, 0.68);
  assert.ok(on[0] > off[0] + 25, `red in the floor: ${on}, without reflections ${off}`); assert.ok(on[0] > beside[0] + 25, `not everywhere: ${beside}`);
  assert.equal(frame(room({ rough: 0.8 })).mirrors.length, 0); same(room({ rough: 0.8 }), room({ rough: 0.8 }, { reflections: 0 }));
});
test('water that lets light through reflects, too', () => {
  const pool = (reflections) => at(shoot(sim({ ...CAM, water: { mesh: { shape: 'plane', size: 20, color: '#204060', rough: 0.05, opacity: 0.7 } }, lamp: { mesh: { size: [1, 2, 1], color: '#ff2010', glow: 2 }, pos: [0, 1, -1] } }, { settings: { ...LOOK, effects: { reflections } } })), 0.5, 0.68);
  assert.ok(pool(1)[0] > pool(0)[0] + 20 && pool(1)[0] > pool(0.4)[0], `${pool(1)}, ${pool(0.4)}, ${pool(0)}`);
});
test('metal shows a room in its own colour', () => {
  const ball = (color) => at(shoot(sim({ ...CAM, wall: { mesh: { size: [20, 12, 0.4], color: '#ffffff', glow: 1 }, pos: [0, 0, -8] }, plate: { mesh: { size: [6, 0.2, 6], color, metal: 1, rough: 0.1 }, pos: [0, 0, 0] } }, { settings: { ...LOOK, ambient: 0.05 } })), 0.5, 0.62), gold = ball('#ffb030'), steel = ball('#ffffff');
  assert.ok(gold[0] > 100 && gold[2] < gold[0] * 0.6, `gold: ${gold}`); assert.ok(steel[2] > steel[0] * 0.8, `steel: ${steel}`);
});
test('reflections stay out of flat scenes and scenes without effects', () => {
  assert.equal(frame(room({}, false)).mirrors.length, 0); assert.equal(frame(room()).mirrors.length, 1);
  assert.equal(frame(sim({ a: { mesh: { rough: 0.1 } } }, { settings: { ...FLAT, mode: '2d' } })).mirrors.length, 0);
});
test('a picture says how smooth a surface is, and only smooth ones reflect', () => {
  const slab = { parts: [{ shape: 'box', size: [4, 0.2, 4], rough: 1, surface: 'polish' }] };
  const mirrors = (green) => frame(sim({ ...CAM, floor: { mesh: 'slab' } }, { settings: LOOK, meshes: { slab }, sprites: { polish: { pattern: 'metal', colors: [green, green], size: 16 } } })).mirrors.length;
  assert.deepEqual([mirrors('#002000'), mirrors('#00e000')], [1, 0]);
});
test('a ball of metal shows the floor under it without gaps', () => {
  const s = sim({ cam: { camera: { fov: 30 }, pos: [0, 1.6, 7], rot: [-6, 0, 0] }, floor: { mesh: { size: [30, 0.4, 30], color: '#ffffff', glow: 1, rough: 1 }, pos: [0, -0.2, 0] }, ball: { mesh: { shape: 'sphere', size: 2, color: '#ffffff', metal: 1, rough: 0.05 }, pos: [0, 1, 0] } }, { settings: { ambient: 0, effects: { ao: 0, bloom: 0 } } });
  const img = renderSoft(s.bundle, buildFrame(s.world, { size: [320, 180], ui: false }), { ss: 2 }), column = Array.from({ length: 24 }, (_, i) => at(img, 0.5, 0.57 + i * 0.005)[0]);
  column.slice(1).forEach((x, i) => assert.ok(x > column[i] - 5, column.join())); assert.ok(column.at(-1) > 200);
});
test('a person of metal reflects in the pose they are in', () => {
  const s = sim({ cam: { camera: { fov: 40 }, pos: [0, 1, 4] }, wall: { mesh: { size: [30, 30, 0.4], color: '#ffffff', glow: 1 }, pos: [0, 0, 8] }, side: { mesh: { size: [0.4, 30, 30], color: '#ffffff', glow: 1 }, pos: [-3, 0, 0] }, man: { mesh: { shape: 'man', metal: 1, rough: 0.1 }, animator: { play: 'sit' } } }, { settings: { ...LOOK, ambient: 0.1 }, meshes: { man: { figure: {} } } });
  for (let i = 0; i < 30; i++) s.step({});
  const f = buildFrame(s.world, { size: [640, 360], ui: false }), on = renderSoft(s.bundle, f, {}).data, ids = renderSoft(s.bundle, f, { idsOnly: true }).ids, off = renderSoft(s.bundle, { ...f, mirrors: [] }, {}).data, id = f.mirrors[0].id; let beside = 0, inside = 0;
  for (let i = 0; i < ids.length; i++) if (Math.abs(on[i * 4 + 1] - off[i * 4 + 1]) > 3) { if (ids[i] === id) inside++; else beside++; }
  assert.ok(inside > 20 && beside === 0, `${inside} on the person, ${beside} beside them`);
});
test('whether a picture is made for reflections depends on the scene, not on where one looks', () => {
  const s = room({}, { bloom: 0, ao: 0 }), away = buildFrame(s.world, { size: [160, 90], ui: false, view: { pos: [0, 40, 7], look: [0, 80, 30] } });
  assert.deepEqual([away.mirrors.length, away.effects.on], [0, true]); assert.equal(frame(room({ rough: 1 }, { bloom: 0, ao: 0 })).effects.on, false);
});
test('fog is as thick for a camera without perspective', () => {
  const shot = (fog) => at(shoot(sim({ cam: { camera: { ortho: 8, far: 100 }, pos: [0, 20, 20], rot: [-45, 0, 0] }, floor: { mesh: { size: [40, 1, 40], color: '#ffffff' } } }, { settings: { ...LOOK, ...(fog && { fog }) } })), 0.5, 0.5);
  const red = shot({ color: '#ff0000', near: 5, far: 20 }); assert.ok(red[0] > 200 && red[1] < 40, `${red}`); assert.ok(shot()[1] > 60);
});
test('check knows the strength of reflections', () => {
  const errors = (reflections) => checkProject(bundle({ a: { mesh: 'box' } }, { settings: { effects: { reflections } } })).errors.map((e) => e.path);
  assert.deepEqual(errors(0.5), []); assert.ok(errors(3)[0]?.endsWith('effects.reflections'), errors(3).join());
});
