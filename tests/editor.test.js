import test from 'node:test';
import assert from 'node:assert/strict';
import { tempProject } from './tmp.js';
import { Project } from '../src/node/project.js';
import { Sim } from '../src/index.js';
import { Editor } from '../src/web/editor.js';
import { Queue } from '../src/web/queue.js';

/** The part of the editor that decides what to change, without a page: a project with these files, and what is chosen. */
function editing(t, files, names = []) {
  const project = new Project(tempProject(t)); project.edit(Object.entries(files).map(([file, json]) => ({ file, json })));
  const state = { bundle: project.bundle, bench: {}, picked: null, also: [] }, said = [], open = () => { state.bench = { sim: new Sim({ bundle: project.bundle, scene: 'here' }), line: { scene: 'here' } }; };
  const ed = Object.create(Editor.prototype), say = (text) => said.push(text);
  const queue = new Queue({ post: async (_, { changes }) => { await null; project.edit(changes); }, load: async () => { state.bundle = project.bundle; }, show: open, say, busy: () => false });
  open(); Object.assign(ed, { state, everywhere: false, held: null, hands: { step: 1 }, say, choose: (n) => Object.assign(state, { picked: n }), refresh() {}, queue });
  const choose = (...all) => Object.assign(state, { picked: all.at(-1) ?? null, also: all.slice(0, -1) }); choose(...names);
  return { ed, said, choose, state, project, here: () => project.bundle.scenes.here.entities, names: () => state.bench.sim.world.list.map((e) => e.name) };
}
const PAL = { 'prefabs/pal.json': { mesh: 'box', light: {}, children: { hat: { mesh: 'cone', light: {} }, arm: { mesh: 'box', children: { finger: { mesh: 'box' } } } } } };
const HOUSE = { 'scenes/here.json': { entities: { cam: { camera: {}, pos: [10, 5, 20] } }, areas: { a: { scene: 'house' }, b: { scene: 'house', pos: [20, 0, 0] } } }, 'scenes/house.json': { entities: { tree: { mesh: 'box' } } } };

test('parts that a prefab brings are all removed, however deep they are', async (t) => {
  for (const order of [['c/arm/finger', 'c/hat'], ['c/hat', 'c/arm/finger']]) {
    const x = editing(t, { ...PAL, 'scenes/here.json': { entities: { c: { prefab: 'pal' } } } }, order);
    await x.ed.remove(); assert.deepEqual(x.names(), ['c', 'c/arm']);
  }
});
test('a component is taken from a thing and from its part at once', async (t) => {
  const x = editing(t, { ...PAL, 'scenes/here.json': { entities: { c: { prefab: 'pal' } } } }, ['c', 'c/hat']);
  await x.ed.takeAway('light'); assert.deepEqual(x.state.bench.sim.world.list.filter((e) => e.light), []); assert.deepEqual(x.here().c, { prefab: 'pal', light: null, children: { hat: { light: null } } });
});
test('one of several things that has no entry of its own does not change its prefab for all', async (t) => {
  const files = { 'prefabs/coin.json': { mesh: { shape: 'sphere', color: '#ff0' } }, 'scenes/here.json': { entities: { map: { tilemap: { rows: ['cc'], legend: { c: { prefab: 'coin' } } } }, box: { mesh: 'box' } } } };
  const x = editing(t, files), coin = x.state.bench.sim.world.list.find((e) => e.from === 'coin').name;
  x.choose(coin, 'box'); x.ed.change('mesh', 'color', '#ff0000'); await x.ed.queue.idle();
  assert.equal(x.project.bundle.prefabs.coin.mesh.color, '#ff0'); assert.equal(x.here().box.mesh.color, '#ff0000');
  x.choose(coin); x.ed.change('mesh', 'color', '#00ff00'); await x.ed.queue.idle(); assert.equal(x.project.bundle.prefabs.coin.mesh.color, '#00ff00', 'alone it stands for its prefab, and the page says so');
});
test('when the leading thing is gone, the last of the others leads', async (t) => {
  const x = editing(t, { 'scenes/here.json': { entities: { a: { mesh: 'box' }, b: { mesh: 'box' } } } }, ['a', 'b', 'gone']);
  assert.equal(x.ed.chosen().e.name, 'b'); x.choose('gone'); assert.deepEqual([x.ed.chosen().e, x.ed.chosen().all], [undefined, []]);
  await x.ed.remove(); assert.deepEqual(Object.keys(x.here()), ['a', 'b']);
});
test('one entry that shows in two areas is removed, copied and turned once', async (t) => {
  const x = editing(t, HOUSE, ['a/tree', 'b/tree']), house = () => x.project.bundle.scenes.house.entities;
  x.ed.placed([{ name: 'a/tree', list: [['', 'rot', [0, 10, 0]], ['', 'pos', [3, 0, 0]]] }, { name: 'b/tree', list: [['', 'rot', [0, 90, 0]]] }]); await x.ed.queue.idle(); assert.deepEqual([x.said, house().tree], [[], { mesh: 'box', rot: [0, 90, 0] }], 'the one that leads counts');
  await x.ed.duplicate(); assert.deepEqual(Object.keys(house()), ['tree', 'tree_2']);
  x.choose('a/tree', 'b/tree'); await x.ed.remove(); assert.deepEqual(Object.keys(house()), ['tree_2']);
});
test('choosing all takes what hangs on something else along, but not parts', async (t) => {
  const x = editing(t, { ...PAL, 'scenes/here.json': { entities: { post: { mesh: 'box' }, lamp: { light: {}, parent: 'post' }, c: { prefab: 'pal' } } } });
  x.ed.chooseAll(); assert.deepEqual([...x.state.also, x.state.picked], ['post', 'lamp', 'c']);
  await x.ed.duplicate(); assert.equal(x.here().lamp_2.parent, 'post_2');
  x.ed.chooseAll(); await x.ed.remove(); assert.deepEqual(x.here(), {});
});
test('copying quickly several times makes a row, not a pile', async (t) => {
  const x = editing(t, { 'scenes/here.json': { entities: { box: { mesh: 'box' } } } }, ['box']);
  await Promise.all([x.ed.duplicate(), x.ed.duplicate(), x.ed.duplicate()]);
  assert.deepEqual(Object.values(x.here()).map((d) => d.pos?.[0] ?? 0), [0, 1, 2, 3]);
});
