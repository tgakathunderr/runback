import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { bundle } from './helpers.js';
import { tempProject } from './tmp.js';
import { Project } from '../src/node/project.js';
import { startStudio } from '../src/node/studio.js';
import { Desk } from '../src/node/desk.js';
import { History } from '../src/node/history.js';
import { colour, readPlaces, placeOf, onLines, lineAt, shifted, broken, remarked } from '../src/web/ink.js';
import { Past } from '../src/web/past.js';
import { isDrawn, letterAt, dotted, stroked, filled, cropped, doubled, without, tinted, sizeOf } from '../src/web/pixels.js';
import { suggestions, placeIn } from '../src/web/words.js';
import { withDraft, sampleOf, fieldsOf, altered, rearranged, freshText, partName, kindOf } from '../src/web/sample.js';
import { Sim } from '../src/core/sim.js';

const classes = (text, kind) => colour(text, kind).map((l) => l.filter(([c]) => c).map(([c, s]) => `${c}:${s}`));
const joined = (text, kind) => colour(text, kind).map((l) => l.map(([, s]) => s).join('')).join('\n');

test('words get their colours, and no letter is lost', () => {
  assert.deepEqual(classes("const a = w.get('x'); // hi", 'js'), [['word:const', 'own:w', 'call:get', "text:'x'", 'note:// hi']]);
  assert.deepEqual(classes('{"a": "b", "n": [1, -2.5e3, true]}', 'json'), [['own:"a"', 'text:"b"', 'own:"n"', 'number:1', 'number:-2.5e3', 'word:true']]);
  assert.deepEqual(classes('/* one\ntwo */ let x = `a\nb`;', 'js'), [['note:/* one'], ['note:two */', 'word:let', 'text:`a'], ['text:b`']]);
  for (const [text, kind] of [["a / b; 'open\nnext \"x\\\"y\" ~ é 漢 ` ${q} \\` `\n", 'js'], ['{"open: 1,\n "é": [}, @\n', 'json'], ['plain\n text', 'md']]) assert.equal(joined(text, kind), text);
});
test('a problem finds its line in the file', () => {
  const text = '{\n  "parts": [\n    {"size": 1},\n    {"size": [1, 2, 3],\n     "color": "nope"}\n  ]\n}\n', { root, wrong } = readPlaces(text);
  assert.equal(wrong, null); assert.equal(lineAt(text, placeOf(root, 'parts[1].color')), 5); assert.equal(lineAt(text, placeOf(root, '.parts.1.size')), 4); assert.equal(lineAt(text, placeOf(root, 'parts[1].missing.more')), 4);
  assert.deepEqual(onLines('meshes/a.json', text, [{ path: 'meshes/a.json.parts[1].color', msg: 'x' }, { path: 'meshes/a.json', msg: 'y' }, { path: 'scenes/main.json.entities', msg: 'z' }]).map((p) => p.line), [5, 1, null]);
  assert.deepEqual(onLines('scripts/a.js', 'a\nb\nc', [{ path: 'scripts/a.js:3', msg: 'x' }]).map((p) => p.line), [3]);
  for (const [bad, line] of [['{\n "a": [1,,2]\n}', 2], ['{\n "a": 1\n "b": 2}', 3], ['{\n\n"a": tru}', 3], ['{"a": "open\n}', 1], ['', 1], ['{} x', 1]]) { const w = readPlaces(bad).wrong; assert.notEqual(w, null, bad); assert.equal(lineAt(bad, w), line, bad); }
  assert.notEqual(readPlaces('['.repeat(100000)).wrong, null, 'deep nesting is an error, not a crash');
});
test('indenting, new lines and remarks keep the cursor where it belongs', () => {
  const at = (s) => { const from = s.indexOf('<'), to = s.indexOf('>') - 1; return s.includes('<') ? { text: s.replace(/[<>]/g, ''), from, to } : { text: s.replace('|', ''), from: s.indexOf('|'), to: s.indexOf('|') }; };
  const show = ({ text, from, to }) => (from === to ? `${text.slice(0, from)}|${text.slice(from)}` : `${text.slice(0, from)}<${text.slice(from, to)}>${text.slice(to)}`);
  for (const [fn, before, after] of [
    [(s) => shifted(s), 'a|b', 'a  |b'], [(s) => shifted(s), 'x\n<a\n\nb>\nc', 'x\n  <a\n\n  b>\nc'], [(s) => shifted(s), '<a\n>b', '  <a\n>b'], [(s) => shifted(s, true), 'x\n    a|', 'x\n  a|'], [(s) => shifted(s, true), ' |a', '|a'], [(s) => shifted(s, true), '|a', '|a'],
    [broken, '  if (a) {|}', '  if (a) {\n    |\n  }'], [broken, '  a;|', '  a;\n  |'], [broken, 'f(|', 'f(\n  |'], [broken, 'a<bc>d', 'a\n|d'], [remarked, '  <a\n  b>', '  // <a\n  // b>'], [remarked, '  // <a\n  // b>', '  <a\n  b>'], [remarked, 'a|', '// a|'],
  ]) assert.equal(show(fn(at(before))), after, before);
});
test('quick typing is one step back, and what was undone can be done again', () => {
  const p = new Past(''), type = (text, at) => p.note({ text, from: text.length, to: text.length }, 'type', at); type('a', 0); type('ab', 100); type('abc', 2000); p.note({ text: 'X', from: 0, to: 0 });
  assert.deepEqual([p.undo().text, p.undo().text, p.undo().text, p.undo()], ['abc', 'ab', '', null]); assert.deepEqual([p.redo().text, p.redo().text], ['ab', 'abc']); type('abcd', 2100); assert.equal(p.redo(), null, 'writing on forgets what was undone'); assert.equal(p.undo().text, 'abc');
  for (let i = 0; i < 1000; i++) p.note({ text: `t${i}`, from: 0, to: 0 }); assert.ok(p.done.length <= 300);
});
test('painting changes only what it should', () => {
  const s = { palette: { a: 'red' }, rows: ['aa', 'a'] }; assert.ok(isDrawn(s) && isDrawn({ frames: [['a']] }) && !isDrawn({ pattern: 'wood' }) && !isDrawn({ png: 'x', rows: ['a'] }) && !isDrawn(undefined)); assert.deepEqual(sizeOf(s), { w: 2, h: 2 }); assert.equal(letterAt(s, 0, 1, 1), '.');
  assert.deepEqual(dotted(s, 0, 1, 1, 'b').rows, ['aa', 'ab']); assert.equal(dotted(s, 0, 5, 0, 'b'), s); assert.equal(dotted(s, 0, 0, 0, 'a'), s); assert.deepEqual(s.rows, ['aa', 'a'], 'the original stays');
  const blank = { rows: ['....', '....', '....', '....'] }; assert.deepEqual(stroked(blank, 0, [0, 0], [3, 3], 'k').rows, ['k...', '.k..', '..k.', '...k']); assert.deepEqual(stroked(blank, 0, [-2, 1], [9, 1], 'k').rows[1], 'kkkk');
  assert.deepEqual(filled({ rows: ['a.a', 'aaa', '...'] }, 0, 0, 0, 'b').rows, ['b.b', 'bbb', '...']); assert.deepEqual(cropped(s, 3, 1).rows, ['aa.']); assert.equal(cropped(s, 1e9, 1).rows[0].length, 256);
  const two = doubled(s, 0); assert.deepEqual(two, { palette: { a: 'red' }, frames: [['aa', 'a'], ['aa', 'a']] }); assert.deepEqual(dotted(two, 1, 0, 0, '.').frames, [['aa', 'a'], ['.a', 'a']]); assert.deepEqual(without(two, 0).frames.length, 1); assert.equal(without(s, 0), s);
  assert.deepEqual(tinted(s, 'a', '#00f'), [{ ...s, palette: { a: '#00f' } }, 'a']); assert.equal(tinted(s, null, '#0f0')[1], 'b');
});

const b = bundle({ hero: { prefab: 'guard', children: { hat: { mesh: 'cone' } } } }, { prefabs: { guard: { mesh: 'box' } }, sounds: { horn: { freq: 200 } }, scripts: { a: "export const on = {\n  opened(self, w) {},\n}\n" } });
const offer = (text, dir, asked) => { const at = text.indexOf('|'), x = suggestions(text.replace('|', ''), at, { dir, bundle: b, asked }); return x && { ...x, says: x.list.map((l) => l.say), first: `${text.slice(0, x.from)}${x.list[0].text}`.slice(x.from) }; };
test('scripts are offered what the engine really has', () => {
  assert.ok(offer('w.sp|', 'scripts').says[0].startsWith('spawn(')); assert.equal(offer('w.sp|', 'scripts').first, 'spawn('); assert.deepEqual(offer("w.spawn('|')", 'scripts').says, ['guard']); assert.deepEqual(offer("w.get('hero/|", 'scripts').says, ['hero/hat']); assert.deepEqual(offer("w.emit('|", 'scripts').says, ['opened']);
  assert.ok(offer('self.bo|', 'scripts').says.includes('body')); assert.ok(offer('self.body.ve|', 'scripts').says.includes('vel')); assert.ok(offer('export function up|', 'scripts').first.startsWith('update(self, w, dt) {\n')); assert.equal(offer('export function up|', 'scripts').list[0].back, 2); assert.ok(offer('v.no|', 'scripts').says[0].startsWith('norm'));
  for (const none of ['// w.sp|', "x = 'w.sp|'", 'let |', 'thing.po|', 'a.b.c.d|', '3.|']) assert.equal(offer(none, 'scripts'), null, none); assert.ok(offer('thing.po|', 'scripts', true).says.includes('pos'), 'a guess only when asked');
});
test('data files are offered the fields and values that fit the place', () => {
  assert.equal(offer('{"entities": {"a": {"me|"}}}', 'scenes').first, 'mesh": '); assert.equal(offer('{"entities": {"a": {"me|": 1}}}', 'scenes').first, 'mesh'); assert.equal(offer('{"entities": {"a": {me|', 'scenes').first, '"mesh": '); assert.deepEqual(offer('{"entities": {"a": {"prefab": "|"}}}', 'scenes').says, ['guard']);
  assert.ok(offer('{"entities": {"a": {"mesh": "sp|', 'scenes').says.includes('sphere')); assert.deepEqual(offer('{"body": {"kind": "st|"}}', 'prefabs').says, ['static']); assert.ok(offer('{"children": {"x": {"light": {"po|', 'prefabs').says.includes('power')); assert.deepEqual(offer('{"body": {"trigger": t|', 'prefabs').first, 'true');
  assert.ok(offer('{"settings": {"gr|', 'scenes').says.includes('gravity')); assert.ok(offer('{"wa|', 'sounds').says.includes('wave')); assert.deepEqual(offer('{"parts": [{"shape": "cy|', 'meshes').says, ['cylinder']); assert.ok(offer('{"parts": [{}, {"ro|', 'meshes').says.includes('rough')); assert.ok(offer('{"steps": [{"un|', 'tests').says.includes('until')); assert.ok(offer('{"ma|', null).says.includes('main'));
  for (const [none, dir] of [['{"vars": {"x|', 'scenes'], ['{"greeting": "h|', 'texts'], ['{"note": "h|', 'prefabs'], ['|', 'scenes'], ['{"entities": {"a|', 'scenes']]) assert.equal(offer(none, dir), null, none);
  assert.deepEqual(placeIn('{"a": [1, {"b": "x\\"y', 21), { path: ['a', '1'], key: 'b', list: false, isKey: false, typed: 'x\\"y'.slice(0, 4), open: true, outside: false });
});

const plays = (bundle) => { const sim = new Sim({ bundle }); for (let i = 0; i < 5; i++) sim.step({}); assert.deepEqual(sim.world.log.filter((l) => l.type === 'error'), []); return sim.world; };
test('models, prefabs and clips are shown on a stage of their own', () => {
  const game = bundle({ g: { prefab: 'guard' } }, { prefabs: { guard: { mesh: 'lamp', script: 'x', sound: 'horn', life: 1, animator: { play: 'nod', rules: [{ when: 'speed > 1', play: 'run' }] }, children: { a: { script: 'x', mesh: 'box' } } } }, sounds: { horn: {} }, scripts: { x: 'export function update() { throw new Error("must not run") }' }, clips: { nod: { length: 1, loop: true, tracks: { 'a.pos': [[0, [0, 0, 0]], [1, [0, 1, 0]]] } }, bow: { length: 1, tracks: { 'bone:head.rot': [[0, [0, 0, 0]]] } }, lost: { length: 1, tracks: { 'arm.rot': [[0, [0, 0, 0]]] } }, hop: { length: 1, tracks: { 'self.pos': [[0, [0, 0, 0]], [1, [0, 1, 0]]] } } },
    meshes: { lamp: { rough: 0.2, parts: [{ size: 2, pos: [0, 1, 0], color: 'red' }, { shape: 'tube', path: [[0, 0, 0, 0.1], [0, 1, 0, 0.1]], rot: [0, 90, 0] }, { shape: 'sphere', sides: 6, bone: 'x' }] }, hill: { heights: [[0, 1], [0, 1]] } } });
  const lamp = plays(sampleOf(game, 'meshes/lamp.json').bundle); assert.deepEqual(lamp.list.map((e) => e.name), [0, 1, 2].map(partName)); const [box, tube] = lamp.list; assert.deepEqual([box.mesh.size, box.pos, box.mesh.color, box.mesh.rough], [[2, 2, 2], [0, 1, 0], 'red', 0.2]); assert.equal(tube.mesh.shape, partName(1));
  assert.deepEqual(plays(sampleOf(game, 'meshes/hill.json').bundle).list.map((e) => e.name), ['model']); assert.equal(plays(sampleOf(game, 'prefabs/guard.json').bundle).list.length, 2); assert.equal(plays(sampleOf(game, 'clips/nod.json').bundle).get('thing').animator.play, 'nod');
  assert.ok(plays(sampleOf(game, 'clips/bow.json').bundle)); assert.ok(plays(sampleOf(game, 'clips/hop.json').bundle).get('thing').pos[1] > 0); assert.equal(sampleOf(game, 'clips/lost.json'), null); assert.equal(sampleOf(game, 'scenes/main.json'), null);
});
test('fields and handles change the description of a file', () => {
  const src = { parts: [{ size: 2, pos: [0, 0, 0] }, { shape: 'cone' }], rough: 0.5 }, game = bundle({}, { meshes: { m: src }, sounds: { s: { freq: 9, audio: 'AA' }, t: {} }, sprites: { p: { pattern: 'wood' }, d: { rows: ['a'] } }, clips: { c: { length: 2, tracks: {} } } });
  const [part, all] = fieldsOf(game, 'meshes/m.json', 0); assert.equal(part.key, 'parts.0'); assert.deepEqual(part.rows.find((r) => r.key === 'size').value, [2, 2, 2]); assert.equal(all.rows.find((r) => r.key === 'rough').own, true); assert.equal(fieldsOf(game, 'meshes/m.json', 9).length, 1);
  assert.deepEqual(fieldsOf(game, 'sounds/s.json')[0].rows.map((r) => r.key), ['volume', 'loop']); assert.ok(fieldsOf(game, 'sounds/t.json')[0].rows.length > 5); assert.deepEqual([fieldsOf(game, 'sprites/p.json').length, fieldsOf(game, 'sprites/d.json').length, fieldsOf(game, 'clips/c.json').length, fieldsOf(game, 'scripts/x.js').length], [1, 0, 1, 0]);
  assert.deepEqual(altered(src, 'parts.1', 'color', 'red').parts[1], { shape: 'cone', color: 'red' }); assert.deepEqual(altered(src, '', 'rough', null), { parts: src.parts }); assert.equal(src.rough, 0.5);
  const moved = rearranged(src, [{ name: partName(0), list: [['', 'pos', [1, 0, 0]], ['', 'rot', [0, 90, 0]]] }, { name: partName(1), list: [['', 'scale', [2, 1, 1]]] }, { name: 'other', list: [['', 'pos', [9, 9, 9]]] }]); assert.deepEqual(moved.parts, [{ size: 2, pos: [1, 0, 0], rot: [0, 90, 0] }, { shape: 'cone', size: [2, 1, 1] }]);
  assert.deepEqual(rearranged(src, [{ name: partName(0), list: [['mesh', 'size', [3, 1, 1]]] }]).parts[0].size, [3, 1, 1]); assert.equal(kindOf('texts/en.json'), '');
});
test('a draft stands in for its file only while it can be read', () => {
  assert.equal(withDraft(b, 'scripts/a.js', 'x').scripts.a, 'x'); assert.deepEqual(withDraft(b, 'prefabs/new.json', '{"mesh": "box"}').prefabs.new, { mesh: 'box' }); assert.equal(withDraft(b, 'prefabs/new.json', '{"mesh'), null); assert.equal(withDraft(b, 'prefabs/new.json', '[1]'), null); assert.deepEqual(withDraft(b, 'runback.json', '{"name": "n"}').config, { name: 'n' }); assert.ok(!b.prefabs.new);
});
test('every kind of new file is one that can be saved at once', (t) => {
  const p = new Project(tempProject(t));
  for (const dir of ['scenes', 'prefabs', 'scripts', 'meshes', 'sprites', 'sounds', 'clips', 'texts', 'tests']) { const x = freshText(dir, { scene: 'main', plan: 'wait:5' }), file = `${dir}/${dir === 'texts' ? 'de' : 'fresh'}.${dir === 'scripts' ? 'js' : 'json'}`; const r = p.trial([dir === 'scripts' ? { file, text: x } : { file, json: x }]); assert.deepEqual(r.errors, [], file); assert.ok(!p.texts.has(file), 'trying writes nothing'); }
});
test('the studio reads, tries, saves and removes files, and never writes over the work of others', async (t) => {
  const root = tempProject(t), s = await startStudio(root, { port: 0 }); t.after(() => s.close());
  const token = /name="runback" content="([^"]+)"/.exec(await (await fetch(s.url)).text())[1], get = async (p) => { const r = await fetch(s.url + p); return r.ok ? r.json() : { code: r.status, text: await r.text() }; };
  const post = async (p, data, k = token) => { const r = await fetch(s.url + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Runback': k }, body: JSON.stringify(data) }), text = await r.text(); return { code: r.status, text, data: r.ok ? JSON.parse(text) : null }; };
  const { files } = await get('api/files'); assert.ok(files.some((f) => f.file === 'scenes/main.json' && f.text && f.size > 0)); const main = await get('api/file?name=scenes/main.json'); assert.match(main.text, /entities/); assert.equal((await get('api/file?name=../../secret.json')).code, 400); assert.equal((await get('api/file?name=scenes/none.json')).code, 400);
  const file = 'scripts/hop.js', text = 'export function update(self, w) { self.pos[1] = 1; }\n', on = (f) => path.join(root, f);
  const bad = await post('api/try', { file, text: 'export function update( {' }); assert.equal(bad.code, 200); assert.ok(bad.data.errors.some((e) => e.path.startsWith(file))); assert.ok(!fs.existsSync(on(file))); assert.deepEqual((await post('api/try', { file, text })).data.errors, []);
  for (const p of ['try', 'write', 'remove']) assert.equal((await post(`api/${p}`, { file, text, was: null }, 'wrong')).code, 403, p);
  assert.equal((await post('api/write', { file, text: 'export function update( {', was: null })).code, 400); assert.equal((await post('api/write', { file, text, was: null })).code, 200); assert.equal(fs.readFileSync(on(file), 'utf8'), text); assert.match((await post('api/write', { file, text, was: null })).text, /exists already/);
  fs.writeFileSync(on(file), `// theirs\n${text}`); assert.match((await post('api/write', { file, text: '// mine\n', was: text })).text, /changed by somebody else/); assert.match((await post('api/remove', { file, was: text })).text, /changed by somebody else/); assert.match(fs.readFileSync(on(file), 'utf8'), /theirs/);
  assert.equal((await post('api/remove', { file, was: `// theirs\n${text}` })).code, 200); assert.ok(!fs.existsSync(on(file))); assert.equal((await post('api/undo', {})).code, 200); assert.match(fs.readFileSync(on(file), 'utf8'), /theirs/); assert.match((await post('api/write', { file: 'scripts/gone.js', text, was: 'x' })).text, /isn't there any more/);
  assert.match((await post('api/write', { file: 'sprites/a.png', text: 'x', was: null })).text, /isn't text/); assert.match((await post('api/write', { file: 'scripts/empty.js', was: null })).text, /expected/); assert.equal((await post('api/write', { file: '../x.js', text, was: null })).code, 400); assert.match((await post('api/remove', { file: 'runback.json', was: (await get('api/file?name=runback.json')).text })).text, /can't be deleted/);
});
test('a whole file is not written over what another program saved while it was being checked', (t) => {
  const p = new Project(tempProject(t)), file = 'scripts/hop.js', on = path.join(p.root, file), theirs = '// theirs\n';
  p.edit([{ file, text: '// first\n' }]);
  const meanwhile = () => fs.writeFileSync(on, theirs);
  for (const change of [{ file, text: '// mine\n' }, { file, delete: true }]) {
    fs.writeFileSync(on, '// first\n');
    assert.throws(() => p.edit([change], undefined, meanwhile), /being changed by another program/); assert.equal(fs.readFileSync(on, 'utf8'), theirs);
  }
  // A change to a part goes into what the other one saved.
  const scene = path.join(p.root, 'scenes/main.json'); let once = true;
  p.edit([{ file: 'scenes/main.json', set: { note: 'mine' } }], undefined, () => { if (once) { once = false; const s = JSON.parse(fs.readFileSync(scene, 'utf8')); fs.writeFileSync(scene, JSON.stringify({ ...s, vars: { theirs: 1 } })); } });
  const after = JSON.parse(fs.readFileSync(scene, 'utf8')); assert.deepEqual([after.note, after.vars.theirs], ['mine', 1]);
});
test('an animation rule that never ends is stopped and reported', (t) => {
  const p = new Project(tempProject(t)), desk = new Desk(p, new History(p));
  const { errors } = desk.trial({ file: 'prefabs/stuck.json', text: '{"mesh": "box", "animator": {"rules": [{"when": "(()=>{for(;;);})()", "play": "idle"}]}}' });
  assert.ok(errors.some((e) => e.path === 'animator.rules'), JSON.stringify(errors));
});
