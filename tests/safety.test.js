import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { PassThrough } from 'node:stream';
import { createHash } from 'node:crypto';
import { tempDir, tempProject, tempSession } from './tmp.js';
import { Project } from '../src/node/project.js';
import { Session } from '../src/node/session.js';
import { Workspace } from '../src/node/workspace.js';
import { serveStdio } from '../src/node/mcp.js';
import { TOOLS } from '../src/node/tools.js';
import { exportHtml } from '../src/node/bundle.js';
import { importGltf } from '../src/node/gltf.js';
import { startStudio } from '../src/node/studio.js';
import { main } from '../src/node/cli.js';

const read = (root, f) => fs.readFileSync(path.join(root, f), 'utf8');
const listing = (root) => fs.readdirSync(root, { recursive: true }).map(String).filter((f) => !f.startsWith('.runback')).sort();
/** A folder link that works without special rights on Windows. */
const link = (to, at) => fs.symlinkSync(to, at, 'junction');

test('a name that differs only in capitals is refused', (t) => {
  const root = tempProject(t), p = new Project(root), before = read(root, 'scenes/main.json');
  assert.throws(() => p.edit([{ file: 'scenes/Main.json', set: { 'vars.x': 1 } }]), /differs only in capitals from scenes\/main\.json/);
  assert.throws(() => p.edit([{ file: 'sounds/a.json', json: { wave: 'sine' } }, { file: 'sounds/A.json', json: { wave: 'sine' } }]), /differs only in capitals/);
  assert.equal(read(root, 'scenes/main.json'), before);
});
test('names that belong to JavaScript, or are absurdly long, are refused', (t) => {
  const p = new Project(tempProject(t));
  for (const n of ['__proto__', 'constructor', 'prototype']) assert.throws(() => p.edit([{ file: `scenes/${n}.json`, json: {} }]), /can't be used as a name/);
  assert.throws(() => p.edit([{ file: `sounds/${'a'.repeat(300)}.json`, json: {} }]), /at most 80/);
});
test('when one file of a change can not be written, none are', (t) => {
  const root = tempProject(t), p = new Project(root);
  fs.mkdirSync(path.join(root, 'sounds'), { recursive: true });
  const before = listing(root), scene = read(root, 'scenes/main.json'), rename = fs.renameSync;
  let n = 0;
  t.mock.method(fs, 'renameSync', (a, b) => { if (++n === 2) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); return rename(a, b); });
  assert.throws(() => p.edit([{ file: 'scenes/main.json', set: { 'vars.x': 1 } }, { file: 'sounds/b.json', json: { wave: 'sine' } }]), /nothing was changed, because sounds\/b\.json couldn't be written \(ENOSPC\)/);
  assert.deepEqual(listing(root), before); assert.equal(read(root, 'scenes/main.json'), scene);
});
test('an edit that makes the game unable to start or run changes nothing', (t) => {
  const s = tempSession(t), scene = read(s.project.root, 'scenes/main.json');
  s.host = { ...s.host, guard: (fn, ms) => makeQuick(s, fn, ms) };
  s.play({ input: 'wait:5' });
  assert.throws(() => s.edit({ changes: [{ file: 'scripts/spin.js', text: 'export function update() { while (true) {} }' }, { file: 'scenes/main.json', set: { 'entities.spinner': { script: 'spin' } } }] }), /nothing was changed.*spinner/s);
  assert.equal(read(s.project.root, 'scenes/main.json'), scene); assert.equal(fs.existsSync(path.join(s.project.root, 'scripts/spin.js')), false);
  assert.match(s.play({ input: 'wait:5' }).text, /played 5 ticks/);
  assert.throws(() => s.edit({ changes: [{ file: 'scripts/top.js', text: 'for (;;);' }] }), /never finishes loading/);
});
const real = new WeakMap();
function makeQuick(s, fn, ms) {
  if (!real.has(s)) real.set(s, new Session(s.project).host.guard);
  return real.get(s)(fn, Math.min(ms ?? 400, 400));
}
test('a game that was already stuck can still be edited', (t) => {
  const s = tempSession(t), root = s.project.root;
  s.host = { ...s.host, guard: (fn, ms) => makeQuick(s, fn, ms) };
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'scripts/spin.js'), 'export function update() { while (true) {} }\n');
  s.project.refresh();
  const scene = JSON.parse(read(root, 'scenes/main.json'));
  scene.entities.spinner = { script: 'spin' };
  fs.writeFileSync(path.join(root, 'scenes/main.json'), JSON.stringify(scene));
  assert.match(s.edit({ changes: [{ file: 'runback.json', set: { name: 'Still editable' } }] }).text, /saved runback\.json/);
  assert.match(s.edit({ changes: [{ file: 'scripts/spin.js', text: 'export function update() {}' }] }).text, /saved/);
  assert.match(s.play({ input: 'wait:5' }).text, /played 5 ticks/);
});
test('text can be replaced in files with Windows line endings', (t) => {
  const root = tempProject(t), p = new Project(root);
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'scripts/a.js'), 'const a = 1;\r\nconst b = 2;\r\n');
  p.edit([{ file: 'scripts/a.js', find: 'const a = 1;\nconst b = 2;', replace: 'const a = 3;\nconst b = 4;' }]);
  assert.equal(read(root, 'scripts/a.js'), 'const a = 3;\r\nconst b = 4;\r\n');
});

test('editing after a rewind keeps the rest of the run', (t) => {
  const s = tempSession(t);
  s.play({ input: 'right:100' }); s.runback({ to: 10 });
  s.edit({ changes: [{ file: 'scenes/main.json', set: { 'vars.x': 1 } }] });
  assert.match(s.runback({ to: 100 }).text, /at tick 100 of 100/);
  s.runback({ to: 10 });
  fs.writeFileSync(path.join(s.project.root, 'runback.json'), JSON.stringify({ ...JSON.parse(read(s.project.root, 'runback.json')), name: 'Other' }));
  assert.match(s.runback({ to: 100 }).text, /at tick 100 of 100/);
});
test('a saved run survives inputs being renamed, and says what was dropped', (t) => {
  const s = tempSession(t), root = s.project.root;
  s.play({ input: 'right:20 jump right:20' }); s.runback({ save: 'good' });
  s.edit({ changes: [{ file: 'runback.json', set: { inputs: { move: { left: ['KeyA'], right: ['KeyD'] } } } }] });
  const again = new Session(new Project(root)), text = again.runback({}).text;
  assert.match(text, /jump.*no longer/); assert.match(text, /at tick 41 of 41/); assert.match(text, /good/);
  assert.match(read(root, '.runback/session.old.json'), /jump/);
});
test('a damaged saved run is set aside, not erased', (t) => {
  const s = tempSession(t), root = s.project.root;
  s.play({ input: 'right:20' });
  fs.writeFileSync(path.join(root, '.runback/session.json'), '{"scene": "main", "plan": "right:');
  assert.match(new Session(new Project(root)).runback({}).text, /couldn't be continued.*session\.old\.json/s);
  assert.equal(read(root, '.runback/session.old.json'), '{"scene": "main", "plan": "right:');
  fs.writeFileSync(path.join(root, '.runback/session.json'), JSON.stringify({ scene: 'gone', plan: 'right:5' }));
  assert.match(new Session(new Project(root)).runback({}).text, /scene "gone"/);
});
test('a huge recorded run is refused instead of exhausting memory', async (t) => {
  const s = tempSession(t), root = s.project.root;
  fs.mkdirSync(path.join(root, '.runback/takes'), { recursive: true });
  fs.writeFileSync(path.join(root, '.runback/takes/take1.json'), JSON.stringify({ scene: 'main', seed: 1, plan: '1000*(right:100000)' }));
  assert.match(s.play({ input: 'right:1' }).text, /played 1 ticks/);
  assert.throws(() => s.whatif({ inputs: ['wait:60000', 'wait:60000'] }), /100000 ticks together/);
  assert.throws(() => s.whatif({ inputs: ['wait'], tail: 1e9 }), /100000 ticks together/);
});
test('expressions that never return are stopped', (t) => {
  const s = tempSession(t);
  s.play({ input: 'wait:1' });
  s.timeline.host = { ...s.host, guard: (fn, ms) => makeQuick(s, fn, ms) };
  assert.throws(() => s.play({ input: 'wait:1', until: '(() => { for (;;); })()' }), /didn't return/);
  assert.throws(() => s.whatif({ inputs: ['wait:1'], watch: ['(() => { for (;;); })()'] }), /didn't return/);
});

test('nothing is written through a link that leaves the project', async (t) => {
  const root = tempProject(t), outside = path.join(tempDir(t), 'outside'), ws = new Workspace(root);
  fs.mkdirSync(outside);
  link(outside, path.join(root, 'dist')); link(outside, path.join(root, '.runback')); link(outside, path.join(root, 'sounds'));
  await assert.rejects(ws.call('export'), /leads outside the project/);
  assert.throws(() => ws.session.play({ input: 'wait:1' }), /leads outside the project/);
  assert.throws(() => ws.session.edit({ changes: [{ file: 'sounds/a.json', json: { wave: 'sine' } }] }), /leads outside the project/);
  const studio = await startStudio(root), page = await (await fetch(studio.url)).text(), token = /content="([\w-]{20,})"/.exec(page)?.[1] || /token[^\w-]+([\w-]{20,})/.exec(page)[1];
  const r = await fetch(`${studio.url}api/takes`, { method: 'POST', headers: { 'x-runback': token }, body: JSON.stringify({ scene: 'main', seed: 1, plan: 'right' }) });
  await studio.close();
  assert.equal(r.status, 400);
  assert.deepEqual(fs.readdirSync(outside), []);
});
test('an exported script with Windows line endings matches its own security policy', (t) => {
  const root = tempProject(t);
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'scripts/s.js'), 'export function start(self) {\r\n  self.state.t = `a\r\nb`;\r\n}\r\n');
  const { html } = exportHtml(new Project(root).ready), code = /<script>([\s\S]*)<\/script>/.exec(html)[1];
  assert.ok(!html.includes('\r'));
  assert.ok(html.includes(`'sha256-${createHash('sha256').update(code.replace(/\r\n?/g, '\n')).digest('base64')}'`));
});
test('a model whose nodes multiply or loop is refused quickly', (t) => {
  const dir = tempDir(t), file = path.join(dir, 'm.gltf'), t0 = Date.now();
  fs.writeFileSync(file, JSON.stringify({ nodes: Array.from({ length: 40 }, (_, i) => (i < 39 ? { children: [i + 1, i + 1] } : {})), scenes: [{ nodes: [0] }] }));
  assert.throws(() => importGltf(file), /nodes/);
  fs.writeFileSync(file, JSON.stringify({ nodes: [{ children: [0] }], scenes: [{ nodes: [0] }] }));
  assert.throws(() => importGltf(file), /nodes/);
  assert.ok(Date.now() - t0 < 2000);
});
test('images are limited in total, before they are decoded', (t) => {
  const root = tempProject(t, '2d'), side = 4096, dir = path.join(root, 'sprites');
  const crc = (b) => {
    let c = ~0;
    for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return ~c >>> 0;
  };
  const chunk = (type, d) => {
    const b = Buffer.concat([Buffer.from(type), d]), o = Buffer.alloc(8 + b.length);
    o.writeUInt32BE(d.length);
    b.copy(o, 4);
    o.writeUInt32BE(crc(b), 4 + b.length);
    return o;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(side, 0); head.writeUInt32BE(side, 4); head[8] = 8;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc((side + 1) * side), { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 20; i++) fs.writeFileSync(path.join(dir, `p${i}.png`), png);
  const p = new Project(root), kept = Object.values(p.bundle.sprites).filter((s) => s.decoded?.w === side);
  assert.match(p.problems.map((x) => x.msg).join('\n'), /million pixels/);
  assert.equal(kept.length, 2, 'only as many as fit into the limit are decoded'); assert.equal(p.problems.length, 18);
});

const serve = async (lines) => {
  const input = new PassThrough(), out = [], server = serveStdio({ call: async (n) => ({ text: n }), version: '1' }, input, { write: (s) => out.push(JSON.parse(s)) });
  for (const l of lines) input.write(l);
  input.end();
  await server;
  return out;
};
test('messages that are not requests never stop the server', async () => {
  const out = await serve(['5\n', 'true\n', '"x"\n', 'null\n', '[]\n', '{"jsonrpc":"2.0","id":1,"method":"ping"}\n']);
  assert.deepEqual(out.at(-1), { jsonrpc: '2.0', id: 1, result: {} });
  assert.ok(out.slice(0, -1).every((r) => r.id === null && r.error.code === -32600));
});
test('an oversized message is answered with an error for its id', async () => {
  const big = 'x'.repeat(8 * 1024 * 1024);
  const out = await serve(['{"jsonrpc":"2.0","id":7,"method":"ping","params":{"p":"', big, big, big, big, big, '"}}\n', '{"jsonrpc":"2.0","id":8,"method":"ping"}\n']);
  assert.deepEqual(out.map((r) => [r.id, r.error?.code]), [[7, -32600], [8, undefined]]);
  assert.match(out[0].error.message, /over 32 MB/);
});
test('tools that evaluate expressions do not claim to be read-only', () => {
  const readOnly = TOOLS.filter((x) => x.annotations.readOnlyHint).map((x) => x.name);
  for (const n of ['inspect', 'whatif', 'explore', 'play']) assert.ok(!readOnly.includes(n), n);
  assert.ok(readOnly.includes('guide') && readOnly.includes('read'));
});
test('the command line splits actions outside parentheses', async (t) => {
  const root = tempProject(t), out = [], code = await main(['explore', '--project', root, '--goal', "w.tick > 3", '--seconds', '2', '--actions', 'move(0.5,0),jump right+jump'], { out: (s) => out.push(s), err: (s) => out.push(s) });
  assert.equal(code, 0, out.join('\n'));
});
