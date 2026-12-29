import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, GROUND, FLAT, near } from './helpers.js';
import { quat, v } from '../src/core/math.js';

const at = (s, n) => s.world.get(n).pos;

test('free fall matches the closed form', () => {
  const s = sim({ a: { mesh: 'sphere', body: {}, pos: [0, 100, 0] } });
  run(s, 60);
  assert.ok(near(at(s, 'a')[1], 100 - 0.5 * 20, 0.1), `y=${at(s, 'a')[1]}`);
});

test('every primitive comes to rest on the ground at its own half height', () => {
  const shapes = { box: 0.5, sphere: 0.5, capsule: 0.5, cylinder: 0.5, cone: 0.5, wedge: 0.5 };
  const ents = { ground: GROUND };
  Object.keys(shapes).forEach((k, i) => { ents[k] = { mesh: { shape: k, size: [1, k === 'capsule' ? 2 : 1, 1] }, body: {}, pos: [i * 3, 2, 0] }; });
  const s = sim(ents);
  run(s, 400);
  for (const k of Object.keys(shapes)) {
    const y = at(s, k)[1];
    assert.ok(y > 0.15 && y < 1.05, `${k} rests at ${y}`);
    assert.ok(v.len(s.world.get(k).vel) < 0.05, `${k} still moves`);
  }
});

test('a ten-high stack stays up and falls asleep', () => {
  const ents = { ground: GROUND };
  for (let i = 0; i < 10; i++) ents[`b${i}`] = { mesh: 'box', body: {}, pos: [0, 0.5 + i, 0] };
  const s = sim(ents);
  run(s, 400);
  assert.ok(near(at(s, 'b9')[1], 9.5, 0.08), `top at ${at(s, 'b9')[1]}`);
  assert.equal(s.phys.stats.asleep, 10);
});

test('sleeping bodies wake when their support is destroyed', () => {
  const s = sim({ ground: GROUND, shelf: { mesh: { size: [2, 0.2, 2] }, body: { kind: 'static' }, pos: [0, 3, 0] }, crate: { mesh: 'box', body: {}, pos: [0, 3.6, 0] } });
  run(s, 120);
  assert.equal(s.phys.stats.asleep, 1);
  s.world.destroy(s.world.get('shelf'));
  run(s, 120);
  assert.ok(near(at(s, 'crate')[1], 0.5), `crate at ${at(s, 'crate')[1]}`);
});

test('a fast bullet does not tunnel through a thin wall', () => {
  const s = sim({ wall: { mesh: { size: [0.1, 4, 4] }, body: { kind: 'static' }, pos: [10, 0, 0] }, bullet: { mesh: { shape: 'sphere', size: 0.2 }, body: { vel: [200, 0, 0], gravity: 0 }, pos: [0, 0, 0] } });
  run(s, 60);
  assert.ok(at(s, 'bullet')[0] < 10, `bullet at ${at(s, 'bullet')[0]}`);
});

test('bounce conserves the expected share of height', () => {
  const s = sim({ ground: GROUND, ball: { mesh: 'sphere', body: { bounce: 0.8 }, pos: [0, 5.5, 0] } });
  let peak = 0, down = false;
  for (let i = 0; i < 200; i++) { s.step(); const y = at(s, 'ball')[1] - 0.5; if (y < 0.1) down = true; if (down) peak = Math.max(peak, y); }
  assert.ok(near(peak, 5 * 0.64, 0.35), `peak ${peak}`);
});

test('friction decides whether a box slides down a ramp', () => {
  const ramp = (friction) => {
    const q = 20;
    return sim({ ramp: { mesh: { size: [40, 1, 4] }, body: { kind: 'static', friction }, rot: [0, 0, -q] }, b: { mesh: 'box', body: { friction }, pos: quat.rotate(quat.euler([0, 0, -q]), [-10, 1.01, 0]), rot: [0, 0, -q] } });
  };
  const grip = ramp(0.8), ice = ramp(0.05), x0 = at(grip, 'b')[0];
  run(grip, 120); run(ice, 120);
  assert.ok(Math.abs(at(grip, 'b')[0] - x0) < 0.1, 'grippy box should hold');
  assert.ok(at(ice, 'b')[0] - x0 > 4, 'icy box should slide');
});

test('a box slides across the seam between two floors without catching', () => {
  const s = sim({ a: { mesh: { size: [10, 1, 10] }, body: { kind: 'static', friction: 0 }, pos: [-5, -0.5, 0] }, b: { mesh: { size: [10, 1, 10] }, body: { kind: 'static', friction: 0 }, pos: [5, -0.5, 0] }, box: { mesh: 'box', body: { vel: [6, 0, 0], friction: 0 }, pos: [-4, 0.5, 0] } });
  run(s, 60);
  assert.ok(at(s, 'box')[0] > 1.8, `stuck at ${at(s, 'box')[0]}`);
  assert.ok(near(at(s, 'box')[1], 0.5, 0.03));
});

test('terrain meshes hold spheres, boxes and capsules', () => {
  const heights = Array.from({ length: 9 }, (_, r) => Array.from({ length: 9 }, (_, c) => ((r - 4) ** 2 + (c - 4) ** 2) * 0.05));
  const s = sim({ land: { mesh: { shape: 'bowl' }, body: { kind: 'static' } }, ball: { mesh: 'sphere', body: {}, pos: [3, 5, 0] }, box: { mesh: 'box', body: {}, pos: [-3, 5, 0] }, cap: { mesh: { shape: 'capsule', size: [0.8, 1.6, 0.8] }, body: {}, pos: [0, 5, 3] } }, { meshes: { bowl: { heights, size: [16, 1, 16] } } });
  run(s, 600);
  for (const n of ['ball', 'box', 'cap']) assert.ok(at(s, n)[1] > 0.1 && at(s, n)[1] < 3, `${n} at ${at(s, n)}`);
});

test('dynamic mesh assets collide with their convex hull', () => {
  const s = sim({ ground: GROUND, gem: { mesh: { shape: 'gem' }, body: {}, pos: [0, 3, 0] } }, { meshes: { gem: { parts: [{ shape: 'cone', size: 1, pos: [0, 0.5, 0] }, { shape: 'cone', size: 1, pos: [0, -0.5, 0], rot: [180, 0, 0] }] } } });
  run(s, 300);
  assert.ok(at(s, 'gem')[1] > 0.2 && at(s, 'gem')[1] < 1.1, `gem at ${at(s, 'gem')}`);
});

test('joints: rope length, hinge plane, weld and spring', () => {
  const s = sim({
    bob: { mesh: 'sphere', body: {}, pos: [4, 10, 0], joint: { kind: 'rope', toAnchor: [0, 10, 0] } },
    door: { mesh: { size: [2, 0.2, 0.2] }, body: {}, pos: [21, 5, 0], joint: { kind: 'hinge', anchor: [-1, 0, 0], axis: [0, 0, 1] } },
    a: { mesh: 'box', body: {}, pos: [40, 10, 0] }, b: { mesh: 'box', body: {}, pos: [41, 10, 0], joint: { kind: 'fixed', to: 'a', anchor: [-0.5, 0, 0] } },
    weight: { mesh: 'box', body: {}, pos: [60, 8, 0], joint: { kind: 'spring', toAnchor: [60, 10, 0], stiff: 2 } },
  }, { settings: { killY: -1e4 } });
  for (let i = 0; i < 240; i++) { s.step(); assert.ok(v.dist(at(s, 'bob'), [0, 10, 0]) < 4.1, 'rope stretched'); }
  assert.ok(Math.abs(at(s, 'door')[2]) < 0.02, 'hinge left its plane');
  assert.ok(near(v.dist(at(s, 'door'), [20, 5, 0]), 1, 0.03), 'hinge pivot drifted');
  assert.ok(near(v.dist(at(s, 'a'), at(s, 'b')), 1, 0.02), 'weld came apart');
  assert.ok(near(at(s, 'weight')[1], 8 - 20 / (2 * Math.PI * 2) ** 2, 0.15), `spring settles at ${at(s, 'weight')[1]}`);
});

test('hinge motors turn and limits hold', () => {
  const s = sim({ fan: { mesh: { size: [2, 0.2, 0.2] }, body: { gravity: 0 }, joint: { kind: 'hinge', axis: [0, 0, 1], motor: 180, torque: 50 } }, gate: { mesh: { size: [2, 0.2, 0.2] }, body: {}, pos: [10, 0, 0], joint: { kind: 'hinge', anchor: [-1, 0, 0], axis: [0, 0, 1], limits: [-30, 30] } } });
  run(s, 180);
  assert.ok(near(s.world.get('fan').body.spin[2], Math.PI, 0.05), `spin ${s.world.get('fan').body.spin}`);
  assert.ok(near(s.world.get('gate').rot[2], -30, 1.5), `gate at ${s.world.get('gate').rot[2]}`);
});

test('things that fall out of the world are removed and reported', () => {
  const s = sim({ rock: { mesh: 'box', body: {}, pos: [0, 1, 0] }, held: { mesh: 'box', body: { kind: 'static' }, pos: [0, -50, 9] } }, { settings: { killY: -20 } });
  let said = '';
  for (let i = 0; i < 120; i++) { s.step(); said += s.world.log.map((l) => l.text).join(); }
  assert.equal(s.world.get('rock'), null); assert.ok(s.world.get('held')); assert.match(said, /rock fell out of the world/);
});

test('2D scenes stay in the plane', () => {
  const s = sim({ floor: { sprite: { size: [40, 1] }, body: { kind: 'static' }, pos: [0, -0.5] }, a: { sprite: { size: [1, 1] }, body: { spin: [3, 3, 3], vel: [1, 0, 4] }, pos: [0, 4] } }, { settings: FLAT });
  run(s, 200);
  const e = s.world.get('a');
  assert.equal(e.pos[2], 0);
  assert.ok(Math.abs(e.rot[0]) < 1e-6 && Math.abs(e.rot[1]) < 1e-6);
});

test('triggers report enter and exit without blocking, and do not fall', () => {
  const s = sim({ zone: { mesh: { size: 2 }, body: { trigger: true }, pos: [0, 5, 0] }, ball: { mesh: 'sphere', body: {}, pos: [0, 10, 0] } });
  const log = run(s, 120);
  assert.deepEqual(log.filter((l) => l.type === 'enter' || l.type === 'exit').map((l) => l.type), ['enter', 'exit']);
  assert.equal(at(s, 'zone')[1], 5);
});

test('kinematic platforms carry bodies', () => {
  const s = sim({ lift: { mesh: { size: [3, 0.5, 3] }, body: { kind: 'kinematic' }, mover: { path: [[0, 0, 0], [6, 0, 0]], speed: 2 } }, crate: { mesh: 'box', body: {}, pos: [0, 0.76, 0] } });
  run(s, 120);
  assert.ok(near(at(s, 'crate')[0], at(s, 'lift')[0], 0.3), `crate ${at(s, 'crate')[0]} lift ${at(s, 'lift')[0]}`);
});

test('ignore lists and one-way platforms', () => {
  const s = sim({ ground: GROUND, ghost: { mesh: 'box', body: { ignore: ['ground'] }, pos: [0, 1, 0] },
    ledge: { mesh: { size: [4, 0.2, 4] }, tags: ['oneway'], body: { kind: 'static' }, pos: [20, 3, 0] }, up: { mesh: { shape: 'sphere', size: 0.5 }, body: { vel: [0, 14, 0] }, pos: [20, 1, 0] } }, { settings: { killY: -1e4 } });
  run(s, 200);
  assert.ok(at(s, 'ghost')[1] < -5);
  assert.ok(near(at(s, 'up')[1], 3.35, 0.05), `ball at ${at(s, 'up')[1]}`);
});

test('raycast and overlap find the right things', () => {
  const s = sim({ ground: GROUND, box: { mesh: 'box', tags: ['x'], body: { kind: 'static' }, pos: [5, 1, 0] }, ball: { mesh: 'sphere', body: { kind: 'static' }, pos: [9, 1, 0] }, cap: { mesh: { shape: 'capsule', size: [1, 3, 1] }, body: { kind: 'static' }, pos: [0, 1.5, 8] } });
  const h = s.api.raycast([0, 1, 0], [1, 0, 0]);
  assert.equal(h.entity.name, 'box'); assert.ok(near(h.dist, 4.5, 1e-9)); assert.deepEqual(h.normal, [-1, 0, 0]);
  assert.equal(s.api.raycast([0, 1, 0], [1, 0, 0], 100, { ignore: ['x'] }).entity.name, 'ball');
  assert.ok(near(s.api.raycast([0, 1, 0], [0, 0, 1]).dist, 7.5, 1e-9));
  assert.equal(s.api.raycast([0, 1, 0], [0, 1, 0]), null);
  assert.deepEqual(s.api.overlap([5, 1, 1], 0.6).map((e) => e.name), ['box']);
});
test('a ray hits terrain where the ground is, whichever triangle that is', () => {
  const heights = Array.from({ length: 9 }, (_, i) => Array.from({ length: 9 }, (_, k) => Math.round(3 * Math.sin(i * 1.7) * Math.cos(k * 1.3) * 100) / 100));
  const s = sim({ land: { mesh: 'land', body: 'static' } }, { meshes: { land: { heights, size: [16, 1, 16] } } });
  s.step({});
  for (let x = -7; x <= 7; x++) for (let z = -7; z <= 7; z++) {
    const hit = s.phys.raycast([x, 20, z], [0, -1, 0], 40), node = x % 2 === 0 && z % 2 === 0 ? heights[(z + 8) / 2][(x + 8) / 2] : null;
    assert.ok(hit && hit.normal[1] > 0.05, `nothing under ${x}, ${z}`);
    if (node !== null) assert.ok(near(hit.point[1], node, 1e-6), `${hit.point[1]} instead of ${node} at ${x}, ${z}`);
  }
  assert.equal(s.phys.raycast([0, -20, 0], [0, 1, 0], 40), null); // from below there is nothing to hit
});

/** Boxes that lie about in a pit, every one turned differently. */
const heap = (many, size) => {
  const wall = (x, z, sx, sz) => ({ mesh: { size: [sx, 12, sz] }, body: { kind: 'static' }, pos: [x, 5, z] }), W = 4;
  return { ground: GROUND, a: wall(-W, 0, 1, 2 * W + 1), b: wall(W, 0, 1, 2 * W + 1), c: wall(0, -W, 2 * W + 1, 1), d: wall(0, W, 2 * W + 1, 1),
    ...Object.fromEntries(Array.from({ length: many }, (_, i) => [`box${i}`, { mesh: { size }, body: {}, rot: [i * 37 % 90, i * 53 % 90, i * 71 % 90], pos: [i % 4 * 1.7 - 2.5, 1.5 + Math.floor(i / 16) * 1.9, Math.floor(i / 4) % 4 * 1.7 - 2.5] }])) };
};

test('a heap of boxes comes to rest instead of trembling for ever', () => {
  for (const size of [[1, 1, 1], [1.6, 0.5, 0.9]]) {
    const s = sim(heap(120, size));
    for (let i = 0; i < 900 && s.phys.stats.asleep < 120; i++) s.step({});
    assert.equal(s.phys.stats.asleep, 120, `boxes of ${size} still move after ${s.tick} ticks`);
    for (const e of s.world.list) if (e.body?.kind === 'dynamic') assert.ok(e.pos[1] > 0.2 && Math.abs(e.pos[0]) < 4 && Math.abs(e.pos[2]) < 4, `${e.name} is at ${e.pos}`);
  }
});

test('a heap that is still settling goes on the same after a rewind', () => {
  const s = sim(heap(40, [1, 1, 1])); run(s, 90);
  const snap = s.world.snapshot(), after = () => { run(s, 120); return s.world.hash(); }, first = after();
  s.restore(snap);
  assert.equal(after(), first);
});

test('a box that lay still for long and is then tossed gently comes down again', () => {
  for (const vy of [0.7, 0.98, 1.31]) {
    const s = sim({ ground: GROUND, a: { body: { friction: 0 }, pos: [0, 0.5, 0] }, top: { mesh: 'sphere', body: { friction: 0, gravity: 0, lock: ['px', 'py', 'pz'], spinDrag: 0 }, pos: [0.999, 0.5, 0] } });
    for (let i = 0; i < 200; i++) { s.world.get('top').body.spin = [0, 3, 0]; s.step({}); } // what turns beside it keeps it awake
    const a = s.world.get('a'); assert.ok(!a._.z); a.pos = [-3, 0.5, 0]; a.body.vel = [0, vy, 0]; run(s, 300);
    assert.ok(near(a.pos[1], 0.5, 0.01), `after a toss of ${vy} it hangs at ${a.pos[1]}`);
  }
});
test('where little pulls, things fall as well when their support goes', () => {
  const s = sim({ ground: GROUND, shelf: { mesh: { size: [3, 0.2, 3] }, body: { kind: 'static' }, pos: [0, 3, 0] }, a: { mesh: 'box', body: {}, pos: [0, 3.6, 0] }, b: { mesh: 'box', body: {}, pos: [0.999, 3.6, 0] } }, { settings: { gravity: [0, -1.5, 0] } });
  for (let i = 0; i < 200; i++) { s.world.get('b').body.spin = [0, 0, 0.5]; s.step({}); }
  s.world.get('shelf').destroy(); s.world.get('b').destroy(); run(s, 400); assert.ok(at(s, 'a')[1] < 0.6, `it hangs at ${at(s, 'a')}`);
});
test('nothing falls asleep in the air, however long it lay still before', () => {
  const s = sim({ ground: GROUND, shelf: { mesh: { size: [3, 0.2, 3] }, body: { kind: 'static' }, pos: [0, 6, 0] }, a: { mesh: 'box', body: {}, pos: [0, 6.6, 0] }, top: { mesh: 'box', body: {}, pos: [0.1, 7.6, 0] } });
  run(s, 200); s.world.get('shelf').destroy(); run(s, 100);
  assert.ok(at(s, 'a')[1] < 0.6 && at(s, 'top')[1] < 1.7, `${at(s, 'a')} and ${at(s, 'top')}`);
});

test('a box that trembles on its spot does not keep a heap awake, and one that slides off does', () => {
  const s = sim({ ground: GROUND, box: { mesh: 'box', body: {}, pos: [0, 0.5, 0] } }), box = s.world.get('box');
  // Knocked to and fro by a hair, faster than what counts as still.
  for (let i = 0; i < 200 && s.phys.stats?.asleep !== 1; i++) { box.body.vel = [i % 2 ? 0.2 : -0.2, 0, 0]; s.step({}); }
  assert.equal(s.phys.stats.asleep, 1);
  const icy = sim({ ground: { ...GROUND, body: { kind: 'static', friction: 0 } }, box: { mesh: 'box', body: { friction: 0 }, pos: [0, 0.5, 0] } }), slow = icy.world.get('box');
  slow.body.vel = [0.1, 0, 0]; run(icy, 300);
  assert.equal(icy.phys.stats.asleep, 0); assert.ok(slow.pos[0] > 0.4);
});
