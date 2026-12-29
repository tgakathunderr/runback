import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, bundle, FLAT, near, errorsIn } from './helpers.js';
import { Sim } from '../src/index.js';
import { v, quat, DEG, sin } from '../src/core/math.js';
import { hash } from '../src/core/state.js';
import { findHero, stance } from '../src/agent/observe.js';
import { checkAll } from '../src/agent/check.js';

const wheel = (x, z, more = {}) => ({ mesh: { shape: 'cylinder', size: [0.7, 0.25, 0.7] }, rot: [0, 0, 90], wheel: more, pos: [x, -0.35, z] });
const CAR = { mesh: { size: [1.6, 0.5, 3.2] }, body: { mass: 800 }, car: {}, pos: [0, 1, 0], children: { fl: wheel(0.8, 1.1), fr: wheel(-0.8, 1.1), rl: wheel(0.8, -1.1), rr: wheel(-0.8, -1.1) } };
const ROAD = { mesh: { size: [400, 1, 400] }, body: { kind: 'static' }, pos: [0, -0.5, 0] };
const get = (s, n) => s.world.get(n);
const speed = (e) => v.dot(e.vel, e.forward);

test('a parked car stands at the height it was drawn at and falls asleep', () => {
  const s = sim({ ROAD, car: CAR });
  run(s, 300);
  assert.ok(near(get(s, 'car').pos[1], 0.7, 0.03), `at ${get(s, 'car').pos[1]}`); // hub 0.35 below the middle, radius 0.35
  assert.equal(s.phys.stats.asleep, 1); assert.ok(get(s, 'car').grounded && get(s, 'car/fl').grounded);
});
test('up is gas: it drives forward to its top speed, and its wheels turn as fast as the road goes by', () => {
  const s = sim({ ROAD, car: { ...CAR, car: { speed: 15 } } });
  run(s, 'wait:60 up:300');
  const car = get(s, 'car'), before = get(s, 'car/fl').q;
  assert.ok(near(speed(car), 15, 0.8), `drives ${speed(car)}`); assert.ok(Math.abs(car.pos[0]) < 0.1); assert.ok(car.pos[2] > 40);
  run(s, 'up:1');
  const turned = 2 * Math.acos(Math.min(1, Math.abs(v4(before, get(s, 'car/fl').q))));
  assert.ok(near(turned, speed(car) / 0.35 / 60, 0.05), `turned ${turned}`);
});
const v4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
test('the opposite direction brakes hard, then drives backwards', () => {
  const s = sim({ ROAD, car: CAR });
  run(s, 'wait:60 up:180');
  const z = get(s, 'car').pos[2], fast = speed(get(s, 'car'));
  run(s, 'down:60');
  assert.ok(speed(get(s, 'car')) < 2 && get(s, 'car').pos[2] - z < fast, `${speed(get(s, 'car'))}`);
  run(s, 'down:180');
  assert.ok(near(speed(get(s, 'car')), -6, 0.5));
});
test('right turns right, and the front wheels show it', () => {
  const s = sim({ ROAD, car: CAR });
  run(s, 'wait:60 up:60 up+right:60');
  const car = get(s, 'car');
  assert.ok(car.forward[0] < -0.3, `faces ${car.forward}`); // facing +z, the right hand is at -x
  assert.ok(car.pos[0] < -0.5); assert.ok(quat.toEuler(get(s, 'car/fl').q).some((x) => Math.abs(x) > 5));
  run(s, 'up+right:600');
  assert.ok(quat.rotate(car.q, [0, 1, 0])[1] > 0.95, 'it stays on its wheels');
});
test('it holds on a slope without creeping, and drives up it', () => {
  const tilt = -15, hill = { ...ROAD, rot: [tilt, 0, 0] };
  const s = sim({ hill, car: { ...CAR, rot: [tilt, 0, 0] } });
  run(s, 240);
  const at = [...get(s, 'car').pos];
  run(s, 600);
  assert.ok(v.dist(get(s, 'car').pos, at) < 0.03, `crept ${v.dist(get(s, 'car').pos, at)}`);
  run(s, 'up:180');
  assert.ok(get(s, 'car').pos[1] > at[1] + 10 * sin(15 * DEG), 'it climbs');
});
test('ice has no grip', () => {
  const s = sim({ ice: { ...ROAD, body: { kind: 'static', friction: 0 } }, car: CAR });
  run(s, 'wait:60 up:120');
  assert.ok(speed(get(s, 'car')) < 0.5);
});
test('the springs swallow a bump, and a car that jumps lands on its wheels', () => {
  const s = sim({ ROAD, bump: { mesh: { size: [6, 0.3, 0.8] }, body: { kind: 'static' }, pos: [0, 0.05, 20] }, ramp: { mesh: { shape: 'wedge', size: [6, 1.5, 6] }, body: { kind: 'static' }, pos: [0, 0.75, 60], rot: [0, 180, 0] }, car: { ...CAR, car: { speed: 18 } } });
  let top = 0, flew = false;
  run(s, 'wait:60');
  for (let i = 0; i < 480; i++) { run(s, 'up:1'); const e = get(s, 'car'); if (e.pos[2] < 30) top = Math.max(top, e.pos[1]); flew ||= !e.grounded; }
  assert.ok(top < 1.15, `thrown to ${top}`); assert.ok(flew); assert.ok(get(s, 'car').grounded && quat.rotate(get(s, 'car').q, [0, 1, 0])[1] > 0.97);
});
test('jump is the handbrake', () => {
  const s = sim({ ROAD, car: CAR });
  run(s, 'wait:60 up:120 jump:120');
  assert.ok(Math.abs(speed(get(s, 'car'))) < 0.5);
});
test('a script can drive', () => {
  const s = sim({ ROAD, car: { ...CAR, car: { control: 'script' } } });
  run(s, 'wait:60 up:60');
  assert.ok(Math.abs(speed(get(s, 'car'))) < 0.05);
  Object.assign(get(s, 'car').car, { gas: 0.5, turn: -1 });
  run(s, 240);
  assert.ok(speed(get(s, 'car')) > 5 && speed(get(s, 'car')) < 11 && get(s, 'car').pos[0] > 1);
});
test('a parked car wakes when the ground goes away', () => {
  const s = sim({ ROAD, car: CAR });
  run(s, 300);
  s.world.destroy(get(s, 'ROAD')); run(s, 30);
  assert.ok(get(s, 'car').pos[1] < 0);
});
test('a car on a moving ferry goes along with it', () => {
  const s = sim({ ferry: { mesh: { size: [8, 1, 8] }, body: { kind: 'kinematic' }, pos: [0, -0.5, 0], mover: { path: [[0, 0, 0], [20, 0, 0]], speed: 3, mode: 'once' } }, car: { ...CAR, pos: [0, 0.7, 0] } }); // standing on it when it leaves
  run(s, 300);
  assert.ok(near(get(s, 'car').pos[0], get(s, 'ferry').pos[0], 0.3), `${get(s, 'car').pos[0]} on ${get(s, 'ferry').pos[0]}`);
});
test('wheels press on what they drive over', () => {
  const s = sim({ ROAD: { ...ROAD, pos: [0, -10, 0] }, raft: { mesh: { size: [6, 1, 8] }, body: { mass: 4000 }, pos: [0, -0.5, 0] }, lake: { zone: { kind: 'water', size: [200, 20, 200], density: 400 }, pos: [0, -10, 0] }, car: CAR });
  run(s, 1200);
  // raft and car together weigh 4800 kg and need 12 units of water out of the way: 0.25 deep under 48 square units
  assert.ok(near(get(s, 'raft').pos[1], 0.25, 0.05), `raft at ${get(s, 'raft').pos[1]}`); assert.ok(near(get(s, 'car').pos[1] - get(s, 'raft').pos[1], 1.2, 0.08));
});
test('a trailer has wheels but no engine', () => {
  const { car, ...body } = CAR;
  const s = sim({ ROAD, trailer: { ...body, body: { mass: 300, vel: [0, 0, 6] } } });
  run(s, 60);
  assert.ok(get(s, 'trailer').vel[2] > 5);
});
test('cars work in 2D: right is gas', () => {
  const tyre = (x) => ({ sprite: { size: 0.8 }, wheel: {}, pos: [x, -0.4] });
  const s = sim({ road: { sprite: { size: [300, 1] }, body: { kind: 'static' }, pos: [0, -0.5] }, buggy: { sprite: { size: [2.4, 0.6] }, body: {}, car: { speed: 10 }, pos: [0, 1], children: { back: tyre(-0.9), front: tyre(0.9) } } }, { settings: FLAT });
  run(s, 'wait:60 right:180');
  assert.ok(near(get(s, 'buggy').vel[0], 10, 0.6), `${get(s, 'buggy').vel}`); assert.ok(near(get(s, 'buggy').pos[1], 0.8, 0.06)); assert.ok(Math.abs(get(s, 'buggy').rot[2]) < 6);
  run(s, 'left:60');
  assert.ok(get(s, 'buggy').vel[0] < 1);
});
test('driving rewinds exactly', () => {
  const s = sim({ ROAD, bump: { mesh: { size: [6, 0.4, 0.8] }, body: { kind: 'static' }, pos: [0, 0.05, 8] }, car: CAR });
  run(s, 'wait:40 up:30');
  const shot = s.snapshot(), plan = 'up+right:60 down+left:60 jump:20 wait:20';
  run(s, plan);
  const once = hash(0, s.snapshot());
  s.restore(shot); run(s, plan);
  assert.equal(hash(0, s.snapshot()), once);
  const fresh = new Sim({ bundle: s.bundle, seed: 1 });
  fresh.restore(structuredClone(shot)); run(fresh, plan);
  assert.equal(hash(0, fresh.snapshot()), once);
});
test('a camera can stay behind the car', () => {
  const s = sim({ ROAD, car: { ...CAR, rot: [0, 90, 0] }, cam: { camera: { follow: 'car', behind: true, offset: [0, 3, 7] } } });
  run(s, 120);
  const cam = get(s, 'cam'), car = get(s, 'car');
  assert.ok(near(cam.pos[0], car.pos[0] - 7, 0.1) && near(cam.pos[2], car.pos[2], 0.1), `${cam.pos}`);
  assert.ok(v.dot(quat.rotate(cam.q, [0, 0, -1]), car.forward) > 0.9);
});
test('the car a person drives counts as the hero', () => {
  const s = sim({ ROAD, npc: { ...CAR, car: { control: 'script' }, pos: [9, 1, 0] }, car: CAR });
  assert.equal(findHero(s.world).name, 'car');
});
test('how things stand is said in words', () => {
  const s = sim({ ROAD, car: CAR, man: { character: { control: 'script' }, pos: [9, 0.9, 0] }, rock: { mesh: 'box', pos: [5, 1, 0] } });
  assert.equal(stance(get(s, 'car')), '0 of 4 wheels down');
  run(s, 60);
  assert.deepEqual(['car', 'man', 'rock'].map((x) => stance(get(s, x))), ['4 of 4 wheels down', 'grounded', '']);
});
test('mistakes with wheels are explained', () => {
  assert.throws(() => new Sim({ bundle: bundle({ cart: { mesh: 'box', children: { w: wheel(0, 0) } } }) }), /dynamic body/);
  assert.throws(() => new Sim({ bundle: bundle({ cart: { mesh: 'box', car: {} } }) }), /dynamic body/);
  assert.throws(() => new Sim({ bundle: bundle({ cart: { mesh: 'box', body: {}, car: {} } }) }), /wheel/);
  const s = sim({ ROAD, w: { wheel: {} } });
  assert.match(errorsIn(run(s, 2)).join(), /w has a wheel but/);
});
test('check notices a car that nobody can drive', () => {
  const said = (config, more = {}) => checkAll(bundle({ ROAD, cam: { camera: { follow: 'car' } }, car: { ...CAR, ...more } }, { config }), { tests: false }).warnings.map((x) => x.msg).join('\n');
  assert.equal(said({}), '');
  assert.match(said({ inputs: { jump: ['Space'] } }), /car can't be driven: runback.json defines inputs without "move"/);
  assert.match(said({}, { car: { player: 2 } }), /nobody drives car: it listens to player 2/);
  assert.equal(said({ inputs: { jump: ['Space'] } }, { car: { control: 'script' } }), '');
});
test('a car drives the same way in a small world and in one full of other things', () => {
  const far = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`post${i}`, { mesh: { size: [1, 1, 1] }, body: 'static', pos: [60 + (i % 9) * 3, 0.5, 60 + i] }]));
  const small = sim({ ROAD, car: CAR }), big = sim({ ROAD, car: CAR, ...far });
  for (const s of [small, big]) run(s, 'up:120 right+up:60');
  assert.deepEqual(get(big, 'car').pos, get(small, 'car').pos);
});
test('a parked car that loses all its wheels drops', () => {
  const s = sim({ ROAD, car: CAR }); run(s, 240); const car = get(s, 'car'), high = car.pos[1]; assert.equal(s.phys.stats.asleep, 1);
  for (const w of ['fl', 'fr', 'rl', 'rr']) s.world.destroy(get(s, `car/${w}`));
  run(s, 240); assert.ok(car.pos[1] < high - 0.2, `still at ${car.pos[1]}`); assert.equal(s.phys.stats.asleep, 1, 'and comes to rest there');
});
