import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempSession, tempProject, tempDir } from './tmp.js';
import { Project, parseFile } from '../src/node/project.js';
import { Session } from '../src/node/session.js';
import { Workspace } from '../src/node/workspace.js';
import { main, parseArgs } from '../src/node/cli.js';
import { decodePng, encodePng } from '../src/node/png.js';

const scene = 'scenes/main.json', set = (at, value) => ({ file: scene, set: { [at]: value } });

test('edits apply together or not at all', (t) => {
  const s = tempSession(t), before = s.read({ file: scene }).text;
  assert.throws(() => s.edit({ changes: [set('entities.hero.pos', [5, 1, 0]), set('entities.hero.mesh.shape', 'capsle')] }), /nothing was changed[\s\S]*"capsule"/);
  assert.equal(s.read({ file: scene }).text, before);
  s.edit({ changes: [set('entities.hero.pos', [5, 1, 0]), { file: 'scripts/spin.js', text: 'export function update(self) { self.rot = [0, 5, 0]; }' }, set('entities.hero.script', 'spin')] });
  assert.equal(s.read({ file: scene, at: 'entities.hero.pos' }).text, '[5, 1, 0]');
});
test('every kind of change works, and unclear ones are refused', (t) => {
  const s = tempSession(t);
  s.edit({ changes: [{ file: 'scripts/a.js', text: 'export const props = { n: 1 };' }, { file: 'prefabs/p.json', json: { mesh: 'box', tags: ['x', 'y'] } }] });
  s.edit({ changes: [{ file: 'scripts/a.js', find: 'n: 1', replace: "n: '$&2'" }, { file: 'prefabs/p.json', set: { 'tags[0]': null } }] });
  assert.equal(s.read({ file: 'scripts/a.js' }).text, "export const props = { n: '$&2' };\n");
  assert.equal(s.read({ file: 'prefabs/p.json', at: 'tags' }).text, '["y"]');
  s.edit({ changes: [{ file: 'prefabs/p.json', delete: true }] });
  assert.throws(() => s.read({ file: 'prefabs/p.json' }), /no file/);
  for (const [c, why] of [[{ file: 'scripts/a.js', find: 'zz' }, /exactly once/], [{ file: scene }, /exactly one of/], [{ file: scene, sett: {} }, /"set"/], [{ file: 'runback.json', delete: true }, /can't be deleted/], [{ file: scene, set: { 'entities.hero.mesh.shape.x': 1 } }, /no parts/], [{ file: scene, set: { 'entities.heroo': null } }, /nothing to remove.*"hero"/], [{ file: scene, json: '{oops' }, /isn't valid JSON/]]) assert.throws(() => s.edit({ changes: [c] }), why);
});
test('only files that belong to a project can be named', () => {
  for (const f of ['../x.json', 'scenes/../../x.json', '/etc/passwd', 'C:\\x.json', 'scenes/a/b.json', 'scripts/a.json', '.mcp.json', 'scenes/a.json/..', 'scenes/.x.json', '']) assert.throws(() => parseFile(f), /isn't a project file/, f);
  assert.equal(parseFile('./scenes\\a.json').file, 'scenes/a.json');
});
test('object prototypes cannot be edited', (t) => {
  const s = tempSession(t);
  for (const at of ['__proto__.polluted', 'entities.constructor.prototype.polluted']) assert.throws(() => s.edit({ changes: [set(at, true)] }), /can't be used as a name/);
  assert.equal({}.polluted, undefined);
});
test('links that lead out of the project are not followed', (t) => {
  const root = tempProject(t), outside = tempDir(t);
  fs.writeFileSync(path.join(outside, 'secret.json'), '{"entities":{}}');
  try { fs.symlinkSync(outside, path.join(root, 'prefabs'), 'junction'); } catch { t.skip('links are not allowed here'); return; }
  assert.throws(() => new Project(root), /outside the project/);
});

test('a run continues in a new process, rewinds and branches', (t) => {
  const root = tempProject(t), open = () => new Session(new Project(root));
  open().play({ input: 'right:60' });
  const two = open();
  assert.match(two.inspect().text, /tick 60/);
  assert.match(two.runback({ to: '-40' }).text, /at tick 20 of 60/);
  assert.match(two.play({ input: 'left:10' }).text, /kept as branch "run1"/);
  assert.match(open().runback({ branch: 'run1', to: 'end' }).text, /at tick 60 of 60/);
  assert.throws(() => open().runback({ to: 'soon' }), /to must be/);
});
test('editing files replays the current run, and says whether it mattered', (t) => {
  const s = tempSession(t);
  s.play({ input: 'right:30' });
  assert.match(s.edit({ changes: [set('entities.hero.mesh.color', 'red')] }).text, /30 ticks/);
  assert.match(s.edit({ changes: [set('entities.hero.character.speed', 1)] }).text, /different now/);
  const file = path.join(s.project.root, scene);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"speed": 1', '"speed": 12'));
  assert.match(s.inspect().text, /files changed: replayed 30 ticks/);
});
test('a damaged session file only loses the old run', (t) => {
  const s = tempSession(t);
  s.play({ input: 'right:5' }); fs.writeFileSync(s.file, '{"scene":');
  assert.match(new Session(new Project(s.project.root)).inspect().text, /tick 0/);
});
test('looking returns a real picture that shows the player', (t) => {
  const s = tempSession(t), r = s.look({ labels: true }), img = decodePng(r.png);
  assert.deepEqual([img.w, img.h], [640, 360]); assert.match(r.text, /hero/);
  assert.match(s.look({ map: true }).text, /@/);
  assert.equal(decodePng(s.look({ view: 'top', size: [64, 64] }).png).w, 64);
  for (const [args, why] of [[{ view: 'topp' }, /"top"/], [{ size: [9999, 9999] }, /size must/], [{ map: true, view: 'camera' }, /text map/]]) assert.throws(() => s.look(args), why);
});
test('a picture may take longer than a script', (t) => {
  const s = tempSession(t), limits = []; s.look();
  s.timeline.host = { ...s.host, guard: (fn, ms) => { limits.push(ms); return fn(); } }; s.look();
  assert.ok(limits.length && limits.every((ms) => ms > 30000), limits.join());
});
test('inspecting an expression cannot change the game', (t) => {
  const s = tempSession(t);
  assert.match(s.inspect({ what: ["w.get('hero').pos[0] = 99"] }).text, /= 99/);
  assert.match(s.inspect({ what: ['hero'] }).text, /pos \[0, /);
  assert.throws(() => s.inspect({ what: ['heros'] }), /"hero"/);
});
test('explore can save its proof as a test that check then runs', (t) => {
  const s = tempSession(t);
  assert.match(s.explore({ goal: "w.get('hero').pos[0] > 4", seconds: 10, save: 'reach' }).text, /found a way[\s\S]*saved as tests\/reach\.json/);
  const r = s.check();
  assert.equal(r.ok, true); assert.match(r.text, /test reach: pass/);
  s.edit({ changes: [{ file: scene, set: { 'entities.wall': { mesh: { size: [1, 9, 40] }, body: 'static', pos: [2, 4, 0] } } }] });
  assert.equal(s.check({ test: 'reach' }).ok, false);
});
test('takes left by a person appear once as branches', (t) => {
  const s = tempSession(t); s.play({ input: 'wait:3' });
  const dir = path.join(s.project.root, '.runback', 'takes'); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'take1.json'), '{"scene":"main","seed":1,"plan":"right:25"}');
  fs.writeFileSync(path.join(dir, 'take2.json'), 'broken');
  assert.match(s.inspect().text, /branch "take1"/); assert.doesNotMatch(s.inspect().text, /take1/);
  assert.match(s.runback({ branch: 'take1' }).text, /tick 25/);
});
test('PNG sprites load from disk', (t) => {
  const s = tempSession(t); fs.mkdirSync(path.join(s.project.root, 'sprites'));
  fs.writeFileSync(path.join(s.project.root, 'sprites', 'dot.png'), encodePng({ w: 2, h: 1, data: Uint8Array.from([255, 0, 0, 255, 0, 255, 0, 255]) }));
  assert.match(s.read().text, /sprites\/ {2}dot/); assert.match(s.read({ file: 'sprites/dot.png' }).text, /2x1/);
});
test('unreadable files are reported without hiding the rest', (t) => {
  const s = tempSession(t); fs.mkdirSync(path.join(s.project.root, 'prefabs'));
  fs.writeFileSync(path.join(s.project.root, 'prefabs', 'bad.json'), '{oops');
  assert.match(s.read().text, /hero[\s\S]*unreadable: prefabs\/bad\.json/);
  assert.equal(s.check().ok, false); assert.throws(() => s.play({ input: 'right' }), /can't be read/);
});

test('workspaces keep new projects and exports inside their folder', async (t) => {
  const ws = new Workspace(tempDir(t));
  await assert.rejects(ws.call('create', { folder: '../elsewhere' }), /outside/);
  await ws.call('create', { folder: 'g', kind: '2d' });
  await assert.rejects(ws.call('create', { folder: '.' }), /already has/);
  await assert.rejects(ws.call('export', { out: '../x.html' }), /inside the project/);
  assert.match((await ws.call('export', {})).text, /gzipped/);
});
test('arguments are parsed, with rewinds not mistaken for options, and none is passed over', async () => {
  const said = [], tell = { out: () => {}, err: (s) => said.push(s) }, at = ['--project', path.join(import.meta.dirname, '../examples/lighthouse')];
  for (const [argv, why] of [[['explore', '--scene', 'x'], /explore has no option --scene.*\n {2}explore .*\n.*--actions/], [['export', '--out', 'x.html'], /export has no option --out.*\n {2}export \[file\.html\]/], [['rewind', '--map'], /rewind has no option --map.*\n {2}back /], [['check', '--seconds', '1'], /check has no option/]]) {
    assert.equal(await main([...argv, ...at], tell), 1); assert.match(said.pop(), why);
  }
  assert.deepEqual(parseArgs(['back', '-60', '--save=a', '--watch', 'x', '--watch', 'y', '--map']), { words: ['back', '-60'], flags: { save: 'a', watch: ['x', 'y'], map: true } });
  assert.throws(() => parseArgs(['--untill', 'x']), /--until|"until"/); assert.throws(() => parseArgs(['--until']), /needs a value/);
});
test('the command line drives a whole session', async (t) => {
  const cwd = tempDir(t), lines = [], cli = async (...argv) => {
    lines.length = 0;
    const code = await main(argv, { cwd, out: (s) => lines.push(s), err: (s) => lines.push(s), version: '9.9.9' });
    return [code, lines.join('\n')];
  };
  const at = ['--project', 'game'];
  assert.equal((await cli('new', 'game'))[0], 0);
  assert.match((await cli('play', 'right:60', '--until', "w.get('hero').pos[0] > 1", ...at))[1], /until condition was met/);
  assert.match((await cli('back', '-5', ...at))[1], /at tick/);
  assert.match((await cli('whatif', 'left:10', 'right:10', '--watch', 'w.tick', ...at))[1], /1\. left:10[\s\S]*2\. right:10/);
  assert.match((await cli('look', '--size', '320x180', '--out', 'a.png', ...at))[1], /picture/); assert.ok(fs.existsSync(path.join(cwd, 'a.png')));
  assert.match((await cli('edit', '{"file":"sounds/hi.json","json":{"freq":300}}', ...at))[1], /saved/);
  assert.match((await cli('sound', 'hi', 'hi.wav', ...at))[1], /wrote/);
  assert.equal(fs.readFileSync(path.join(cwd, 'hi.wav')).toString('latin1', 0, 4), 'RIFF');
  assert.equal((await cli('check', ...at))[0], 0);
  assert.deepEqual(await cli('--version'), [0, '9.9.9']);
  const [code, text] = await cli('plya', ...at);
  assert.deepEqual([code, /did you mean "play"/.test(text)], [1, true]);
});
test('models are imported into the project under a usable name', async (t) => {
  const dir = tempDir(t), ws = new Workspace(dir), tri = Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
  await ws.call('create', { folder: 'g' });
  fs.writeFileSync(path.join(dir, 'my model.gltf'), JSON.stringify({ scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }], bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ byteLength: 36, uri: `data:application/octet-stream;base64,${tri.toString('base64')}` }] }));
  assert.match((await ws.import({ file: path.join(dir, 'my model.gltf') })).text, /meshes\/my_model\.json: 3 vertices, 1 triangles/);
  assert.match((await ws.call('edit', { changes: [{ file: scene, set: { 'entities.tri': { mesh: 'my_model' } } }] })).text, /saved/);
  await assert.rejects(ws.call('import', { file: 'none.glb' }), /no file/);
  const { url } = /(?<url>http:\S+)/.exec((await ws.call('studio', {})).text).groups; assert.equal((await fetch(url)).status, 200); await ws.close();
});
test('explore says at once when the game has no way to win, or the save name is bad', (t) => {
  const s = tempSession(t), t0 = Date.now();
  assert.throws(() => s.explore({ seconds: 20 }), /no script calls w\.win.*goal/s);
  assert.throws(() => s.explore({ goal: "w.get('hero').pos[0] > 400", seconds: 20, save: 'no/good' }), /tests\/no\/good/);
  assert.ok(Date.now() - t0 < 3000);
  s.edit({ changes: [{ file: 'scripts/won.js', text: 'export function update(self, w) { if (self.pos[0] > 4) w.win(); }' }, { file: 'scenes/main.json', set: { 'entities.hero.script': 'won' } }] });
  assert.match(s.explore({ seconds: 10 }).text, /found a way/);
});
