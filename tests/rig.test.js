import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMesh, meshBounds } from '../src/assets/mesh.js';
import { skinMesh, skinMatrices } from '../src/assets/rig.js';
import { FIGURE_BONES } from '../src/assets/figure.js';
import { CLIPS } from '../src/assets/moves.js';
import { poseRig } from '../src/systems/pose.js';
import { checkProject } from '../src/core/project.js';
import { buildFrame } from '../src/render/frame.js';
import { renderSoft } from '../src/render/soft.js';
import { bundle, sim, run, near, errorsIn } from './helpers.js';

/** Two boxes end to end along x, hinged at x = 1. */
const ARM = { bones: { upper: { at: [0, 0, 0] }, lower: { parent: 'upper', at: [1, 0, 0] }, hand: { parent: 'lower', at: [2, 0, 0] } },
  parts: [{ size: [1, 0.2, 0.2], pos: [0.5, 0, 0], bone: 'upper' }, { size: [1, 0.2, 0.2], pos: [1.5, 0, 0], bone: 'lower' }] };
const BEND = { length: 1, loop: false, tracks: { 'bone:lower.rot': [[0, [0, 0, 0]], [1, [0, 0, 90], 'linear']] } };
const armed = (arm, opts = {}) => sim({ arm: { mesh: 'arm', animator: 'bend', ...arm }, ...opts.entities }, { ...opts, meshes: { arm: ARM }, clips: { bend: BEND, ...opts.clips }, settings: { gravity: 0 } });
const close = (a, b, eps = 1e-3) => a.forEach((x, i) => assert.ok(near(x, b[i], eps), `${a} is not ${b}`));
const volume = ({ positions: P, indices: I }) => {
  let s = 0;
  for (let i = 0; i < I.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((j) => P[I[i + k] * 3 + j]));
    s += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return s / 6;
};

test('a bone moves the parts bound to it and everything further along', () => {
  const s = armed();
  run(s, 60);
  const { rig, m } = poseRig(s.world, s.world.get('arm')), mesh = buildMesh(ARM), out = skinMesh(mesh, skinMatrices(rig, m));
  const far = meshBounds({ positions: out.positions });
  close(far.hi, [1.1, 1, 0.1]); close(far.lo, [0, -0.1, -0.1]);
});
test('parts without a named bone are bent smoothly by the bones nearest to them', () => {
  const m = buildMesh({ ...ARM, parts: [{ shape: 'tube', path: [[0, 0, 0, 0.1], [2, 0, 0, 0.1]] }] });
  let blended = 0;
  for (let i = 0; i < m.weights.length; i += 4) {
    const w = [...m.weights.slice(i, i + 4)];
    assert.ok(near(w.reduce((a, b) => a + b), 1, 1e-5));
    if (w.filter((x) => x > 0.2).length > 1) blended++;
  }
  assert.ok(blended > 0, 'some vertices near the joint follow two bones');
});
test('a tube is closed and faces outward in any direction', () => {
  for (const path of [[[0, 0, 0, 0.2], [0, 1, 0, 0.2]], [[0, 0, 0, 0.2], [1, 0, 0, 0.2]], [[0, 0, 0, 0.2], [0, 0, -1, 0.2]], [[0, 1, 0, 0.3, 0.1], [0, 0, 0, 0.3, 0.1]]]) assert.ok(volume(buildMesh({ tube: path })) > 0.05);
});
test('changing clips blends the skeleton instead of jumping', () => {
  const s = armed({ animator: { play: 'bend', fade: 0.5 } }, { clips: { flat: { length: 1, tracks: { 'bone:upper.rot': [[0, [0, 0, 0]]] } } } }), e = s.world.get('arm');
  run(s, 60);
  e.animator.play = 'flat';
  run(s, 15);
  const [x, y] = e.bone('hand');
  assert.ok(x > 1.3 && y > 0.3, `half way between bent and straight, got ${x}, ${y}`);
  run(s, 30);
  close(e.bone('hand'), [2, 0, 0]);
});
test('a clip played over another moves only its own bones and then lets go', () => {
  const s = armed({ animator: { play: 'bend', fade: 0 } }, { clips: { lift: { length: 0.5, loop: false, tracks: { 'bone:upper.rot': [[0, [0, 0, 90]]] }, events: [[0.25, 'hit']] } }, scripts: { log: 'export const on = { hit(self, w) { w.vars.hit = w.tick; } };' } }), e = s.world.get('arm');
  run(s, 60);
  e.scripts.push('log');
  e.animator.over = 'lift';
  run(s, 20);
  close(e.bone('hand'), [-1, 1, 0]);
  assert.ok(s.world.vars.hit >= 74 && s.world.vars.hit <= 77, `the event came at ${s.world.vars.hit}`);
  run(s, 30);
  assert.equal(e.animator.over, '');
  close(e.bone('hand'), [1, 1, 0]);
});
test('a child attached to a bone follows it, and its trigger touches things there', () => {
  const s = armed({ children: { tip: { attach: 'hand', body: { trigger: true, shape: 'sphere', size: 0.3 }, script: 'touch' } } }, {
    entities: { wall: { mesh: { size: [0.3, 0.3, 0.3] }, body: 'static', pos: [1, 1, 0] } }, scripts: { touch: 'export function onEnter(self, w, o) { w.vars.touched = o.name; }' } });
  run(s, 20);
  assert.equal(s.world.vars.touched, undefined);
  run(s, 45);
  assert.equal(s.world.vars.touched, 'wall');
  close(s.world.get('arm/tip').worldPos, [1, 1, 0]);
});
test('a rig reaches for a target and looks at one', () => {
  const s = armed({ animator: {}, rig: { reach: { hand: 'goal' } } }, { entities: { goal: { pos: [0.5, 1.2, 0.4] }, far: { pos: [0, 9, 0] } } }), e = s.world.get('arm');
  run(s, 1);
  close(e.bone('hand'), [0.5, 1.2, 0.4], 0.01);
  e.rig.reach = { hand: 'far' };
  close(e.bone('hand'), [0, 2, 0], 0.02);
  const f = sim({ man: { mesh: 'man', rig: { look: { head: [5, 0.7, 0] }, pose: { arm_l: [-90, 0, 0] } } } }, { meshes: { man: { figure: {} } } }), man = f.world.get('man'), p = poseRig(f.world, man);
  assert.ok(p.m[p.rig.index.hand_l][14] > 0.4, 'the pose lifts the arm forward');
  const plain = poseRig(f.world, Object.assign(man, { rig: undefined }));
  assert.notDeepEqual(p.q[p.rig.index.head], plain.q[plain.rig.index.head]);
});
test('a rewound skeleton is exactly where it was, attached colliders included', () => {
  const make = () => armed({ animator: { play: 'bend', fade: 0.3 }, children: { tip: { attach: 'hand', body: { kind: 'kinematic', shape: 'sphere', size: 0.4 } } } }, { entities: { ball: { mesh: 'sphere', body: 'dynamic', pos: [1.6, 0.6, 0] } } });
  const s = make();
  run(s, 30);
  const saved = s.world.snapshot(), place = s.world.get('arm').bone('hand');
  run(s, 40);
  const end = s.world.hash();
  s.world.restore(saved);
  assert.deepEqual(s.world.get('arm').bone('hand'), place);
  run(s, 40);
  assert.equal(s.world.hash(), end);
});
test('a figure stands at its height and has every built-in move', () => {
  const m = buildMesh({ figure: { height: 1.8 } }), { lo, hi } = meshBounds(m);
  assert.ok(near(hi[1] - lo[1], 1.8, 0.03) && near(hi[1] + lo[1], 0, 0.03), `${lo} to ${hi}`);
  assert.deepEqual(m.rig.names.sort(), [...FIGURE_BONES].sort());
  assert.ok(volume(m) > 0.03 && m.indices.length / 3 < 9000);
  for (const name of ['idle', 'walk', 'run', 'jump', 'fall', 'wave', 'punch']) assert.ok(CLIPS[name], name);
  const s = sim({ man: { mesh: 'man', animator: 'walk' } }, { meshes: { man: { figure: {} } } }), e = s.world.get('man');
  run(s, 15);
  const a = e.bone('foot_l')[2];
  run(s, 30);
  assert.ok(Math.abs(e.bone('foot_l')[2] - a) > 0.2, 'the feet stride');
  assert.deepEqual(errorsIn(run(s, 60)), []);
});
test('skeleton mistakes are explained', () => {
  const messages = (entities, extra) => checkProject(bundle(entities, extra)).errors.map((e) => `${e.path}: ${e.msg}`).join('\n');
  assert.match(messages({ a: { mesh: 'arm', children: { s: { attach: 'hnad' } } } }, { meshes: { arm: ARM } }), /no bone called "hnad"[\s\S]*hand/);
  assert.match(messages({ a: { mesh: 'box', children: { s: { attach: 'hand' } } } }), /has no bones/);
  assert.match(messages({}, { meshes: { arm: { ...ARM, bones: { a: { parent: 'b', at: [0, 0, 0] }, b: { parent: 'a', at: [0, 0, 0] } } } } }), /inside each other|leads back/);
  assert.match(messages({}, { meshes: { arm: { ...ARM, bones: { upper: { parent: 'nope', at: [0, 0, 0] } } } } }), /no bone called "nope"/);
  assert.match(messages({}, { meshes: { arm: ARM }, clips: { c: { length: 1, tracks: { 'bone:elbow.rot': [[0, [0, 0, 0]]] } } } }), /no mesh has a bone called "elbow"/);
  assert.match(messages({}, { meshes: { arm: ARM }, clips: { c: { length: 1, tracks: { 'bone:hand.color': [[0, 1]] } } } }), /rot, pos, scale or q/);
  assert.match(messages({}, { meshes: { man: { figure: { heigth: 2 } } } }), /heigth[\s\S]*height/);
});
test('the software renderer draws the bent skeleton, not the rest pose', () => {
  const s = armed(), see = () => {
    const r = renderSoft(s.bundle, buildFrame(s.world, { size: [80, 80], view: { pos: [0.5, 0.5, 9], look: [0.5, 0.5, 0], ortho: 2 } }), {});
    return new Set(r.ids.reduce((rows, id, i) => (id ? [...rows, Math.floor(i / 80)] : rows), [])).size;
  };
  const straight = see();
  run(s, 60);
  assert.ok(see() > straight * 3, 'the bent arm is taller in the picture');
});
