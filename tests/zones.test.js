import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, bundle, GROUND, FLAT, near, errorsIn } from './helpers.js';
import { v } from '../src/core/math.js';
import { hash } from '../src/core/state.js';
import { usedButtons } from '../src/core/input.js';

const POOL = { zone: 'water', mesh: { size: [20, 4, 20], opacity: 0.6 }, pos: [0, -2, 0] }; // its surface is at y = 0
const BED = { mesh: { size: [20, 1, 20] }, body: { kind: 'static' }, pos: [0, -4.5, 0] };
const get = (s, n) => s.world.get(n);

test('a light crate floats at the height its weight asks for, and a small heavy ball sinks', () => {
  // Arrange: a cube of 1 kg in water that holds up 2 kg per unit floats half under.
  const s = sim({ POOL, BED, crate: { mesh: 'box', body: {}, pos: [0, 2, 0] }, ball: { mesh: { shape: 'sphere', size: 0.4 }, body: { mass: 5 }, pos: [5, 1, 0] } });
  // Act
  run(s, 900);
  // Assert
  assert.ok(near(get(s, 'crate').pos[1], 0, 0.05), `crate at ${get(s, 'crate').pos[1]}`);
  assert.ok(get(s, 'ball').pos[1] < -3.7, `ball at ${get(s, 'ball').pos[1]}`);
});
test('what floats comes to rest, sleeps, and wakes when the water goes', () => {
  const s = sim({ POOL, BED, crate: { mesh: 'box', body: {}, pos: [0, 0.3, 0] } });
  run(s, 1500);
  assert.ok(v.len(get(s, 'crate').vel) < 0.01); assert.equal(s.phys.stats.asleep, 1);
  s.world.destroy(get(s, 'POOL'));
  run(s, 120);
  assert.ok(get(s, 'crate').pos[1] < -3, `crate at ${get(s, 'crate').pos[1]}`);
});
test('a sleeping raft rises with the tide', () => {
  const s = sim({ POOL, BED, crate: { mesh: 'box', body: {}, pos: [0, 0, 0] } });
  run(s, 1500);
  get(s, 'POOL').pos = [0, -1, 0];
  run(s, 600);
  assert.ok(near(get(s, 'crate').pos[1], 1, 0.06), `crate at ${get(s, 'crate').pos[1]}`);
});
test('a flat raft that lands on its edge turns over until it lies flat', () => {
  const s = sim({ POOL, BED, raft: { mesh: { size: [3, 0.4, 2] }, body: { mass: 2 }, pos: [0, 1.5, 0], rot: [0, 0, 60] } });
  run(s, 1200);
  const up = v.dot([0, 1, 0], s.world.get('raft') && rotated(s, 'raft'));
  assert.ok(Math.abs(up) > 0.98, `tilted ${up}`);
});
const rotated = (s, n) => { const [x, y, z, w] = get(s, n).q; return [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)]; };
test('water as dense as real water keeps still with light things on it', () => {
  const s = sim({ POOL: { ...POOL, zone: { kind: 'water', density: 1000 } }, crate: { mesh: 'box', body: { mass: 1 }, pos: [0, 1, 0] }, barge: { mesh: { size: [4, 1, 4] }, body: { mass: 8000 }, pos: [6, 0.5, 0] } });
  let top = 0;
  run(s, 600);
  for (let i = 0; i < 300; i++) { run(s, 1); top = Math.max(top, v.len(get(s, 'crate').vel), v.len(get(s, 'barge').vel)); }
  assert.ok(top < 0.3, `moves at ${top}`);
  assert.ok(near(get(s, 'barge').pos[1], 0, 0.05), `barge at ${get(s, 'barge').pos[1]}`);
});
test('a river carries things along, and stops doing so for things outside', () => {
  const s = sim({ river: { ...POOL, zone: { kind: 'water', flow: [2, 0, 0] } }, log: { mesh: 'box', body: {}, pos: [-6, 0, 0] }, dry: { ...GROUND, pos: [0, -0.5, 30] }, rock: { mesh: 'box', body: {}, pos: [0, 0.5, 20] } });
  run(s, 300);
  assert.ok(near(get(s, 'log').vel[0], 2, 0.1)); assert.ok(near(get(s, 'rock').pos[0], 0));
});
test('flow and push turn with the zone', () => {
  const s = sim({ fan: { zone: { size: 6, push: [0, 0, 30] }, rot: [0, 90, 0] }, puck: { mesh: 'box', body: { gravity: 0 }, pos: [-2, 0, 0] } });
  run(s, 20);
  assert.ok(get(s, 'puck').vel[0] > 5); assert.ok(near(get(s, 'puck').vel[2], 0, 0.01));
});
test('gravity inside a zone can be less, none or upside down', () => {
  const s = sim({ hall: { zone: { size: 10, gravity: 0 } }, up: { zone: { size: 10, gravity: -1 }, pos: [20, 0, 0] }, a: { mesh: 'box', body: {}, pos: [0, 0, 0] }, b: { mesh: 'box', body: {}, pos: [20, 0, 0] }, c: { mesh: 'box', body: {}, pos: [40, 0, 0] } });
  run(s, 30);
  assert.ok(near(get(s, 'a').pos[1], 0, 1e-6)); assert.ok(near(get(s, 'b').pos[1], -get(s, 'c').pos[1], 1e-6)); assert.ok(get(s, 'b').pos[1] > 2);
});
test('a round zone pulls to its centre, and pushes away with a minus', () => {
  const s = sim({ sun: { zone: { shape: 'sphere', size: 20, pull: 10 } }, bomb: { zone: { shape: 'sphere', size: 6, pull: -50 }, pos: [50, 0, 0] }, a: { mesh: 'box', body: { gravity: 0 }, pos: [5, 0, 0] }, b: { mesh: 'box', body: { gravity: 0 }, pos: [51, 0, 0] }, far: { mesh: 'box', body: { gravity: 0 }, pos: [0, 15, 0] } });
  run(s, 20);
  assert.ok(get(s, 'a').vel[0] < -2); assert.ok(get(s, 'b').vel[0] > 5); assert.deepEqual([...get(s, 'far').vel], [0, 0, 0]);
});
test('a zone can be meant for some things only', () => {
  const s = sim({ fan: { zone: { size: 10, push: [40, 0, 0], only: 'light' } }, leaf: { tags: 'light', mesh: 'box', body: { gravity: 0 } }, rock: { mesh: 'box', body: { gravity: 0 }, pos: [0, 2, 0] } });
  run(s, 10);
  assert.ok(get(s, 'leaf').vel[0] > 3); assert.equal(get(s, 'rock').vel[0], 0);
});
test('zones work in 2D whatever the depth', () => {
  const s = sim({ pond: { zone: { kind: 'water', size: [10, 4, 0.1] }, pos: [0, -2, 5] }, crate: { sprite: { color: 'red' }, body: {}, pos: [0, 1] } }, { settings: FLAT });
  run(s, 900);
  assert.ok(near(get(s, 'crate').pos[1], 0, 0.06), `crate at ${get(s, 'crate').pos[1]}`);
});

const HERO = { character: { control: 'script' }, pos: [0, 1, 0] };
test('a character swims: it floats with its head out, and moves slower', () => {
  const s = sim({ POOL, BED, hero: HERO });
  run(s, 400);
  const hero = get(s, 'hero'), feet = hero.pos[1] - 0.9;
  assert.equal(hero.swimming, true); assert.equal(hero.grounded, false);
  assert.ok(feet < -1.2 && feet > -1.75, `feet at ${feet}`);
  hero.character.move = [1, 0, 0];
  run(s, 60);
  assert.ok(near(hero.vel[0], 6 * 0.6, 0.05), `swims at ${hero.vel[0]}`);
});
test('jumping at the surface gets a swimmer out of the water', () => {
  const s = sim({ POOL, BED, quay: { mesh: { size: [6, 5, 6] }, body: { kind: 'static' }, pos: [5, -2.2, 0] }, hero: HERO });
  run(s, 300);
  const hero = get(s, 'hero');
  hero.character.move = [1, 0, 0];
  run(s, 60);
  assert.ok(hero.pos[0] < 1.7);
  hero.character.want = true;
  run(s, 60);
  assert.ok(hero.pos[0] > 2.5 && hero.grounded && !hero.swimming, `at ${hero.pos}`);
});
test('a swimmer who holds jump comes up faster, and an input called dive takes them down', () => {
  const at = (plan) => {
    const s = sim({ POOL: { ...POOL, mesh: { size: [20, 40, 20] }, pos: [0, -20, 0] }, hero: { character: {}, pos: [0, -10, 0] } }, { config: { inputs: { move: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'] }, jump: ['Space'], dive: ['KeyC'] } } });
    run(s, plan);
    return get(s, 'hero').pos[1];
  };
  const drift = at('wait:60'), up = at('jump:60'), down = at('dive:60');
  assert.ok(up > drift + 1, `${up} after ${drift}`); assert.ok(down < -12, `${down}`);
});
test('wading through shallow water is slower than walking but keeps the feet on the ground', () => {
  const s = sim({ ground: GROUND, ford: { zone: { kind: 'water', size: [60, 0.8, 60] }, pos: [0, 0.4, 0] }, hero: { character: { control: 'script' }, pos: [0, 1, 0] } });
  run(s, 60);
  const hero = get(s, 'hero');
  hero.character.move = [1, 0, 0];
  run(s, 60);
  assert.ok(hero.grounded && !hero.swimming); assert.ok(hero.vel[0] > 3.6 && hero.vel[0] < 5.6, `wades at ${hero.vel[0]}`);
});
test('currents carry a swimmer and an updraft lifts a jumper', () => {
  const s = sim({ river: { ...POOL, zone: { kind: 'water', flow: [0, 0, 3] } }, hero: HERO, vent: { zone: { size: [4, 20, 4], push: [0, 40, 0] }, pos: [40, 8, 0] }, slab: { ...GROUND, pos: [40, -0.5, 0], mesh: { size: [10, 1, 10] } }, kid: { character: { control: 'script' }, pos: [40, 1, 0] } });
  run(s, 200);
  assert.ok(near(get(s, 'hero').vel[2], 3, 0.1));
  assert.ok(get(s, 'kid').pos[1] > 5, `kid at ${get(s, 'kid').pos[1]}`);
});
test('swimming can be asked about by animator rules, and rewinds exactly', () => {
  const s = sim({ POOL, BED, crate: { mesh: 'box', body: {}, pos: [0.3, 2, 0], rot: [20, 0, 10] }, hero: { ...HERO, pos: [4, 1, 0], mesh: 'man', animator: { rules: [{ when: 'swimming', play: 'swim' }, { when: 'true', play: 'idle' }] } } }, { meshes: { man: { figure: {} } } });
  assert.deepEqual(errorsIn(run(s, 100)), []);
  const shot = s.snapshot();
  run(s, 200);
  const once = hash(0, s.snapshot());
  s.restore(shot); run(s, 200);
  assert.equal(hash(0, s.snapshot()), once); assert.equal(get(s, 'hero').animator.play, 'swim');
});
test('a diving button appears on touch screens only where there is water to dive in', () => {
  const inputs = { move: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'] }, jump: ['Space'], dive: ['KeyC'] };
  const uses = (more) => usedButtons(bundle({ hero: { character: {} }, ...more }, { config: { inputs } }));
  assert.deepEqual(uses({}), ['jump']); assert.deepEqual(uses({ sea: { zone: { kind: 'water', size: [9, 9, 9] } } }), ['jump', 'dive']);
});
test('upside-down gravity lifts a character off the floor, and jumping there does no harm', () => {
  const s = sim({ GROUND, up: { zone: { size: [4, 8, 4], gravity: -1 }, pos: [50, 3, 0] }, hero: { character: {}, pos: [0, 0.9, 0] } }), hero = get(s, 'hero');
  run(s, 30); get(s, 'up').pos = [0, 3, 0]; run(s, 'jump:3 wait:20');
  assert.ok(hero.pos[1] > 2, `hero at ${hero.pos[1]}`); assert.ok(hero.vel.every(Number.isFinite));
  get(s, 'up').pos = [50, 3, 0]; run(s, 'wait:120 right:30'); assert.ok(near(hero.pos[1], 0.9) && hero.pos[0] > 1, `${hero.pos}`);
});
test('what floats is measured where its mesh is, not around its origin', () => {
  const cube = (y) => ({ parts: [{ shape: 'box', pos: [0, y, 0] }] }), crate = (mesh, x) => ({ mesh, body: { shape: 'mesh' }, pos: [x, 0.5, 0] });
  const s = sim({ POOL, a: crate('middle', -4), b: crate('foot', 4) }, { meshes: { middle: cube(0), foot: cube(0.5) } });
  run(s, 900); assert.ok(near(get(s, 'a').pos[1], 0, 0.05), `${get(s, 'a').pos}`); assert.ok(near(get(s, 'b').pos[1] + 0.5, 0, 0.05), `its middle is at ${get(s, 'b').pos[1] + 0.5}`);
});
test('how deep a round zone lies in the picture means nothing in 2D', () => {
  const at = (z) => { const s = sim({ pond: { zone: { kind: 'water', shape: 'sphere', size: [8, 8, 8] }, pos: [0, 0, z] }, pull: { zone: { shape: 'sphere', size: [8, 8, 8], pull: 9 }, pos: [30, 0, z] }, a: { mesh: 'box', body: { mass: 0.5 }, pos: [0, 1, 0] }, b: { mesh: 'box', body: { gravity: 0 }, pos: [32, 1, 0] } }, { settings: FLAT }); run(s, 200); return ['a', 'b'].map((n) => get(s, n).pos); };
  assert.deepEqual(at(-5), at(0)); assert.ok(at(0)[0][1] > 0);
});
test('a script can ask a swimmer for no more than full speed', () => {
  const dive = (y) => { const s = sim({ sea: { zone: { kind: 'water', size: [20, 40, 20] }, pos: [0, -20, 0] }, hero: { character: { control: 'script', move: [0, y, 0] }, pos: [0, -5, 0] } }); run(s, 60); return get(s, 'hero').pos[1]; };
  assert.equal(dive(-5), dive(-1));
});
