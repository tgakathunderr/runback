import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject } from './tmp.js';
import { Project } from '../src/node/project.js';
import { History } from '../src/node/history.js';
import { proveChanges } from '../src/node/prove.js';
import { writeFiles } from '../src/node/files.js';
import { pretty } from '../src/core/project.js';
import { makeHost } from '../src/node/host.js';
import { encodePng } from '../src/node/png.js';

const MAIN = 'scenes/main.json';
const open = (t) => { const root = tempProject(t), file = path.join(root, MAIN); return { root, file, p: new Project(root), json: () => JSON.parse(fs.readFileSync(file, 'utf8')) }; };
/** Someone else saves the scene, as another program would. */
const meddle = (file, change) => { const x = JSON.parse(fs.readFileSync(file, 'utf8')); change(x); fs.writeFileSync(file, JSON.stringify(x)); };

test('text keeps its brackets and spaces when a file is written', () => {
  const x = { a: 'Score [ {n} ] { x }', 'b { c': ['[ ]', { d: '{ }' }], e: [], f: {}, g: [[1, 2], [3, null]], h: 'line\n  two "q"', long: Array.from({ length: 30 }, (_, i) => ({ i, t: `[ ${i} ]` })) };
  assert.deepEqual(JSON.parse(pretty(x)), x);
  assert.equal(pretty({ a: [1, 2], b: { c: 'x' } }), '{\n  "a": [1, 2],\n  "b": {"c": "x"}\n}');
  assert.equal(pretty([undefined, { a: undefined, b: 1 }]), '[null, {"b": 1}]');
});
test('what another program saves while an edit is being checked is kept', (t) => {
  const { p, file, json } = open(t);
  let saves = 0;
  p.edit([{ file: MAIN, set: { 'vars.mine': 1 } }], undefined, () => { if (!saves++) meddle(file, (x) => { x.vars = { ...x.vars, theirs: 2 }; }); });
  assert.equal(json().vars.mine, 1); assert.equal(json().vars.theirs, 2); assert.equal(saves, 2, 'the edit was checked again with their change');
});
test('an edit gives up, writing nothing, when the file never stops changing', (t) => {
  const { p, file, json } = open(t);
  let n = 0;
  assert.throws(() => p.edit([{ file: MAIN, set: { 'vars.mine': 1 } }], undefined, () => meddle(file, (x) => { x.vars = { ...x.vars, theirs: ++n }; })), /scenes\/main\.json is being changed by another program/);
  assert.equal(json().vars.mine, undefined); assert.equal(json().vars.theirs, n);
});
test('undo never wipes out what another program saved, not even while it is being checked', (t) => {
  const { p, file, json } = open(t), h = new History(p);
  h.edit([{ file: MAIN, set: { 'vars.mine': 1 } }]);
  const { proof } = h;
  h.proof = (files) => { const prove = proof.call(h, files); return (b) => { prove(b); meddle(file, (x) => { x.vars.theirs = 2; }); }; };
  assert.throws(() => h.undo(), /scenes\/main\.json is being changed by another program/);
  assert.equal(json().vars.mine, 1); assert.equal(json().vars.theirs, 2);
  h.proof = proof;
  assert.throws(() => h.undo(), /has changed since/);
});
test('undo brings back what the file held when the edit was written, also after a repeat', (t) => {
  const { p, file, json } = open(t), h = new History(p), { proof } = h;
  let once = false;
  h.proof = (files) => { const prove = proof.call(h, files); return (b) => { prove(b); if (!once) { once = true; meddle(file, (x) => { x.vars = { theirs: 2 }; }); } }; };
  h.edit([{ file: MAIN, set: { 'vars.mine': 1 } }]);
  assert.deepEqual(json().vars, { theirs: 2, mine: 1 });
  h.undo();
  assert.deepEqual(json().vars, { theirs: 2 });
});
test('changes that make no sense are refused with a reason', (t) => {
  const { p, file } = open(t), before = fs.readFileSync(file, 'utf8');
  for (const set of [null, [], 'x', 5]) assert.throws(() => p.edit([{ file: MAIN, set }]), /"set" is a table of paths and values, such as/);
  for (const c of [{ find: 5, replace: 'x' }, { find: 'a', replace: 5 }]) assert.throws(() => p.edit([{ file: MAIN, ...c }]), /"find" and "replace" are text/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});
test('values nested without end are refused at once', (t) => {
  const { p, root } = open(t), deep = (n) => JSON.parse('{"a":'.repeat(n) + '1' + '}'.repeat(n)), from = performance.now();
  assert.throws(() => p.edit([{ file: MAIN, set: { 'vars.x': deep(3000) } }]), /scenes\/main\.json: values are nested more than 60 deep/);
  assert.throws(() => p.edit([{ file: 'scenes/b.json', json: deep(100000) }]), /nested more than 60 deep/);
  assert.throws(() => p.edit([{ file: 'scenes/b.json', text: JSON.stringify(deep(200)) }]), /nested more than 60 deep/);
  assert.ok(performance.now() - from < 2000);
  p.edit([{ file: MAIN, set: { 'vars.x': deep(20) } }]);
  assert.equal(fs.existsSync(path.join(root, 'scenes/b.json')), false);
});
test('an edit never writes a file too big to be read again', (t) => {
  const { p, root } = open(t);
  assert.throws(() => p.edit([{ file: 'scripts/big.js', text: `// ${'x'.repeat(17 * 1024 * 1024)}` }]), /scripts\/big\.js would be over 16 MB/);
  assert.equal(fs.existsSync(path.join(root, 'scripts/big.js')), false);
});
test('names that Windows keeps for devices are refused', (t) => {
  const { p } = open(t);
  for (const n of ['con', 'NUL', 'Aux', 'prn', 'COM1', 'lpt9']) assert.throws(() => p.edit([{ file: `scenes/${n}.json`, json: { entities: {} } }]), /Windows keeps that name for itself/, n);
  p.edit([{ file: 'scenes/console.json', json: { entities: {} } }]);
});
test('every scene an edit touches is started, however its name is written', (t) => {
  const { p } = open(t);
  p.edit([{ file: 'scripts/bad.js', text: "export function start() { while (true); }" }]);
  const bundle = { ...p.bundle, scenes: { ...p.bundle.scenes, side: { entities: { a: { script: 'bad' } } } } };
  for (const f of ['scenes/side.json', '.\\scenes\\side.json']) assert.throws(() => proveChanges(p, bundle, [f], makeHost()), /took too long|too long|never/, f);
});
test('a file that can not be written is named without telling where the project is', (t) => {
  const { root } = open(t);
  fs.mkdirSync(path.join(root, 'scenes/dir.json'));
  assert.throws(() => writeFiles(root, [['scenes/dir.json', '{}']]), (e) => /because scenes\/dir\.json couldn't be written \([A-Z]+\)/.test(e.message) && !e.message.includes(path.basename(root)));
});
test('after an edit only the files that changed are read again', (t) => {
  const { p, root, file } = open(t), read = [], real = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (f, ...a) => { read.push(path.relative(root, String(f)).replaceAll('\\', '/')); return real(f, ...a); });
  p.edit([{ file: 'sounds/hum.json', json: { wave: 'sine' } }]);
  assert.deepEqual([...new Set(read)], ['sounds/hum.json']);
  read.length = 0; meddle(file, (x) => { x.vars = { theirs: 2 }; }); assert.equal(p.refresh(), true); assert.ok(!read.includes('sounds/hum.json'));
  assert.equal(p.bundle.scenes.main.vars.theirs, 2); assert.deepEqual(p.bundle, new Project(root).bundle);
  fs.rmSync(path.join(root, 'sounds/hum.json')); assert.equal(p.refresh(), true); assert.equal(p.texts.has('sounds/hum.json'), false);
});
test('an edit does not decode images again that stayed the same', (t) => {
  const { p, root } = open(t), dot = (r) => encodePng({ w: 1, h: 1, data: new Uint8ClampedArray([r, 0, 0, 255]) }), pixels = () => p.bundle.sprites.dot.decoded.data;
  fs.mkdirSync(path.join(root, 'sprites'), { recursive: true }); fs.writeFileSync(path.join(root, 'sprites/dot.png'), dot(200)); p.refresh();
  const first = pixels(); assert.equal(first[0], 200);
  p.edit([{ file: MAIN, set: { 'vars.mine': 1 } }]); assert.equal(pixels(), first);
  fs.writeFileSync(path.join(root, 'sprites/dot.png'), Buffer.concat([dot(90), Buffer.alloc(1)])); p.refresh(); assert.equal(pixels()[0], 90);
});
test('off takes away what a prefab brings, and says so when a removal finds nothing', (t) => {
  const p = new Project(tempProject(t));
  p.edit([{ file: 'prefabs/guard.json', json: { mesh: 'box', light: {}, children: { hat: { mesh: 'cone' }, arm: { mesh: 'box', children: { hand: { mesh: 'sphere' } } } } } }, { file: 'scenes/main.json', set: { 'entities.guard': { prefab: 'guard' } } }]);
  assert.throws(() => p.edit([{ file: 'scenes/main.json', set: { 'entities.guard.light': null } }]), /"off": \["entities\.guard\.light"\]/);
  p.edit([{ file: 'scenes/main.json', off: ['entities.guard.light', 'entities.guard.children.arm.children.hand', 'entities.guard.children.hat'] }]);
  assert.deepEqual(p.bundle.scenes.main.entities.guard, { prefab: 'guard', light: null, children: { arm: { children: { hand: null } }, hat: null } });
  for (const off of ['entities.guard.light', [], [3]]) assert.throws(() => p.edit([{ file: 'scenes/main.json', off }]), /"off" is a list of paths/);
  assert.throws(() => p.edit([{ file: 'scripts/x.js', off: ['a'] }]), /"off" only works on JSON files/);
});
