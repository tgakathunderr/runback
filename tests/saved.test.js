import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Sim } from '../src/index.js';
import { checkProject } from '../src/core/project.js';
import { runTest } from '../src/agent/check.js';
import { earOf, heard, humming } from '../src/render/ears.js';
import { Project } from '../src/node/project.js';
import { encodeWav } from '../src/node/wav.js';
import { main } from '../src/node/cli.js';
import { Keep } from '../src/web/keep.js';
import { bundle, sim, run, near, errorsIn, FLAT } from './helpers.js';
import { tempDir, tempSession } from './tmp.js';

const COUNT = { count: "export function start(self, w) { w.saved.visits = (w.saved.visits ?? 0) + 1; if (w.saved.visits > 2) w.win('welcome back'); }" };

test('w.saved starts the way the last visit left it and survives a change of scene', () => {
  const b = { ...bundle({ door: { script: 'count' } }, { scripts: COUNT }), scenes: { main: { entities: { door: { script: 'count' } } }, next: { entities: { door: { script: 'count' } } } } };
  const first = new Sim({ bundle: b }), before = { visits: 0 }; first.step({}); assert.equal(first.world.saved.visits, 1);
  first.world.nextScene = 'next'; run(first, 2); assert.deepEqual([first.world.scene, first.world.saved.visits], ['next', 2]);
  const again = new Sim({ bundle: b, saved: first.world.saved }); again.step({}); assert.equal(again.world.outcome.result, 'win'); assert.equal(first.world.saved.visits, 2, 'the two games share nothing');
  new Sim({ bundle: b, saved: before }).step({}); assert.equal(before.visits, 0);
});
test('a sound can be higher or lower, and an engine changes its pitch while it runs', () => {
  const sounds = { hum: { loop: true }, step: {} }, s = sim({ motor: { sound: { play: 'hum', loop: true, pitch: 0.5 }, script: 'rev' } }, { sounds, scripts: { rev: 'export function update(self, w) { self.sound.pitch += 0.5; w.sound("step", { pitch: 1.2 }); w.sound("step"); }' } });
  s.step({}); assert.equal(humming(s.world).get('hum').pitch, undefined, 'as it was made'); assert.deepEqual(s.world.log.filter((l) => l.sound === 'step').map((l) => l.pitch), [1.2, undefined]); s.step({}); assert.equal(humming(s.world).get('hum').pitch, 1.5);
  const odd = sim({ a: { script: 'odd' } }, { sounds, scripts: { odd: 'export function update(self, w) { w.sound("step", { pitch: 0 }); }' } }); odd.step({}); assert.match(errorsIn(odd.world.log)[0], /pitch.*between/);
  const tune = sim({ a: { script: 'dj' } }, { sounds, scripts: { dj: 'export function start(self, w) { w.sound("hum", { pitch: 2 }); }' } }); tune.step({}); assert.equal(humming(tune.world).get('hum').pitch, 2);
});
test('what is saved rewinds and counts as state', () => {
  const s = sim({ a: { script: 'count' } }, { scripts: COUNT }), empty = s.snapshot(), h = s.world.hash(); s.step({}); const one = s.snapshot();
  s.world.saved.visits = 9; const nine = s.world.hash(); s.restore(one); assert.equal(s.world.saved.visits, 1); assert.notEqual(s.world.hash(), nine); s.restore(empty); assert.deepEqual([s.world.saved, s.world.hash()], [{}, h]);
});
test('saving something that only exists in this run is an error that says what to do', () => {
  const bad = (code) => errorsIn(run(sim({ a: { script: 'x' } }, { scripts: { x: `export function start(self, w) { ${code} }` } }), 2))[0] || '';
  assert.match(bad('w.saved.hero = self;'), /w\.saved\.hero \(the entity a\) can't be kept[\s\S]*plain data/); assert.match(bad('w.saved = { best: [1, NaN] };'), /w\.saved\.best\[1\] \(NaN\)/); assert.match(bad('w.saved = 5;'), /w\.saved is an object/);
  assert.match(bad('const a = [1]; w.saved.a = a; a.push(a);'), /w\.saved\.a\[1\] \(which contains itself\)/); assert.equal(bad('const a = [1]; w.saved.a = a; w.saved.b = a;'), '', 'twice the same is fine');
  assert.equal(bad("w.saved = { level: 3, names: ['a'], last: null };"), '');
});
test('tests and sessions can begin as someone who has played before', (t) => {
  const b = { ...bundle({ a: { script: 'count' } }, { scripts: COUNT }), tests: { back: { saved: { visits: 2 }, play: 'wait:2', expect: "w.outcome === 'win'" }, fresh: { play: 'wait:2', expect: 'w.saved.visits === 1' }, odd: { saved: [1], play: 'wait' } } };
  assert.ok(runTest(b, 'back').ok && runTest(b, 'fresh').ok); assert.match(checkProject(b).errors.map((e) => e.msg).join(), /saved is what w\.saved holds/);
  const s = tempSession(t); s.play({ saved: { level: 3 }, input: 'wait:5' }); assert.equal(s.inspect({ what: ['w.saved.level'] }).text.includes('3'), true);
  s.runback({ to: 2 }); assert.equal(s.timeline.sim.world.saved.level, 3); s.play({ input: 'wait:5' }); assert.deepEqual(s.timeline.branches.get('run1').saved, { level: 3 });
  const file = JSON.parse(fs.readFileSync(path.join(s.project.root, '.runback', 'session.json'), 'utf8')); assert.deepEqual([file.saved, file.branches.run1.saved], [{ level: 3 }, { level: 3 }]); assert.throws(() => s.play({ saved: 'x' }), /saved is what/);
});
test('the browser keeps what was saved, and lives with storage that is broken, full or missing', (t) => {
  const store = new Map(), warned = [], { warn } = console; t.after(() => { console.warn = warn; delete globalThis.localStorage; }); console.warn = (m) => warned.push(m);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, x) => { if (x.length > 50) throw new Error('full'); store.set(k, x); } } });
  const k = new Keep('com.a.b'); assert.deepEqual(k.read(), {}); k.write({}); assert.equal(store.size, 0, 'nothing to keep yet'); k.write({ best: 3 }); assert.deepEqual([new Keep('com.a.b').read(), new Keep('other').read()], [{ best: 3 }, {}]);
  store.set('runback:com.a.b', '{oops'); assert.deepEqual(new Keep('com.a.b').read(), {}); store.set('runback:com.a.b', '[1]'); assert.deepEqual(new Keep('com.a.b').read(), {}); k.write({ long: 'x'.repeat(60) }); assert.equal(warned.length, 2);
  const none = new Keep(''); none.write({ best: 1 }); assert.deepEqual(none.read(), {}); assert.equal(store.size, 1);
});

test('sounds fade with distance from what the camera follows, and come from their side', () => {
  const s = sim({ hero: { pos: [10, 0, 0] }, cam: { camera: { follow: 'hero', offset: [0, 5, 9] } } }), ear = earOf(s.world);
  const at = (x, range = 20) => heard(ear, { pos: [10 + x, 0, 0], range, volume: 0.8 });
  assert.deepEqual(at(0), { volume: 0.8, pan: 0 }); assert.ok(near(at(10).volume, 0.2)); assert.equal(at(25).volume, 0); assert.deepEqual(heard(ear, { volume: NaN }), { volume: 0, pan: 0 }); assert.ok(at(10).pan > 0.5 && at(-10).pan < -0.5); assert.deepEqual(heard(ear, { pos: [99, 0, 0], volume: 0.5 }), { volume: 0.5, pan: 0 });
  const flat = sim({ cam: { camera: {}, pos: [0, 0, 10] } }, { settings: FLAT }); assert.ok(near(heard(earOf(flat.world), { pos: [0, 0, 0], range: 5 }).volume, 1), 'depth means nothing in 2D'); assert.equal(earOf(sim({}).world), null);
});
test('repeating sounds follow the world: they end with their entity and go on into the next scene', () => {
  const sounds = { theme: { notes: 'C4', loop: true }, hum: { freq: 50 } }, scenes = { main: { entities: { m: { sound: 'theme' }, fan: { sound: { play: 'hum', loop: true, range: 8 }, pos: [3, 0, 0] }, beep: { sound: 'hum' } } }, two: { entities: { other: { sound: 'theme' } } } };
  const s = new Sim({ bundle: { ...bundle({}, { sounds }), scenes } }); s.step({});
  const now = humming(s.world), fan = s.world.get('fan'); assert.deepEqual([...now.keys()], ['theme', `${fan.id}:hum`]); assert.deepEqual(now.get(`${fan.id}:hum`).pos, [3, 0, 0]);
  s.world.destroy(fan); s.step({}); assert.deepEqual([...humming(s.world).keys()], ['theme']); s.world.nextScene = 'two'; s.step({}); assert.deepEqual([s.world.scene, ...humming(s.world).keys()], ['two', 'theme'], 'also in the very first moment of the scene');
});
test('a tune that a script starts belongs to the world: it rewinds, ends with the scene and can be ended', () => {
  const sounds = { theme: { notes: 'C4', loop: true }, boss: { notes: 'E4', loop: true }, beep: { freq: 9 } };
  const scripts = { dj: "export function start(self, w) { w.sound('theme', { volume: 0.5 }); w.sound('beep'); }\nexport const on = { boss(self, w) { w.sound('theme', { volume: 0 }); w.sound('boss', { pos: [3, 0, 0], range: 9 }); } };" };
  const s = new Sim({ bundle: { ...bundle({}, { sounds, scripts }), scenes: { main: { entities: { a: { script: 'dj' } } }, two: { entities: {} } } } }), keys = () => [...humming(s.world).keys()];
  s.step({}); assert.deepEqual([...humming(s.world)], [['theme', { sound: 'theme', volume: 0.5, range: 0, pos: null }]], 'from the very first tick, and only what repeats');
  const early = s.snapshot(), h = s.world.hash(); s.world.queue.push({ name: 'boss', data: null, to: 0 }); s.step({});
  assert.deepEqual([...humming(s.world)], [['boss', { sound: 'boss', volume: 1, range: 9, pos: [3, 0, 0] }]]);
  s.restore(early); assert.deepEqual([keys(), s.world.hash()], [['theme'], h]); s.world.nextScene = 'two'; run(s, 2); assert.deepEqual(keys(), []);
});
test('the browser starts repeating sounds once, bridges a reloaded scene and lets go of what ended', async (t) => {
  const made = [], heardOn = {}, node = () => ({ connect: (x) => x, disconnect() {}, gain: { setTargetAtTime() {} }, pan: { setTargetAtTime() {} } });
  class AudioContext { constructor() { this.state = 'suspended'; this.sampleRate = 8000; this.currentTime = 0; } createGain() { return node(); } createStereoPanner() { return node(); } createBuffer() { return { copyToChannel() {} }; } async resume() { this.state = 'running'; } async suspend() { this.state = 'suspended'; } async close() { this.state = 'closed'; } }
  class AudioBufferSourceNode { constructor(ctx, o) { Object.assign(this, o, { stopped: false, playbackRate: { value: o.playbackRate, setTargetAtTime(x) { this.value = x; } } }); made.push(this); } connect() {} start() {} stop() { this.stopped = true; this.onended?.(); } }
  const fake = { AudioContext, AudioBufferSourceNode, document: { hidden: false, addEventListener: (k, f) => { heardOn[k] = f; }, removeEventListener: (k) => { delete heardOn[k]; } } }; Object.assign(globalThis, fake); t.after(() => { for (const k of Object.keys(fake)) delete globalThis[k]; });
  const { Speaker } = await import('../src/web/speaker.js'), sounds = { theme: { notes: 'C4', loop: true } }, scripts = { dj: "export function start(self, w) { w.sound('theme'); }" };
  const s = new Sim({ bundle: { ...bundle({}, { sounds, scripts }), scenes: { main: { entities: { a: { script: 'dj' } } }, two: { entities: {} } } } }), sp = new Speaker(s.bundle), frame = async () => { s.step({}); for (const l of s.world.log) if (l.type === 'sound') sp.play(l); sp.follow(s.world, 1); await new Promise((ok) => setTimeout(ok, 5)); };
  await frame(); assert.equal(made.length, 0, 'silent until somebody touches the game'); heardOn.pointerup(); await frame(); assert.deepEqual([made.length, made[0].loop, sp.ctx.state], [1, true, 'running']);
  s.world.tunes = { theme: { ...s.world.tunes.theme, pitch: 1.5 } }; sp.follow(s.world, 1); assert.equal(made[0].playbackRate.value, 1.5, 'the pitch changes while it plays');
  for (const [pitch, is] of [[NaN, 1], [99, 8], [-1, 0.1]]) { s.world.tunes = { theme: { ...s.world.tunes.theme, pitch } }; sp.follow(s.world, 1); assert.equal(made[0].playbackRate.value, is); }
  s.world.nextScene = 'main'; for (let i = 0; i < 4; i++) await frame(); assert.deepEqual([made.length, made[0].stopped], [1, false], 'the same scene again');
  s.world.nextScene = 'two'; for (let i = 0; i < 8; i++) await frame(); assert.deepEqual([made.length, made[0].stopped, sp.loops.size], [1, true, 0]);
  sp.dispose(); assert.deepEqual(Object.keys(heardOn), []); assert.equal(sp.ctx.state, 'closed');
});
test('the browser computes a long tune between pictures and a short sound does not wait for it', async (t) => {
  const done = [], param = { setTargetAtTime() {} }, node = () => ({ connect: (x) => x, disconnect() {}, gain: param, pan: param });
  class AudioContext { state = 'running'; sampleRate = 44100; currentTime = 0; createGain() { return node(); } createStereoPanner() { return node(); } createBuffer(_, length) { return { copyToChannel() { done.push(length); } }; } async resume() {} async suspend() {} async close() {} }
  class AudioBufferSourceNode { connect() {} start() {} stop() {} }
  const fake = { AudioContext, AudioBufferSourceNode, document: { hidden: false, addEventListener() {}, removeEventListener() {} } }; Object.assign(globalThis, fake); t.after(() => { for (const k of Object.keys(fake)) delete globalThis[k]; });
  const { Speaker } = await import('../src/web/speaker.js'), sp = new Speaker({ sounds: { theme: { notes: 'C4:60', loop: true }, beep: { time: 0.1 } } }); sp.touched = true; assert.ok(sp.on);
  let turns = 0; const tune = sp.buffer('theme'), count = setInterval(() => { turns++; }, 1); t.after(() => clearInterval(count)); await sp.buffer('beep'); assert.deepEqual(done, [4410], 'the beep is ready first');
  await tune; assert.equal(done.length, 2); assert.ok(turns >= 3, `the page got ${turns} turns in between`); sp.dispose();
});
test('sounds are worked on while nothing else goes on, and on a busy device now and then all the same', async (t) => {
  const asked = []; let busy = false;
  class AudioContext { state = 'running'; sampleRate = 44100; createBuffer(_, length) { return { length, copyToChannel() {} }; } async resume() {} async suspend() {} async close() {} }
  const requestIdleCallback = (fn, opts) => { asked.push(opts.timeout); setImmediate(() => fn({ didTimeout: busy, timeRemaining: () => (busy ? 0 : 2) })); };
  const fake = { AudioContext, requestIdleCallback, document: { hidden: false, addEventListener() {}, removeEventListener() {} } }; Object.assign(globalThis, fake); t.after(() => { for (const k of Object.keys(fake)) delete globalThis[k]; });
  const { Speaker } = await import('../src/web/speaker.js'), sp = new Speaker({ sounds: { one: { notes: 'C4:8' }, two: { notes: 'C4:8' } } }); sp.touched = true; assert.ok(sp.on);
  const all = (await sp.buffer('one')).length, calm = asked.length; assert.ok(all > 44100 && calm >= 1); busy = true;
  assert.equal((await sp.buffer('two')).length, all); assert.ok(asked.length > calm && asked.every((x) => x === 50), 'it waits for 50 ms at most'); sp.dispose();
});
test('sounds with a place carry it in the log', () => {
  const log = run(sim({ a: { script: 'x', pos: [4, 0, 0] }, b: { sound: { play: 'hum', range: 6 }, pos: [1, 0, 0] } }, { sounds: { hum: {} }, scripts: { x: "export function start(self, w) { w.sound('hum', { pos: self }); w.sound('hum'); }" } }), 1).filter((l) => l.type === 'sound');
  assert.deepEqual(log.map((l) => [l.pos, l.range]), [[[4, 0, 0], 30], [undefined, undefined], [[1, 0, 0], 6]]);
});
test('recordings can be used like any other sound', async (t) => {
  const s = tempSession(t), { root } = s.project, put = (f, data) => { fs.mkdirSync(path.join(root, 'sounds'), { recursive: true }); fs.writeFileSync(path.join(root, 'sounds', f), data); }, wav = encodeWav(new Float32Array(4410));
  put('bell.wav', wav); put('bell.json', '{"volume": 0.5}'); const p = new Project(root); assert.deepEqual(p.check().errors, []); assert.deepEqual([p.bundle.sounds.bell.volume, Buffer.from(p.bundle.sounds.bell.audio, 'base64').equals(wav)], [0.5, true]); assert.match(p.read('sounds/bell.wav'), /WAV recording, 9 KB/);
  put('bell.json', '{"freq": 3}'); assert.match(new Project(root).check().errors[0].msg, /there is a recording of that name/); put('bell.json', '{}');
  put('bell.ogg', Buffer.from('OggS....')); assert.match(new Project(root).check().errors[0].msg, /already another recording/); fs.unlinkSync(path.join(root, 'sounds', 'bell.ogg')); put('fake.mp3', 'hello'); assert.match(new Project(root).check().errors[0].msg, /isn't really in the format MP3/); fs.unlinkSync(path.join(root, 'sounds', 'fake.mp3'));
  assert.throws(() => new Project(root).edit([{ file: 'sounds/bell.wav', text: 'x' }]), /copy the file into sounds/); assert.throws(() => new Project(root).read('sprites/bell.wav'), /end in \.json, \.png/);
  const said = []; assert.equal(await main(['sound', 'bell', 'x.wav', '--project', root], { cwd: tempDir(t), out: (x) => said.push(x), err: (x) => said.push(x) }), 1); assert.match(said[0], /already a recording/);
});
