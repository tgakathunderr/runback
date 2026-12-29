import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sim, bundle, FLAT } from './helpers.js';
import { tempProject } from './tmp.js';
import { v, quat } from '../src/core/math.js';
import { Project } from '../src/node/project.js';
import { startStudio } from '../src/node/studio.js';
import { History } from '../src/node/history.js';
import { buildFrame } from '../src/render/frame.js';
import { sourceOf, prefabOf, fieldChange, withoutChange, freshName, mentions, newThings } from '../src/web/source.js';
import { groupsOf, sceneGroups, showValue, readValue, tidy, hexOf } from '../src/web/panel.js';
import { eyeRay, toScreen, alongAxis, onPlane, snapped, turnOf, handlesOf, holderOf, localMove, localTurn, tileAt, painted, boxHit, boxLines, inPicture } from '../src/web/gizmo.js';

const near = (a, b, e = 1e-6) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < e, `${a} is not ${b}`));
const ask = async (url, token, body) => { const r = await fetch(url, { method: 'POST', headers: token ? { 'x-runback': token } : {}, body: JSON.stringify(body) }); return { code: r.status, text: await r.text() }; };

test('what the short form of a prefab says stays when an instance adds to it', () => {
  const s = sim({ a: { prefab: 'wall', mesh: { color: '#ff0000' }, body: { friction: 0 } } }, { prefabs: { wall: { mesh: 'sphere', body: 'static' } } }), { mesh, body } = s.world.get('a');
  assert.deepEqual([mesh.shape, mesh.color, body.kind, body.friction], ['sphere', '#ff0000', 'static', 0]);
});
test('everything in a scene knows where it is written down', () => {
  const b = bundle({ a: { mesh: 'box', children: { hat: { mesh: 'cone' } } }, g: { prefab: 'guard' }, map: { tilemap: { rows: ['g'], legend: { g: { prefab: 'guard' } } } } }, { prefabs: { guard: { mesh: 'box', children: { eye: { mesh: 'sphere' } } } } }), w = sim(b.scenes.main.entities, { prefabs: b.prefabs }).world, at = (n) => sourceOf(b, 'main', w.get(n));
  assert.deepEqual([at('a').file, at('a').path], ['scenes/main.json', ['entities', 'a']]); assert.deepEqual(at('a/hat').path, ['entities', 'a', 'children', 'hat']);
  assert.equal(at('g/eye').raw, undefined); assert.match(at('guard_0_0').why, /tilemap|script/); assert.deepEqual(prefabOf(b, w.get('guard_0_0')).path, []);
  assert.deepEqual([prefabOf(b, w.get('g/eye')).file, prefabOf(b, w.get('g/eye')).path], ['prefabs/guard.json', ['children', 'eye']]); assert.equal(prefabOf(b, w.get('a')), null);
});
test('things in an area are changed in the scene that lies there', () => {
  const b = bundle({ hero: { character: {} } }, {}), scenes = { ...b.scenes, main: { ...b.scenes.main, areas: { east: { scene: 'yard', pos: [40, 0, 0] } } }, yard: { entities: { crate: { mesh: 'box', pos: [1, 0, 0] } } } };
  const s = sourceOf({ ...b, scenes }, 'main', { name: 'east/crate', home: 'east', up: 0 }); assert.deepEqual([s.file, s.path, s.base], ['scenes/yard.json', ['entities', 'crate'], [40, 0, 0]]);
});
test('changing a field keeps the rest of a component, however it was written', (t) => {
  const root = tempProject(t), p = new Project(root); p.edit([{ file: 'scenes/arr.json', json: { entities: { a: { mesh: 'sphere' }, b: { mesh: { shape: 'cone', color: '#123456' } }, c: { prefab: 'pal' } } } }, { file: 'prefabs/pal.json', json: { mesh: 'box', body: 'static', children: { hat: { mesh: 'cone' } } } }]);
  const src = (n, up) => sourceOf(p.bundle, 'arr', { name: n, home: '', up }), read = () => p.bundle.scenes.arr.entities;
  p.edit([fieldChange(src('a'), 'mesh', 'color', '#ff0000')]); assert.deepEqual(read().a.mesh, { shape: 'sphere', color: '#ff0000' });
  p.edit([fieldChange(src('b'), 'mesh', 'rough', 0.2)]); assert.deepEqual(read().b.mesh, { shape: 'cone', color: '#123456', rough: 0.2 });
  p.edit([withoutChange(src('b'), 'mesh')]); assert.deepEqual(read().b, {});
  p.edit([withoutChange(src('c'), 'body')]); assert.deepEqual(read().c, { prefab: 'pal', body: null }, 'what a prefab brings has to be taken away in writing');
  p.edit([withoutChange(src('c/hat', 1))]); assert.deepEqual(read().c.children, { hat: null });
  p.edit([{ file: 'scenes/arr.json', set: { 'entities.a.children': { own: { prefab: 'pal' } } } }]); p.edit([withoutChange(src('a/own', 1))]); assert.deepEqual(read().a.children, {}, 'its own entry simply goes');
  p.edit([withoutChange(src('a'))]); assert.equal(read().a, undefined);
  assert.equal(fieldChange(src('c'), 'mesh', 'color', null), null); p.edit([fieldChange(src('c'), 'mesh', 'color', '#00ff00')]); p.edit([fieldChange(src('c'), 'mesh', 'color', null)]); assert.deepEqual(read().c.mesh, {});
  p.edit([{ file: 'prefabs/chief.json', json: { prefab: 'pal' } }]); const chief = prefabOf(p.bundle, { name: 'x', from: 'chief' }); p.edit([withoutChange(chief, 'mesh')]); assert.deepEqual(p.bundle.prefabs.chief, { prefab: 'pal', mesh: null });
});
test('new things get free names, and mentions of a name are found', () => {
  assert.equal(freshName({ box: {}, box_2: {} }, 'box_2'), 'box_3'); assert.equal(freshName({}, 'crate'), 'crate');
  const b = bundle({ hero: {}, cam: { camera: { follow: 'hero' } } }, { scripts: { x: 'w.get("hero")', y: '// heroic' } }); assert.deepEqual(mentions(b, 'hero').sort(), ['scenes/main.json', 'scripts/x.js']); assert.deepEqual(mentions(b, 'cam'), []);
  for (const settings of [{}, FLAT]) { const all = newThings(bundle({}, { settings, prefabs: { guard: {} }, sprites: { coin: { rows: ['r'], palette: { r: '#f00' } } }, meshes: { tree: { parts: [{}] } } }), settings.mode === '2d'); assert.ok(all.some((x) => x.name === 'guard') && all.length > 4); sim(Object.fromEntries(all.map((x) => [x.name, x.def])), { settings, prefabs: { guard: {} }, sprites: { coin: { rows: ['r'], palette: { r: '#f00' } } }, meshes: { tree: { parts: [{}] } } }); }
});
test('handles follow the pointer in every kind of picture', () => {
  for (const view of [{ pos: [4, 5, 9], look: [0, 1, 0] }, { pos: [4, 5, 9], look: [0, 1, 0], ortho: 6 }]) {
    const f = buildFrame(sim({ a: { mesh: 'box' } }).world, { size: [800, 450], view }), P = [1, 2, -1], [x, y] = toScreen(f, P), ray = eyeRay(f, x, y), k = v.dot(v.sub(P, ray.from), ray.dir);
    near(v.add(ray.from, v.scale(ray.dir, k)), P, 1e-4); const moved = eyeRay(f, ...toScreen(f, [3.5, 2, -1]));
    assert.ok(Math.abs(alongAxis(moved, P, [1, 0, 0]) - alongAxis(ray, P, [1, 0, 0]) - 2.5) < 1e-4); near(onPlane(moved, P, [0, 1, 0]), [3.5, 2, -1], 1e-4);
    const all = handlesOf(f, P, 'move', false); assert.deepEqual(all.map((h) => h.axis), ['x', 'y', 'z']); assert.ok(all.every((h) => h.points.length === 2));
    assert.ok(handlesOf(f, P, 'turn', false).every((h) => h.points.length > 20)); assert.deepEqual(handlesOf(f, P, 'turn', true).map((h) => h.axis), ['z']);
  }
  const f = buildFrame(sim({ a: { mesh: 'box' } }).world, { size: [800, 450], view: { pos: [0, 0, 9], look: [0, 0, 0] } }); assert.equal(toScreen(f, [0, 0, 20]), null, 'behind the camera');
  const [a, b] = [[1, 0, 0], [0, 1, 0]].map((p) => toScreen(f, p)); assert.ok(Math.abs(turnOf(f, [0, 0, 0], [0, 0, 1], a, b) - 90) < 0.01, 'a quarter turn'); assert.ok(Math.abs(turnOf(f, [0, 0, 0], [0, 0, -1], a, b) + 90) < 0.01);
  assert.equal(alongAxis({ from: [0, 0, 5], dir: [0, 0, -1] }, [0, 0, 0], [0, 0, 1]), null, 'an axis that points at the eye can\'t be followed');
  assert.deepEqual([snapped(1.13, 0.25), snapped(1.13, 0), snapped(0.1 + 0.2, 0.1), snapped(-0.01, 0.5)], [1.25, 1.13, 0.3, 0]);
});
test('things that hang on others are moved and turned as they see it', () => {
  const w = sim({ a: { pos: [5, 0, 0], rot: [0, 90, 0], scale: 2, children: { hat: { mesh: 'box', pos: [0, 1, 0], rot: [0, 30, 0] } } } }).world, hat = w.get('a/hat'), h = holderOf(w, hat), at = hat.worldPos;
  hat.pos = v.add(hat.pos, localMove(h, [1, 2, 3])); near(hat.worldPos, v.add(at, [1, 2, 3])); const f = hat.forward, q0 = w.xform(hat).q;
  hat.q = localTurn(h, hat.q, [1, 0, 0], 90); near(w.xform(hat).q.map(Math.abs), quat.norm(quat.mul(quat.axis([1, 0, 0], Math.PI / 2), q0)).map(Math.abs)); assert.notDeepEqual(hat.forward, f);
});
test('a map is painted square by square and grows where there is room', () => {
  const rows = ['..', '##'], xy = { rows, tile: 2, plane: 'xy' };
  assert.deepEqual([tileAt(xy, [0.5, 0.5, 0]), tileAt(xy, [3.9, 2.1, 0]), tileAt(xy, [1, 5, 0]), tileAt({ ...xy, plane: 'xz' }, [1, 0, 3])], [[0, 1], [1, 0], [0, -1], [0, 1]]);
  assert.deepEqual(painted(rows, [1, 0], 'x', 'xy'), ['.x', '##']); assert.deepEqual(painted(rows, [3, -1], 'x', 'xy'), ['...x', '..', '##']); assert.deepEqual(painted(rows, [0, 2], 'x', 'xz'), ['..', '##', 'x.']);
  for (const [at, plane] of [[[-1, 0], 'xy'], [[0, 2], 'xy'], [[0, -1], 'xz'], [[99, 0], 'xy']]) assert.equal(painted(rows, at, 'x', plane), rows); assert.deepEqual(rows, ['..', '##']);
});
test('a box is met on the side the ray comes from', () => {
  const b = { lo: [-1, 0, -1], hi: [1, 2, 1] }, hit = (from, dir) => boxHit({ from, dir }, b); assert.deepEqual(hit([0, 5, 0], [0, -1, 0]), { t: 3, axis: 1, side: 1 }); assert.deepEqual(hit([-4, 1, 0], [1, 0, 0]), { t: 3, axis: 0, side: -1 });
  const f = buildFrame(sim({ a: { mesh: 'box' } }).world, { size: [800, 450], view: { pos: [0, 0, 9], look: [0, 0, 0] } }), seen = (x, y, z, r) => inPicture(f, { lo: [x - r, y - r, z - r], hi: [x + r, y + r, z + r] });
  assert.deepEqual([seen(0, 0, 0, 1), seen(30, 0, 0, 1), seen(30, 0, 0, 29), seen(0, 0, 20, 1), seen(0, 0, 9, 4)], [true, false, true, false, true]);
  assert.equal(hit([5, 5, 0], [0, -1, 0]), null); assert.equal(hit([0, 5, 0], [0, 1, 0]), null); assert.equal(boxLines(buildFrame(sim({ a: { mesh: 'box' } }).world, { size: [800, 450] }), b).length, 12);
});
test('changes by hand can be taken back and made again, but not over the work of others', (t) => {
  const root = tempProject(t), p = new Project(root), h = new History(p), file = path.join(root, 'scenes', 'main.json'), before = fs.readFileSync(file, 'utf8');
  assert.throws(() => h.undo(), /nothing to undo/);
  h.edit([{ file: 'scenes/main.json', set: { 'settings.ambient': 0.123 } }]); const after = fs.readFileSync(file, 'utf8'); assert.match(after, /0\.123/);
  h.undo(); assert.equal(fs.readFileSync(file, 'utf8'), before); h.redo(); assert.equal(fs.readFileSync(file, 'utf8'), after); assert.throws(() => h.redo(), /nothing to redo/);
  h.edit([{ file: 'scenes/extra.json', set: { entities: {} } }]); h.undo(); assert.ok(!fs.existsSync(path.join(root, 'scenes', 'extra.json')));
  let now = 0; const quick = new History(p, () => now), nudge = (x) => { now += 100; quick.edit([{ file: 'scenes/main.json', set: { 'settings.ambient': x } }], { together: true }); }; h.undo(); [0.2, 0.3, 0.4].forEach(nudge); quick.undo(); assert.equal(fs.readFileSync(file, 'utf8'), before, 'steps of a held key count as one'); nudge(0.2); now += 5000; nudge(0.3); quick.undo(); assert.match(fs.readFileSync(file, 'utf8'), /0\.2/); quick.undo(); h.redo();
  new Project(root).edit([{ file: 'scenes/main.json', set: { 'settings.ambient': 0.5 } }]); assert.throws(() => h.undo(), /has changed since/); assert.match(fs.readFileSync(file, 'utf8'), /0\.5/);
});
test('an edit by hand that would leave a script running for ever is refused', (t) => {
  const root = tempProject(t), p = new Project(root); p.edit([{ file: 'scripts/spin.js', text: 'export function start(me) { while (me.props.on) {} }' }]); const before = p.read('scenes/main.json');
  assert.throws(() => new History(p).edit([{ file: 'scenes/main.json', set: { 'entities.trap': { script: { use: 'spin', on: true } } } }]), /never ends/); assert.equal(p.read('scenes/main.json'), before);
});
test('the studio takes changes to scenes and prefabs, and nothing else', async (t) => {
  const root = tempProject(t), s = await startStudio(root, { port: 0 }); t.after(() => s.close());
  const token = /name="runback" content="([^"]+)"/.exec(await (await fetch(s.url)).text())[1], edit = (changes, k = token) => ask(`${s.url}api/edit`, k, { changes }), change = { file: 'scenes/main.json', set: { 'settings.ambient': 0.2 } };
  assert.equal((await edit([change], '')).code, 403); const good = await edit([change]); assert.equal(good.code, 200); assert.deepEqual(JSON.parse(good.text).files, ['scenes/main.json']);
  for (const bad of [[{ file: 'scripts/x.js', text: 'export const on = {}' }], [{ file: 'scenes/main.json', delete: true }], [{ file: 'runback.json', set: { name: 'x' } }], [{ file: '../x.json', set: { a: 1 } }], [{ file: 'scenes/../runback.json', set: { name: 'x' } }], [{ file: 'scenes/main.json', set: { 'settings.ambient': 'dark' } }], [], null, [null]]) assert.equal((await edit(bad)).code, 400, JSON.stringify(bad));
  assert.equal((await ask(`${s.url}api/undo`, token, {})).code, 200); assert.equal((await ask(`${s.url}api/undo`, token, {})).code, 400); assert.equal((await ask(`${s.url}api/redo`, token, {})).code, 200); assert.equal((await ask(`${s.url}api/undo`, '', {})).code, 403);
});
test('the panel shows every field with where its value comes from', () => {
  const b = bundle({ g: { prefab: 'guard', pos: [1, 2, 3], mesh: { color: 'red' } } }, { prefabs: { guard: { mesh: 'sphere', body: { mass: 3 }, tags: 'foe tall', rot: 20 } } }), src = sourceOf(b, 'main', { name: 'g', home: '', up: 0 }), { groups, more } = groupsOf(src);
  assert.deepEqual(groups.map((g) => g.key), ['', 'mesh', 'body']); assert.ok(more.includes('light') && !more.includes('mesh') && !more.includes('character'));
  const row = (g, k) => { const { value, own, set } = groups.find((x) => x.key === g).rows.find((r) => r.key === k); return [value, own, set]; };
  assert.deepEqual([row('', 'pos'), row('', 'rot'), row('', 'scale'), row('', 'tags')], [[[1, 2, 3], true, true], [[0, 0, 20], false, true], [[1, 1, 1], false, true], [['foe', 'tall'], false, true]]);
  assert.deepEqual([row('mesh', 'shape'), row('mesh', 'color'), row('mesh', 'rough'), row('body', 'mass')], [['sphere', false, true], ['red', true, true], [0.75, false, false], [3, false, true]]);
  assert.ok(!groupsOf(src, { nested: true }).groups[0].rows.some((r) => r.key === 'parent')); const s = sceneGroups({ settings: { ambient: 0.1 }, entities: {} }); assert.deepEqual(s[0].rows.find((r) => r.key === 'ambient').value, 0.1); assert.equal(s[1].rows[0].set, false);
});
test('what is typed into a field becomes the value it means', () => {
  const read = (t, text, was) => readValue({ t }, text, was);
  assert.deepEqual([read('num', '1,5'), read('int', ' 3 '), read('num', ''), read('str', ' a b '), read('many', 'a, b c'), read('ref', 'hero'), read('ref', '[1, 2, 3]'), read('any', 'score'), read('any', '["a"]'), read('obj', '{"a": 1}')], [1.5, 3, null, ' a b ', ['a', 'b', 'c'], 'hero', [1, 2, 3], 'score', ['a'], { a: 1 }]);
  assert.deepEqual([read('list', '..\n##\n', ['x']), read('list', '[[0, 0]]', ['x']), read('list', '[1]', [])], [['..', '##'], [[0, 0]], [1]]);
  assert.throws(() => read('num', 'two'), /isn't a number/); assert.throws(() => read('obj', '{a}'), /has to be JSON/); assert.throws(() => read('any', '{a'), /has to be JSON/);
  for (const [field, x] of [[{ t: 'list' }, ['..', '##']], [{ t: 'list' }, [[0, 1]]], [{ t: 'many' }, ['a', 'b']], [{ t: 'any' }, { a: [1] }], [{ t: 'str' }, 'a']]) assert.deepEqual(readValue(field, showValue(field, x), x), x); assert.equal(showValue({ t: 'any' }, null), '');
  assert.deepEqual([tidy('pos', [1.00004, 2, 0], true), tidy('pos', [1, 2, 3], true), tidy('rot', [0, 0, 45], true), tidy('rot', [0, -0, 45], false)], [[1, 2], [1, 2, 3], 45, [0, 0, 45]]); assert.deepEqual([hexOf('red'), hexOf('#08f'), hexOf('zzz')], ['#e5484d', '#0088ff', '#000000']);
});
