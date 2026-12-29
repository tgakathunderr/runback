import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { accept } from '../src/node/websocket.js';
import { startHost, Lobby, versionOf } from '../src/node/serve.js';
import { Project } from '../src/node/project.js';
import { Session } from '../src/node/session.js';
import { Workspace } from '../src/node/workspace.js';
import { main } from '../src/node/cli.js';
import { makeHost } from '../src/node/host.js';
import { exportHtml } from '../src/node/bundle.js';
import { keyMaps, Controls } from '../src/web/controls.js';
import { usesPointer } from '../src/core/input.js';
import { Online } from '../src/net/online.js';
import { Sim } from '../src/core/sim.js';
import { bundle, GROUND } from './helpers.js';
import { tempProject } from './tmp.js';

const until = async (ok, ms = 5000) => { for (const end = Date.now() + ms; !ok(); await new Promise((r) => { setTimeout(r, 5); })) if (Date.now() > end) throw new Error('waited too long'); };
const KEY = 'dGhlIHNhbXBsZSBub25jZQ==';

/** A server that repeats what it hears, and a bare socket to misbehave with. */
async function echo(t, options = {}) {
  const heard = [], server = http.createServer();
  server.on('upgrade', (req, socket, head) => { const c = accept(req, socket, head, { onMessage: (m) => { heard.push(m); c.send(m); }, onClose: () => heard.push('closed'), ...options }); });
  await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
  const { port } = server.address(), open = [];
  t.after(() => { open.forEach((s) => s.destroy()); server.closeAllConnections(); server.close(); });
  const raw = async (extra = {}) => {
    const s = net.connect(port, '127.0.0.1'), got = { data: Buffer.alloc(0), ended: false }; open.push(s);
    s.on('data', (d) => { got.data = Buffer.concat([got.data, d]); }); s.on('close', () => { got.ended = true; }); s.on('error', () => {});
    const h = { Upgrade: 'websocket', Connection: 'keep-alive, Upgrade', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': KEY, ...extra };
    s.write(`GET / HTTP/1.1\r\nHost: x\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`);
    await until(() => got.data.includes('\r\n\r\n'));
    const head = got.data.toString('latin1'); got.data = got.data.subarray(got.data.indexOf('\r\n\r\n') + 4);
    return { s, got, head };
  };
  return { port, heard, raw };
}
/** A frame as a client sends it. */
function frame(op, data, { last = true, masked = true } = {}) {
  const d = Buffer.from(data), mask = Buffer.from([1, 2, 3, 4]), n = d.length, len = n < 126 ? [n] : [126, n >> 8, n & 255];
  return Buffer.concat([Buffer.from([(last ? 0x80 : 0) | op, len[0] | (masked ? 0x80 : 0), ...len.slice(1)]), masked ? mask : Buffer.alloc(0), masked ? d.map((x, i) => x ^ mask[i & 3]) : d]);
}
const codeOf = (b) => { const at = b.indexOf(0x88); return at < 0 ? 0 : b.readUInt16BE(at + 2); };

test('the WebSocket handshake follows the standard, and other requests are turned down', async (t) => {
  const { raw } = await echo(t);
  assert.match((await raw()).head, /^HTTP\/1\.1 101 [\s\S]*Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK\+xOo=/);
  assert.match((await raw({ 'Sec-WebSocket-Version': '8' })).head, /^HTTP\/1\.1 400/);
  assert.match((await raw({ 'Sec-WebSocket-Key': 'short' })).head, /^HTTP\/1\.1 400/);
});
test('messages arrive whole, long or in pieces, with pings in between', async (t) => {
  const { port, raw, heard } = await echo(t), ws = new WebSocket(`ws://127.0.0.1:${port}/`), back = [], long = 'ä'.repeat(20000);
  ws.onmessage = (e) => back.push(e.data);
  await until(() => ws.readyState === 1); ws.send('hi'); ws.send(long); await until(() => back.length === 2); assert.deepEqual(back, ['hi', long]); ws.close(); await until(() => heard.includes('closed'));
  const { s, got } = await raw(), whole = Buffer.concat([frame(1, 'one ', { last: false }), frame(9, 'yo'), frame(0, 'two')]);
  for (const b of whole) s.write(Buffer.from([b]));
  await until(() => heard.includes('one two')); await until(() => got.data.includes(Buffer.from([0x8a, 2, 0x79, 0x6f]))); // the ping was answered
});
test('broken or oversized frames end the connection with a reason', async (t) => {
  const { raw } = await echo(t, { maxMessage: 1000 });
  for (const [what, code, ...frames] of [['unmasked', 1002, frame(1, 'x', { masked: false })], ['binary', 1003, frame(2, 'x')], ['too long', 1009, frame(1, 'x'.repeat(1001))], ['too long in pieces', 1009, frame(1, 'x'.repeat(600), { last: false }), frame(0, 'x'.repeat(600))],
    ['nested', 1002, frame(1, 'x', { last: false }), frame(1, 'y')], ['not text', 1007, frame(1, [0xff, 0xfe])], ['extension bits', 1002, Buffer.from([0xc1, 0x80, 0, 0, 0, 0])], ['long ping', 1002, frame(9, 'x'.repeat(126))]]) {
    const { s, got } = await raw(); s.write(Buffer.concat(frames)); await until(() => got.ended || codeOf(got.data)); assert.equal(codeOf(got.data), code, what);
  }
});

test('what a hostile client sends ends its own connection and nothing else', async (t) => {
  const failed = [], { raw, heard, port } = await echo(t, { onMessage: (m) => { heard.push(m); if (m === 'bad') throw new Error('oops'); }, onError: (e) => failed.push(e.message), maxMessage: 1000 });
  const early = net.connect(port, '127.0.0.1'); t.after(() => early.destroy());
  early.write(Buffer.concat([Buffer.from(`GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${KEY}\r\n\r\n`), frame(1, 'early')]));
  await until(() => heard.includes('early'));
  const a = await raw(); a.s.write(frame(1, 'bad')); await until(() => codeOf(a.got.data)); assert.equal(codeOf(a.got.data), 1011); assert.deepEqual(failed, ['oops']);
  const b = await raw(); b.s.write(Buffer.concat([frame(1, 'x', { last: false }), ...Array.from({ length: 500 }, () => frame(0, '', { last: false }))])); await until(() => codeOf(b.got.data)); assert.equal(codeOf(b.got.data), 1009, 'empty pieces add up too');
  const c = await raw(); c.s.write(frame(8, '')); for (let i = 0; i < 50; i++) c.s.write(Buffer.alloc(1e5)); await until(() => c.got.ended);
  const d = await raw(); d.s.write(frame(1, 'still here')); await until(() => heard.includes('still here'));
});

const PARTY = "export const on = {\n  joined(self, w, n) { w.spawn('hero', {pos: [n * 2 - 3, 1, 0], character: {player: n}}, 'hero' + n); },\n  left(self, w, n) { w.destroy('hero' + n); },\n};\n";
function partyProject(t, config = {}) {
  const root = tempProject(t), put = (f, x) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), typeof x === 'string' ? x : JSON.stringify(x)); };
  for (const d of ['scenes', 'scripts', 'prefabs', 'tests']) fs.rmSync(path.join(root, d), { recursive: true, force: true });
  put('runback.json', { name: 'Party', players: 2, main: 'main', ...config }); put('scripts/party.js', PARTY); put('prefabs/hero.json', { mesh: 'capsule', character: {} });
  put('scenes/main.json', { entities: { ground: GROUND, cam: { camera: { look: [0, 0, 0] }, pos: [0, 5, 12] }, game: { script: 'party' } } });
  return root;
}
/** Someone playing over a real connection. */
function visitor(t, url, version, room = '') {
  const ws = new WebSocket(`${url.replace('http', 'ws')}room`), me = { ws, got: [], code: 0 };
  ws.onclose = (e) => { me.code = e.code; }; ws.onopen = () => ws.send(JSON.stringify({ t: 'join', room, game: version }));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); me.got.push(m); if (me.game && m.t !== 'no') me.game.receive(m); };
  t.after(() => ws.close());
  return me;
}
test('two people meet over real connections, stay in step, and the agent gets the match', async (t) => {
  const root = partyProject(t), host = await startHost(root), b = new Project(root).ready, version = versionOf(b);
  t.after(() => host.close());
  const page = await fetch(host.url), html = await page.text();
  assert.equal(page.headers.get('x-frame-options'), 'DENY'); assert.ok(html.includes(version)); assert.match(html, /connect-src 'self'/); assert.equal((await fetch(`${host.url}etc`)).status, 404);
  const play = (me) => { me.game = new Online({ config: b.config, start: (m) => new Sim({ bundle: b, host: makeHost(), ...m }), send: (m) => me.ws.readyState === 1 && me.ws.send(JSON.stringify(m)), now: () => performance.now() }); return me; };
  const one = play(visitor(t, host.url, version)); await until(() => one.game.sim);
  const { room } = one.got[0]; assert.match(room, /^[A-Z]{6}$/);
  const two = play(visitor(t, host.url, version, room)); await until(() => two.game.sim);
  let last = performance.now();
  const loop = setInterval(() => { const now = performance.now(), dt = (now - last) / 1000; last = now; one.game.update(dt, () => ({ move: [1, 0] })); two.game.update(dt, () => ({ move: [0, 1] })); }, 16);
  t.after(() => clearInterval(loop));
  await until(() => one.game.agreed > 200 && two.game.agreed > 200, 10000); clearInterval(loop);
  assert.deepEqual([one.game.you, two.game.you, one.game.error, two.game.error], [1, 2, '', '']);
  const at = Math.min(one.game.agreed, two.game.agreed), replay = (g) => { const s = new Sim({ bundle: b, host: makeHost(), ...g.match }); while (s.tick < at) s.step(g.truth[s.tick]); return s.world; };
  assert.equal(replay(one.game).hash(), replay(two.game).hash()); assert.ok(replay(one.game).get('hero1').pos[0] > 1);
  const third = visitor(t, host.url, version, room); await until(() => third.code); assert.match(third.got[0].why, /full/);
  host.lobby.rooms.get(room).time += 5; one.ws.close(); two.ws.close(); await until(() => !host.lobby.rooms.size);
  const s = new Session(new Project(root)); assert.match(s.sync(), new RegExp(`match-${room}`)); assert.ok(s.timeline.branches.get(`match-${room}`).inputs.length >= at);
});
test('pages from elsewhere, other versions and floods are kept out', async (t) => {
  const root = partyProject(t), host = await startHost(root), version = versionOf(new Project(root).ready); t.after(() => host.close());
  const { port } = new URL(host.url), ask = (origin, to = '/room') => new Promise((ok) => {
    const r = http.request({ port, host: '127.0.0.1', path: to, headers: { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': 13, 'Sec-WebSocket-Key': KEY, ...(origin ? { Origin: origin } : {}) } });
    r.on('response', (x) => { x.resume(); ok(x.statusCode); }); r.on('upgrade', (x, s) => { s.destroy(); ok(x.statusCode); }); r.end();
  });
  assert.deepEqual([await ask('https://evil.example'), await ask(), await ask(`http://127.0.0.1:${port}`), await ask(`http://127.0.0.1:${port}`, '/x')], [403, 101, 101, 404]);
  const flood = visitor(t, host.url, version); await until(() => flood.got.length);
  for (let i = 0; i < 2000; i++) flood.ws.send('{"t":"ping","at":1}'); await until(() => flood.code); assert.equal(flood.code, 1008);
});
test('odd requests, made-up names and idle connections do not trouble the server', async (t) => {
  const root = partyProject(t), host = await startHost(root), { port } = new URL(host.url); t.after(() => host.close());
  const say = (text) => new Promise((ok) => { const s = net.connect(port, '127.0.0.1'); let got = ''; s.on('data', (d) => { got += d; }); s.on('close', () => ok(got.split('\r\n')[0])); s.on('error', () => {}); s.write(text); });
  const get = (to, name = `localhost:${port}`) => say(`GET ${to} HTTP/1.1\r\nHost: ${name}\r\nConnection: close\r\n\r\n`);
  assert.deepEqual([await get('//['), await get('/?x=1'), await get('/', 'rebound.example')].map((x) => x.slice(9, 12)), ['404', '200', '404']);
  const started = Date.now(), wrong = visitor(t, host.url, host.lobby.version, 'QQQQQQ'); await until(() => wrong.code); assert.match(wrong.got[0].why, /no room QQQQQQ/); assert.ok(Date.now() - started > 900, 'guessing codes is slow');
});
test('a lobby explains why someone cannot join', () => {
  const b = bundle({ ground: GROUND }, { config: { players: 2 } }), lobby = new Lobby(b), knock = (m) => { const p = { said: [], shut: false, conn: { send: (x) => p.said.push(x), close: () => { p.shut = true; } } }; lobby.receive(p, m); return p; };
  const { version } = lobby, why = (m) => { const p = knock(m); assert.ok(p.shut); return p.said[0].why; };
  assert.match(why({ t: 'join', game: 'old', room: '' }), /different version/); assert.match(why({ t: 'join', game: version, room: 'ABCDEF' }), /no room ABCDEF/); assert.match(why({ t: 'join', game: version, room: '<b>' }), /with that code/);
  for (const odd of [{ t: 'in', n: 1, f: {} }, null, 7, 'join', [], [{ t: 'join' }]]) assert.deepEqual(knock(odd).said, []);
  for (const room of [{ toString: 1, valueOf: 1 }, 5, null, undefined, ['ABCDEF']]) assert.match(why({ t: 'join', game: version, room }), /not a room code/);
  const a = knock({ t: 'join', game: version, room: '' }); lobby.receive(a, { t: 'join', game: version, room: '' }); assert.equal(a.said.length, 1); assert.equal(lobby.rooms.size, 1);
  lobby.receive(a, { t: 'ping', at: 5 }); assert.equal(a.said[1].sent, 5); lobby.leave(a); lobby.leave(a); assert.equal(lobby.rooms.size, 0);
  assert.match((() => { const solo = new Lobby(bundle({})), p = { said: [], conn: { send: (x) => p.said.push(x), close() {} } }; solo.receive(p, { t: 'join', game: solo.version, room: '' }); return p.said[0].why; })(), /one player/);
});
test('the host command explains itself and starts again with the newest files', async (t) => {
  const root = partyProject(t), ws = new Workspace(root); t.after(() => ws.close());
  const { text } = await ws.call('host', {}); assert.match(text, /http:\/\/127\.0\.0\.1:\d+\/[\s\S]*Up to 2 people[\s\S]*Only this computer/);
  const first = ws.gameServer.lobby.version; fs.writeFileSync(path.join(root, 'scripts/party.js'), `${PARTY}// newer\n`);
  await ws.call('host', {}); assert.notEqual(ws.gameServer.lobby.version, first);
  fs.writeFileSync(path.join(root, 'runback.json'), JSON.stringify({ players: 2, main: 'nope' })); await assert.rejects(ws.call('host', {}), /before letting people in/);
});
test('stopping the server ends the command and keeps the matches that were running', async (t) => {
  const root = partyProject(t), version = versionOf(new Project(root).ready), said = [];
  const code = await main(['host', '--project', root], { out: (x) => said.push(x), until: async () => {
    const [url] = /http:\S+/.exec(said[0]), me = visitor(t, url, version);
    await until(() => me.got.some((m) => m.t === 'f')); me.ws.send(JSON.stringify({ t: 'ping', at: 1 })); await new Promise((r) => { setTimeout(r, 5200); });
  } });
  assert.equal(code, 0); assert.equal(fs.readdirSync(path.join(root, '.runback/takes')).length, 1);
});
test('exported copies may talk only to the server the game names', () => {
  const page = (config) => exportHtml(bundle({ ground: GROUND }, { config })).html;
  assert.ok(!page({}).includes('connect-src')); assert.match(page({ players: 2, server: 'wss://play.example.com/x' }), /connect-src 'self' wss:\/\/play\.example\.com"/);
});
test('people at one device each get keys, and gamepads go to those without', (t) => {
  const on = {}, target = { addEventListener: (k, f) => { on[k] = f; }, removeEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }) }, pad = (x, ...pressed) => ({ axes: [x, 0], buttons: [0, 1, 2].map((i) => ({ pressed: pressed.includes(i) })) });
  globalThis.window = target; t.after(() => { delete globalThis.window; delete navigator.getGamepads; });
  const c = new Controls(target, () => null, { players: 3 }, { players: 3 }), key = (code) => on.keydown({ code, target: {}, preventDefault() {} });
  key('KeyD'); key('ArrowLeft'); key('Enter'); assert.deepEqual(c.frame(), { move: [1, 0], p2: { move: [-1, 0], jump: true } });
  c.release(); navigator.getGamepads = () => [null, pad(1), pad(-1, 0)]; assert.deepEqual(c.frame(), { p3: { move: [1, 0] }, move: [-1, 0], jump: true });
  assert.deepEqual(keyMaps({ inputs: { go: ['KeyG'] }, keys: { 2: { go: ['KeyH'] } } }, 3), [{ go: ['KeyG'] }, { go: ['KeyH'] }, {}]);
  assert.equal(usesPointer(bundle({}, { scripts: { a: 'const p = w.aim(0);' } })), true); assert.equal(usesPointer(bundle({}, { scripts: { a: 'w.claim();' } })), false);
});
