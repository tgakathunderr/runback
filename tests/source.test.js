import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, bundle } from './helpers.js';
import { sourceOf, fieldChange, copyOf, stillNamed } from '../src/web/source.js';

const thing = (name, more = {}) => ({ name, home: '', ...more });

test('what hangs on another thing of its area is not shifted by where the area lies', () => {
  const b = bundle({}, {}), scenes = { ...b.scenes, main: { entities: {}, areas: { h: { scene: 'house', pos: [100, 0, 0] } } }, house: { entities: { table: { mesh: 'box' }, cup: { mesh: 'box', parent: 'table', pos: [0, 1, 0] } } } };
  const base = (n) => sourceOf({ ...b, scenes }, 'main', thing(n, { home: 'h' })).base;
  assert.deepEqual(base('h/table'), [100, 0, 0]); assert.deepEqual(base('h/cup'), [0, 0, 0]);
});
test('a field of a component in its short form can be put back', () => {
  const b = bundle({ a: { mesh: 'sphere', body: 'static' }, b: { body: { kind: 'static', bounce: 0.5 } } }), src = (n) => sourceOf(b, 'main', thing(n));
  assert.deepEqual(fieldChange(src('a'), 'body', 'kind', null), { file: 'scenes/main.json', set: { 'entities.a.body': {} } });
  assert.deepEqual(fieldChange(src('b'), 'body', 'kind', null), { file: 'scenes/main.json', set: { 'entities.b.body.kind': null } });
  assert.equal(fieldChange(src('a'), 'body', 'bounce', null), null, 'nothing to put back');
});
test('a copy of a part has all that the part has, wherever that was written', () => {
  const lamp = { mesh: { shape: 'sphere' }, light: { power: 2 }, pos: [0, 2, 0] }, prefabs = { post: { mesh: 'box', children: { lamp } } };
  const b = bundle({ p: { prefab: 'post', children: { lamp: { pos: [1, 2, 0] }, own: { prefab: 'post', pos: [3, 0, 0] } } }, q: { prefab: 'post', mesh: { color: '#ff0000' } } }, { prefabs }), src = (n) => sourceOf(b, 'main', thing(n));
  assert.deepEqual(copyOf(src('p/lamp')), { ...lamp, pos: [1, 2, 0] });
  assert.deepEqual(copyOf(src('p/own')), { prefab: 'post', pos: [3, 0, 0] }, 'its own entry is copied as it is written');
  assert.deepEqual(copyOf(src('q')), { prefab: 'post', mesh: { color: '#ff0000' } });
  const twin = copyOf(src('p/lamp')); twin.light.power = 9; assert.equal(lamp.light.power, 2, 'the copy is its own');
  sim({ p: { prefab: 'post', children: { lamp_2: copyOf(src('p/lamp')) } } }, { prefabs });
});
test('files that speak of a thing are found, also when its scene lies in others as an area', () => {
  const b = bundle({}, { scripts: { near: 'w.get("table")', far: 'w.get("h/table").pos', other: 'w.get("chair")' } });
  const scenes = {
    main: { entities: { eye: { camera: { follow: 'h/table' } }, table: { mesh: 'box' } }, areas: { h: { scene: 'house' } } }, else: { entities: { table: {}, on: { parent: 'table' } } },
    house: { entities: { table: { mesh: 'box' }, cup: { parent: 'table' }, chair: {} } },
  };
  const all = { ...b, scenes }, src = (n, home) => sourceOf(all, 'main', thing(n, { home }));
  assert.deepEqual(stillNamed(all, src('h/table', 'h')).sort(), ['scenes/house.json', 'scenes/main.json', 'scripts/far.js', 'scripts/near.js']);
  assert.deepEqual(stillNamed(all, src('h/chair', 'h')), ['scripts/other.js']);
  assert.deepEqual(stillNamed(all, src('table', '')), ['scripts/near.js'], 'another scene speaks of its own things');
});
