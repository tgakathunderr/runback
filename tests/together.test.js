import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, bundle } from './helpers.js';
import { tempProject } from './tmp.js';
import { v } from '../src/core/math.js';
import { Project } from '../src/node/project.js';
import { buildFrame } from '../src/render/frame.js';
import { toggled, outermost, unrelated, likewise, orbited, boxedIn, copiesOf, sameEntry, once, isWhole } from '../src/web/together.js';
import { sourceOf, withoutChange } from '../src/web/source.js';

const near = (a, b, e = 1e-6) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < e, `${a} is not ${b}`));

test('choosing one more adds it, and choosing it again takes it out', () => {
  assert.deepEqual(toggled([], 'a'), ['a']); assert.deepEqual(toggled(['a', 'b'], 'c'), ['a', 'b', 'c']); assert.deepEqual(toggled(['a', 'b', 'c'], 'b'), ['a', 'c']);
  assert.deepEqual(toggled(['a', 'car'], 'car/wheel'), ['a', 'car', 'car/wheel']);
});
test('what moves along with something else that is chosen is not moved twice', () => {
  const w = sim({ car: { mesh: 'box', children: { wheel: { mesh: 'sphere', children: { cap: { mesh: 'box' } } } } }, flag: { mesh: 'box', parent: 'car' }, rock: { mesh: 'box' } }).world, all = ['car', 'car/wheel/cap', 'flag', 'rock'].map((n) => w.get(n));
  assert.deepEqual(unrelated(all).map((e) => e.name), ['car', 'rock']); assert.deepEqual(outermost(all).map((e) => e.name), ['car', 'flag', 'rock'], 'an entry of its own still has to be removed or copied');
});
test('a change of one number leaves the other numbers of the others alone', () => {
  assert.deepEqual(likewise([1, 2, 3], [1, 5, 3], [7, 8, 9]), [7, 5, 9]); assert.deepEqual(likewise([1, 2, 3], [4, 5, 6], [7, 8, 9]), [4, 5, 6]);
  assert.equal(likewise('#fff', '#000', '#123'), '#000'); assert.equal(likewise([1, 2, 3], null, [7, 8, 9]), null); assert.equal(likewise(1, 2, 5), 2); assert.deepEqual(likewise(['a'], ['b'], ['c']), ['b'], 'only for numbers');
  assert.deepEqual(likewise([1, 1, 1], [1, 2, 1], undefined), [1, 2, 1], 'nothing of its own to keep');
});
test('things that are turned together keep their formation', () => {
  near(orbited([1, 0, 0], [3, 2, 0], [0, 0, 1], 90), [-1, 2, 0]); near(orbited([1, 0, 0], [1, 0, 0], [0, 0, 1], 90), [1, 0, 0]);
});
test('a frame drawn over the picture holds what lies in it whole', () => {
  const f = buildFrame(sim({ a: { mesh: 'box' } }).world, { size: [800, 450], view: { pos: [0, 0, 9], look: [0, 0, 0] } }), at = (x, r = 0.5) => ({ lo: [x - r, -r, -r], hi: [x + r, r, r] });
  assert.deepEqual([boxedIn(f, [0.3, 0.2], [0.7, 0.8], at(0)), boxedIn(f, [0.7, 0.8], [0.3, 0.2], at(0)), boxedIn(f, [0.3, 0.2], [0.7, 0.8], at(5)), boxedIn(f, [0.3, 0.2], [0.7, 0.8], at(0, 30)), boxedIn(f, [0, 0], [1, 1], { lo: [-1, -1, 12], hi: [1, 1, 14] })], [true, true, false, false, false]);
});
test('several things are removed in one change, also parts that a prefab brings', (t) => {
  const p = new Project(tempProject(t)), read = () => p.bundle.scenes.many.entities, src = (n) => sourceOf(p.bundle, 'many', { name: n, home: '' });
  p.edit([{ file: 'prefabs/pal.json', json: { mesh: 'box', children: { hat: { mesh: 'cone' }, nose: { mesh: 'sphere' }, ear: { mesh: 'box' } } } }, { file: 'scenes/many.json', json: { entities: { a: { mesh: 'box' }, b: { mesh: 'box' }, c: { prefab: 'pal', children: { own: { mesh: 'box' }, tail: { mesh: 'box' } } } } } }]);
  p.edit(['a', 'c/hat', 'c/own', 'c/nose'].map((n) => withoutChange(src(n)))); assert.deepEqual(Object.keys(read()), ['b', 'c']); assert.deepEqual(read().c.children, { tail: { mesh: 'box' }, hat: null, nose: null });
});
test('copies get free names, move aside and belong to each other', (t) => {
  const p = new Project(tempProject(t)); p.edit([{ file: 'scenes/many.json', json: { entities: { post: { mesh: 'box', pos: [1, 0, 0] }, post_2: { mesh: 'box' }, lamp: { light: { kind: 'point' }, parent: 'post' }, rope: { mesh: 'box', body: {}, joint: { to: 'post' } }, other: { mesh: 'box', parent: 'post' }, sign: { ui: { text: 'Hi', follow: 'post' } } } } }]);
  const world = sim(p.bundle.scenes.many.entities).world, { changes, names } = copiesOf(p.bundle, ['post', 'lamp', 'rope', 'sign'].map((n) => ({ e: world.get(n), src: sourceOf(p.bundle, 'many', { name: n, home: '' }) })), { by: [2, 0, 0], flat: false });
  assert.deepEqual(names, ['post_3', 'lamp_2', 'rope_2', 'sign_2']); p.edit(changes); const now = p.bundle.scenes.many.entities;
  assert.deepEqual([now.post_3.pos, now.lamp_2.parent, now.lamp_2.pos, now.rope_2.joint.to, now.rope_2.pos, now.sign_2.ui.follow, now.sign_2.pos], [[3, 0, 0], 'post_3', undefined, 'post_3', [2, 0, 0], 'post_3', undefined], 'a copy that hangs on another copy moves with it');
  assert.equal(now.other.parent, 'post');
});
test('two things that are written down in one place are changed once', () => {
  const b = bundle({ m: { tilemap: { rows: ['gg'], legend: { g: { prefab: 'pal' } } } } }, { prefabs: { pal: { mesh: 'box' } } }); assert.ok(b);
  assert.ok(sameEntry({ file: 'prefabs/pal.json', path: [] }, { file: 'prefabs/pal.json', path: [] })); assert.ok(!sameEntry({ file: 'a', path: ['x'] }, { file: 'a', path: ['y'] })); assert.ok(v);
});
