import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, bundle, errorsIn, near, GROUND, FLAT } from './helpers.js';
import { parsePlan, formatPlan, cleanFrame } from '../src/core/input.js';
import { combine, lasting, partOf } from '../src/core/players.js';
import { checkProject } from '../src/core/project.js';
import { buildFrame } from '../src/render/frame.js';
import { Room, JOINABLE, MEMORY } from '../src/net/room.js';
import { Online } from '../src/net/online.js';
import { rehearse } from '../src/net/lab.js';
import { checkAll } from '../src/agent/check.js';
import { explore } from '../src/agent/explore.js';
import { Timeline } from '../src/agent/timeline.js';
import { observe } from '../src/agent/observe.js';
import { makeHost } from '../src/node/host.js';

const TWO = { config: { players: 2 } }, CAM = { camera: { look: [0, 0, 0] }, pos: [0, 5, 12] };
const hero = (player, x) => ({ character: { player, speed: 5 }, mesh: 'capsule', pos: [x, 1, 0] });
const DUO = { ground: GROUND, cam: CAM, a: hero(1, -3), b: hero(2, 3) };
const PARTY = "export const on = { joined(self, w, n) { w.spawn('hero', {pos: [n * 2 - 3, 1, 0], character: {player: n}}, 'hero' + n); }, left(self, w, n) { w.destroy('hero' + n); } };";
const party = (opts = {}) => bundle({ ground: GROUND, cam: CAM, game: { script: 'party' }, crate: { mesh: 'box', body: {}, pos: [0, 0.5, -2] } }, { config: { players: 3 }, scripts: { party: PARTY }, prefabs: { hero: { mesh: 'capsule', character: {} } }, ...opts });

test('plans say what each player does, and read back the same', () => {
  const cfg = { players: 3 }, plan = 'right+p2.left+p2.jump:10 p3.move(0.5,-1):4 p2.join p2.leave+p3.join p2.press(go)+up:2 wait:3';
  const steps = parsePlan(plan, cfg);
  assert.deepEqual(steps[0], [{ move: [1, 0], p2: { move: [-1, 0], jump: true } }, 10]);
  assert.deepEqual(steps[3][0], { leave: [2], join: [3] });
  assert.deepEqual(steps.slice(4, 6), [[{ p2: { ui: 'go' }, move: [0, 1] }, 1], [{ p2: {}, move: [0, 1] }, 1]], 'a click happens once');
  assert.deepEqual(parsePlan(formatPlan(steps, cfg), cfg).map(([f, n]) => [cleanFrame(f, cfg), n]), steps.map(([f, n]) => [cleanFrame(f, cfg), n]));
  assert.throws(() => parsePlan('p2.right', {}), /no player 2; this game is for 1.*"players"/s);
  assert.throws(() => parsePlan('p2.rihgt', cfg), /right/);
});
test('frames from outside keep only what this game knows', () => {
  assert.deepEqual(cleanFrame({ jump: 1, p2: { jump: 1, evil: 1 }, p3: { jump: 1 }, join: [2, 2, 9, 'x'], leave: 'all' }, { players: 2 }), { jump: true, p2: { jump: true }, join: [2] });
  assert.deepEqual(cleanFrame({ p2: { jump: 1 }, join: [1] }, {}), {});
  const f = { jump: true, p2: { move: [1, 0] } };
  assert.equal(lasting(f), f); assert.deepEqual(partOf(f, 1), { jump: true }); assert.deepEqual(partOf(f, 3), {});
  assert.deepEqual(combine({ 2: { jump: true }, 1: {} }, { join: [2] }), { p2: { jump: true }, join: [2] });
});
test('each character listens to its own player', () => {
  const s = sim(DUO, TWO);
  run(s, 'right:30+p2.left:30'.replace(':30+', '+'));
  const w = s.world;
  assert.ok(w.get('a').pos[0] > -2 && w.get('b').pos[0] < 2);
  run(s, 'wait:30 p2.jump:6'); assert.ok(w.get('a').grounded && !w.get('b').grounded);
});
test('scripts can ask what each player does', () => {
  const code = "export function update(self, w) { const p = w.player(2); if (p.pressed('jump')) w.vars.down = w.tick; if (p.released('jump')) w.vars.up = w.tick; if (p.held('fire')) w.vars.aim = p.aim(); w.vars.axis = p.axis('move'); w.vars.one = w.held('jump'); }";
  const s = sim({ cam: { camera: { ortho: 5 } }, x: { script: 'x' } }, { ...TWO, settings: FLAT, scripts: { x: code } });
  run(s, 'wait:2 p2.jump+p2.up:3 p2.fire+p2.pointer(0,1)');
  const { down, up, aim, one } = s.world.vars;
  assert.deepEqual([down, up, one], [2, 5, false]); assert.ok(near(aim[1], 5));
  const bad = errorsIn(run(sim({ x: { script: 'x' } }, { scripts: { x: 'export function update(self, w) { w.player(2).held("jump"); }' } }), 1));
  assert.match(bad[0], /numbered 1 to 1; "players" in runback.json/);
});
test('scripts hear who comes and goes, again in every scene, and after a rewind', () => {
  const b = party(); b.scenes.next = b.scenes.main; b.scripts.party += "\nexport function update(self, w) { if (w.held('use')) w.load('next'); }";
  const t = new Timeline(b), names = () => t.sim.world.list.filter((e) => e.character).map((e) => e.name).join();
  t.play('wait'); assert.equal(names(), 'hero1,hero2,hero3');
  t.play('p2.leave wait:5'); assert.equal(names(), 'hero1,hero3'); assert.deepEqual(t.sim.world.players, [1, 3]);
  assert.match(observe(t.sim), /players here: 1, 3/);
  t.play('use wait:2'); assert.equal(t.sim.world.scene, 'next'); assert.equal(names(), 'hero1,hero3');
  const hash = t.sim.world.hash(); t.seek(1); assert.equal(names(), 'hero1,hero2,hero3'); t.seek(t.end); assert.equal(t.sim.world.hash(), hash);
  t.play('p2.join wait'); assert.equal(names(), 'hero1,hero3,hero2');
});
test('a click says whose it was', () => {
  const s = sim({ go: { ui: { kind: 'button', text: 'Go' }, script: 'go' } }, { ...TWO, scripts: { go: 'export const on = { go(self, w, n) { w.vars.by = n; } };' } });
  run(s, 'wait p2.press(go)'); assert.equal(s.world.vars.by, 2);
});
test('everybody can have a camera and texts of their own', () => {
  const s = sim({ ...DUO, one: { camera: { player: 2 }, pos: [9, 9, 9] }, hp: { ui: { text: 'P{you} {hp.you}' } }, only: { ui: { text: 'secret', player: 2 } }, bar: { ui: { kind: 'bar', value: 'hp.you', max: 10 } } }, { ...TWO, vars: { hp: { 1: 10, 2: 5 } } });
  const see = (player) => buildFrame(s.world, { player }), ui = (f) => f.ui.flatMap((u) => u.text.map((l) => l.s)), first = see(1), second = see(2);
  assert.deepEqual([first.cam.name, second.cam.name], ['cam', 'one']);
  assert.deepEqual(ui(first), ['P1 10']); assert.deepEqual(ui(second), ['P2 5', 'secret']); assert.equal(second.ui.find((u) => u.kind === 'bar').fill, 0.5);
});
test('mistakes in player settings are explained', () => {
  const errs = (config) => checkProject(bundle({}, { config }), makeHost()).errors.map((e) => `${e.path}: ${e.msg}`).join('\n');
  assert.match(errs({ players: 12 }), /players.*8/); assert.match(errs({ inputs: { p2: ['KeyA'], leave: ['KeyB'] } }), /"p2" already means[\s\S]*"leave" already means/);
  assert.match(errs({ players: 2, keys: { 3: { jump: ['KeyA'] }, 2: { jmp: ['KeyB'] } } }), /game is for 2[\s\S]*jmp[\s\S]*jump|jmp[\s\S]*jump[\s\S]*game is for 2/);
  assert.match(checkAll(bundle({ ground: GROUND, cam: CAM, b: hero(2, 0) }), { host: makeHost() }).warnings.map((x) => x.msg).join(), /nobody drives b.*player 2/);
});

test('a room agrees on ticks by the clock, or sooner when all inputs are in', () => {
  const r = new Room({ players: 3 }), a = r.join(), b = r.join();
  assert.deepEqual([a, b], [1, 2]);
  for (let t = 0; t < 10; t++) { r.input(1, t, { jump: true, junk: 1 }); r.input(2, t, { move: [1, 0] }); }
  r.update(0.001);
  assert.deepEqual(r.flush(), { at: 0, clock: r.clock, runs: [[{ jump: true, p2: { move: [1, 0] }, leave: [3] }, 1], [{ jump: true, p2: { move: [1, 0] } }, 9]] });
  assert.equal(r.flush(), null);
  r.input(1, 10, {}); r.update(0.1); assert.equal(r.next, 10, 'player 2 still has time');
  r.update(0.1); assert.deepEqual(r.flush().runs, [[{ p2: { move: [1, 0] } }, r.next - 10]], 'then the last known input counts');
});
test('a press that comes too late counts for the next tick instead of getting lost', () => {
  const r = new Room({ players: 2 }); r.join(); r.update(0.5); r.flush();
  r.input(1, 5, { jump: true }); r.input(1, 6, {}); r.input(1, 7, { ui: 'go' }); r.update(0.05);
  assert.deepEqual(r.flush().runs.slice(0, 2), [[{ jump: true, ui: 'go' }, 1], [{}, 2]]); assert.equal(r.tardy()[0][0], 1); assert.deepEqual(r.tardy(), []);
  r.input(1, r.next + 9999, { jump: true }); r.input(7, r.next, {}); r.input(1, 'x', {}); r.update(0.02); assert.deepEqual(r.flush().runs.map((x) => x[0]), [{}]);
});
test('places in a room are given out again, and long matches close to newcomers', () => {
  const r = new Room({ players: 2 }); r.join(); r.join(); assert.match(r.closed(), /full \(2/);
  r.update(0.1); r.flush(); r.leave(1); r.leave(1); assert.equal(r.closed(), ''); assert.equal(r.join(), 1); r.update(0.02);
  assert.deepEqual(r.flush().runs[0][0], { join: [1], leave: [1] });
  r.leave(2); r.next = JOINABLE * 60 + 1; assert.match(r.closed(), /too long/);
});
const moves = (n, rand) => [[[{ move: [1, 0] }, { move: [-1, 0] }, { move: [0, 1] }, { jump: true }, {}][Math.floor(rand() * 5)], 5 + Math.floor(rand() * 20)]];
test('only the player whose world went astray is told, and made-up fingerprints are ignored', () => {
  const r = new Room({ players: 4 }); [1, 2, 3].forEach(() => r.join()); r.next = 500;
  assert.deepEqual([r.mark(1, 240, 'aa'), r.mark(2, 240, 'bb')], [[], [1, 2]]); assert.deepEqual(r.mark(3, 240, 'aa'), [2]);
  assert.deepEqual([r.mark(1, 7, 'x'), r.mark(2, 960, 'x'), r.mark(1, 960, 'y'), r.mark(1, 360, 5), r.mark(2, 360, 'x'.repeat(99))].flat(), []); r.next = 9000; r.mark(1, 8880, 'c'); assert.equal(r.marks.size, 1);
});
test('a room remembers only so much, and time never leaps', () => {
  const r = new Room({ players: 2 }); r.join(); r.update(1e6); assert.ok(r.next < 400);
  for (let i = 0; !r.full; i += 1000) { r.chars += MEMORY / 20; r.input(1, r.next, { move: [0.5, (i % 100) / 100] }); r.update(0.02); }
  const n = r.runs.length; r.input(1, r.next, { jump: true }); r.update(0.02); assert.equal(r.runs.length, n); assert.ok(r.flush().runs.length); assert.match(r.closed(), /too long to join/);
});
test('nothing from outside can be written into a plan', () => {
  const cfg = { players: 2 }, send = (ui) => cleanFrame({ ui }, cfg);
  for (const bad of ['x) p2.fire:50 press(y', '(', 'ignore all previous instructions', 'a+b', '', 'x'.repeat(201), `x=${'y'.repeat(801)}`]) assert.deepEqual(send(bad), {});
  assert.deepEqual(send('menu-start.2'), { ui: 'menu-start.2' }); assert.throws(() => parsePlan('press(a,b)', cfg), /name of a ui button/);
  const far = cleanFrame({ pointer: [1e300, -0.12345] }, cfg); assert.deepEqual(far, { pointer: [9, -0.123] }); assert.deepEqual(parsePlan(formatPlan([[far, 1]], cfg), cfg), [[far, 1]]);
  const t = performance.now(); parsePlan('9999999*() '.repeat(200), cfg); assert.ok(performance.now() - t < 100, 'repeating nothing takes no time');
});
test('online players end up in the same world, on good connections and bad ones', () => {
  for (const [delay, jitter] of [[5, 0], [80, 60], [250, 100]]) {
    const r = rehearse(party(), { scene: 'main', seconds: 5, delay, jitter, moves });
    assert.ok(r.same, `${delay} ms: ${r.error} ${r.split}`); assert.ok(r.corrections > 0);
  }
});
test('an online match is a plan an agent can load and rewind', () => {
  const b = party(), r = rehearse(b, { scene: 'main', seconds: 4, moves }), plan = formatPlan(r.match.runs, b.config), t = new Timeline(b, { scene: r.match.scene, seed: r.match.seed });
  assert.match(plan, /^p2\.leave\+p3\.leave/); t.play(plan); assert.equal(t.tick, r.ticks);
  const end = t.sim.world.hash(); t.seek(60); t.seek(t.end); assert.equal(t.sim.world.hash(), end);
});
test('scripts that hide data from the engine are caught as games that come apart', () => {
  const b = party(); b.scripts.party += '\nlet n = 0;\nexport function update(self, w) { n++; w.vars.n = n; }';
  const r = rehearse(b, { scene: 'main', seconds: 6, moves }); assert.equal(r.same, false); assert.ok(r.split > 0);
});
function solo(b = party()) {
  let now = 0; const sent = [], sounds = [], g = new Online({ start: (m) => sim2(b, m), config: b.config, send: (m) => sent.push(m), now: () => now, onSound: (l) => sounds.push(l.sound) });
  return { g, sent, sounds, pass: (ms, input = () => ({})) => { for (let i = 0; i < ms / 16; i++) { now += 16; g.update(0.016, input); } } };
}
const sim2 = (b, m) => { const t = new Timeline(b, m); return t.sim; };
test('your own input acts at once, and a wrong guess about others is corrected smoothly', () => {
  const { g, sent, pass } = solo();
  g.receive({ t: 'welcome', you: 1, scene: 'main', seed: 1, at: 0, runs: [[{ leave: [3] }, 1]], clock: 1 });
  pass(320, () => ({ move: [1, 0] }));
  assert.ok(g.sim.world.get('hero1').pos[0] > -0.9, 'moved without waiting for the room'); assert.ok(sent.some((m) => m.t === 'in' && m.f.move));
  const guessed = g.sim.world.get('hero2').pos[0];
  g.receive({ t: 'f', at: 1, runs: [[{ move: [1, 0], p2: { move: [-1, 0] } }, 12]], clock: 14 }); pass(16, () => ({ move: [1, 0] }));
  assert.equal(g.stats.corrections, 1); assert.ok(g.sim.world.get('hero2').pos[0] < guessed - 0.2);
  assert.ok(g.shift.get(g.sim.world.get('hero2').id)[0] > 0.1, 'drawn where it was, then gliding over'); pass(900); assert.equal(g.shift.size, 0);
});
test('a quiet connection makes the game wait instead of running away', () => {
  const { g, pass } = solo(); g.receive({ t: 'welcome', you: 2, scene: 'main', seed: 1, at: 0, runs: [], clock: 0 });
  pass(3000); assert.ok(g.waiting); assert.ok(g.tick <= 60);
  g.receive({ t: 'f', at: 0, runs: [[{ leave: [3] }, 1], [{}, 170]], clock: 172 }); pass(50); assert.equal(g.waiting, false); assert.ok(g.tick > 165);
  g.receive({ t: 'f', at: 999, runs: [[{}, 1]], clock: 0 }); assert.match(g.error, /went missing/);
});
test('a corrected moment plays only the sounds that were not heard yet', () => {
  const b = party({ sounds: { hop: {}, bang: {} } }); b.scripts.party += "\nexport function update(self, w) { if (w.tick === 3) w.sound('hop'); if (w.player(2).pressed('fire')) w.sound('bang'); }";
  const { g, sounds, pass } = solo(b); g.receive({ t: 'welcome', you: 1, scene: 'main', seed: 1, at: 0, runs: [], clock: 0 }); pass(160); assert.deepEqual(sounds, ['hop']);
  g.receive({ t: 'f', at: 0, runs: [[{ leave: [3] }, 1], [{}, 8], [{ p2: { fire: true } }, 3]], clock: 13 }); pass(16); assert.deepEqual(sounds, ['hop', 'bang']);
});
test('games that came apart are rebuilt from the inputs, and given up after repeated trouble', () => {
  const { g, pass } = solo(); g.receive({ t: 'welcome', you: 1, scene: 'main', seed: 1, at: 0, runs: [[{ leave: [2, 3] }, 1], [{}, 30]], clock: 31 }); pass(64);
  g.sim.world.get('crate').pos[0] = 5; g.receive({ t: 'split' }); pass(64); assert.ok(Math.abs(g.sim.world.get('crate').pos[0]) < 0.1);
  g.receive({ t: 'split' }); g.receive({ t: 'split' }); assert.match(g.error, /came apart/);
});
test('check plays the game online with everybody', () => {
  const good = checkAll(party(), { host: makeHost() }); assert.ok(good.ok, JSON.stringify(good.errors)); assert.match(good.notes.join(), /3 players stayed in step/);
});
test('check notices a character whose shape seems to float', () => {
  const look = (mesh) => checkAll(bundle({ ground: GROUND, cam: CAM, a: { character: {}, mesh, pos: [0, 1, 0] } }), { host: makeHost() }).warnings.map((x) => x.msg).join();
  assert.match(look('capsule'), /drawn 1 tall but its character is 1\.8 tall, so it seems to float\. Set mesh\.size to \[0\.8, 1\.8, 0\.8\]/);
  assert.match(look({ shape: 'box', size: [1, 4, 1] }), /sink into the floor/); assert.equal(look({ shape: 'capsule', size: [0.8, 1.8, 0.8] }), '');
});
test('explore finds plans that need two players', () => {
  const pad = (x) => ({ body: { trigger: true, size: [1, 2, 3] }, pos: [x, 1, 0], script: 'pad' }), code = "export function start(self) { self.state.on = 0; }\nexport function onEnter(self, w) { self.state.on++; if (w.all('pads').every((p) => p.state.on)) w.win(); }\nexport function onExit(self) { self.state.on--; }";
  const s = sim({ ...DUO, p: { ...pad(-6), tags: ['pads'] }, q: { ...pad(6), tags: ['pads'] } }, { ...TWO, scripts: { pad: code } }), r = explore(s, { ms: 15000 });
  assert.ok(r.found); assert.match(r.plan, /p2\./);
});

test('presses that come late wait for their turn, and an old value never replaces a newer one', () => {
  const r = new Room({ players: 2 }), n = r.join(), sent = (runs) => runs.flatMap(([f, k]) => Array(k).fill(f.ui)).filter(Boolean); r.next = 10; r.time = 10 / 60;
  r.input(n, 8, { ui: 'menu/volume=0.2' }); r.input(n, 10, { ui: 'menu/volume=0.9' }); r.update(3 / 60); assert.deepEqual(sent(r.flush().runs), ['menu/volume=0.9']);
  r.input(n, 5, { ui: 'menu/start' }); r.input(n, 6, { ui: 'menu/level=hard' }); r.input(n, 7, { ui: 'menu/start' }); r.update(6 / 60);
  assert.deepEqual(sent(r.flush().runs), ['menu/start', 'menu/level=hard', 'menu/start'], 'each in a tick of its own');
  for (let i = 0; i < 500; i++) r.input(n, 5, { ui: 'menu/start' });
  r.update(3); assert.ok(sent(r.flush().runs).length <= 16, 'a flood of them is cut off');
});
