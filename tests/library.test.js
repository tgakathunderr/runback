import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Library, usage } from '../src/node/library.js';
import { Project } from '../src/node/project.js';
import { Workspace } from '../src/node/workspace.js';
import { writeFiles } from '../src/node/files.js';
import { startStudio } from '../src/node/studio.js';
import { Sim } from '../src/index.js';
import { errorsIn, run } from './helpers.js';
import { tempDir } from './tmp.js';

const shelves = new Library(), SCENE = { entities: { cam: { pos: [0, 6, 12], camera: { look: [0, 1, 0] } } } };
/** A folder with an empty project in it, and more files if a test wants them. */
const empty = (t, more = {}) => {
  const root = tempDir(t);
  writeFiles(root, Object.entries({ 'runback.json': { name: 'Empty' }, 'scenes/main.json': SCENE, ...more }).map(([f, x]) => [f, JSON.stringify(x)]));
  return root;
};

test('every thing in the library exists and says what it is', () => {
  for (const i of shelves.items) { assert.ok(shelves.project.texts.has(i.file), i.id); assert.ok(i.about.length > 5, i.id); }
});

test('every thing in the library works alone in an empty project', (t) => {
  const project = new Project(empty(t));
  for (const i of shelves.items.filter((x) => x.dir !== 'sounds')) {
    const placed = i.dir === 'prefabs' ? [{ file: 'scenes/main.json', set: { 'entities.thing': { prefab: i.name } } }] : [];
    const { errors, warnings } = project.trial([...shelves.plan(project, [i.id]).changes, ...placed]);
    assert.deepEqual([...errors, ...(warnings || [])].map((e) => `${i.id}: ${e.path} ${e.msg}`), []);
  }
});

test('things are found by name, by words, and with a hint when misspelt', () => {
  assert.equal(shelves.get('oak').id, 'prefabs/oak');
  assert.ok(shelves.find('music calm').some((i) => i.name === 'music_calm'));
  assert.throws(() => shelves.get('oack'), /oak/);
  assert.match(usage(shelves.get('oak'), shelves.project.ready), /"prefab": "oak", "pos"/);
  assert.equal(usage(shelves.get('score'), shelves.project.ready), '"score": {"prefab": "score"}');
});

test('taking something copies what it needs and keeps files of the project', async (t) => {
  const root = empty(t, { 'sounds/coin.json': { wave: 'sine', freq: 200, time: 0.1 } }), ws = new Workspace(root);
  const { text } = await ws.call('library', { take: ['coin'] });
  assert.match(text, /scripts\/pickup\.js/); assert.match(text, /its own sounds\/coin\.json/);
  assert.match(fs.readFileSync(path.join(root, 'sounds/coin.json'), 'utf8'), /sine/);
  assert.match((await ws.call('library', { take: ['coin'] })).text, /has all of this already/);
  await assert.rejects(ws.call('library', { take: ['oak'], as: '../oak' }), /can't be a name/);
  await assert.rejects(ws.call('library', { take: ['oak', 'fir'], as: 'tree' }), /by itself/);
  await ws.call('library', { take: ['oak'], as: 'tree' });
  assert.ok(fs.existsSync(path.join(root, 'prefabs/tree.json')));
});

test('the library shows a list and a picture without an open project', async (t) => {
  const ws = new Workspace(tempDir(t));
  assert.match((await ws.call('library')).text, /nature: /);
  assert.equal((await ws.call('library', { look: ['oak', 'crate'] })).png.subarray(1, 4).toString(), 'PNG');
});

test('the studio offers the library, takes from it and can undo that', async (t) => {
  const root = empty(t, { 'prefabs/oak.json': { mesh: 'box' } }), s = await startStudio(root, { port: 0 }); t.after(() => s.close());
  const token = /name="runback" content="([^"]+)"/.exec(await (await fetch(s.url)).text())[1], list = await (await fetch(`${s.url}api/library`)).json();
  assert.ok(list.some((x) => x.name === 'fir' && x.about && x.group === 'nature')); assert.ok(!list.some((x) => x.name === 'pickup'));
  const post = (p, data, key = token) => fetch(`${s.url}api/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Runback': key }, body: JSON.stringify(data) }), there = (f) => fs.existsSync(path.join(root, f));
  assert.equal((await post('take', { name: 'fir' }, 'wrong')).status, 403); assert.ok(!there('prefabs/fir.json'));
  assert.deepEqual(await (await post('take', { name: 'fir' })).json(), { name: 'fir' }); assert.ok(there('meshes/fir.json'));
  assert.deepEqual(await (await post('take', { name: 'oak' })).json(), { name: 'oak_2' });
  assert.equal((await post('take', { name: 'pickup' })).status, 400); assert.equal((await post('take', {})).status, 400);
  await post('undo', {}); assert.ok(!there('prefabs/oak_2.json')); assert.ok(there('prefabs/fir.json'));
});

test('the recipe in the guide gives a game that can be won', (t) => {
  const project = new Project(empty(t)), pieces = ['day', 'coin', 'flag', 'slime', 'score', 'health_bar', 'end_screen'];
  project.edit(shelves.plan(project, pieces).changes);
  const things = { 'entities.coin': { prefab: 'coin', pos: [0, 0, -3] }, 'entities.slime': { prefab: 'slime', pos: [-6, 0.4, -5] }, 'entities.flag': { prefab: 'flag', pos: [0, 0, -8], script: { use: 'goal', count: 'coins', need: 1 } } };
  for (const p of ['score', 'health_bar', 'end_screen']) things[`entities.${p}`] = { prefab: p };
  project.edit([{ file: 'runback.json', set: { main: 'day' } }, { file: 'scenes/day.json', set: things }]);
  const s = new Sim({ bundle: project.ready }), log = run(s, 'up:110');
  assert.equal(s.world.vars.coins, 1); assert.equal(s.world.outcome.result, 'win'); assert.deepEqual(errorsIn(log), []);
});

test('taking the same thing again in the studio uses the copy that is there', (t) => {
  const project = new Project(empty(t, { 'prefabs/oak.json': { mesh: 'box' } })), take = () => { const p = shelves.planFor(project, 'oak'); if (p.changes.length) project.edit(p.changes); return p.items[0].name; };
  assert.deepEqual([take(), take()], ['oak_2', 'oak_2']);
});
