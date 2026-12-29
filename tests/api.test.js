import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, errorsIn, near, GROUND, FLAT } from './helpers.js';

const one = (code, extra = {}, opts = {}) => sim({ a: { script: 'a', ...extra } }, { scripts: { a: code }, ...opts });
/** Run one line inside start() and return what it left in w.vars.out. */
const evalIn = (line, ents = {}, opts = {}) => {
  const s = sim({ ...ents, zz: { script: 'zz' } }, { ...opts, scripts: { zz: `export function start(self, w) { w.vars.out = ${line}; }` } }), log = run(s, 1);
  assert.deepEqual(errorsIn(log), []);
  return s.world.vars.out;
};

test('near lists by distance and leaves out the one asking', () => {
  const at = (x, tags) => ({ pos: [x, 0, 0], tags }), ents = { me: at(0, ['t']), far: at(9, ['t']), b: at(3, ['t']), c: at(1, ['t']), other: at(0.5, []) };
  assert.deepEqual(evalIn("w.near(w.get('me'), 5, 't').map((e) => e.name)", ents), ['c', 'b']);
});
test('all finds by tag, prefab or component', () => {
  const ents = { a: { prefab: 'rock' }, b: { mesh: 'box', tags: ['x'] }, c: { light: 'point' } }, opts = { prefabs: { rock: { mesh: 'sphere' } } };
  assert.deepEqual(evalIn("['rock', 'mesh', 'light', 'x', 'nope'].map((t) => w.all(t).length)", ents, opts), [1, 2, 1, 1, 0]);
});
test('paths go around walls, and are null when there is no way', () => {
  const wall = (z, len) => ({ mesh: { size: [1, 3, len] }, body: 'static', pos: [0, 1.5, z] });
  const p = [[-4, 0, 0], ...evalIn('w.path([-4, 0, 0], [4, 0, 0])', { ground: GROUND, wall: wall(0, 6) })], long = p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[2] - p[i][2]), 0);
  assert.ok(p.some((q) => Math.abs(q[2]) > 3) && long > 8.5 && long < 14, JSON.stringify(p));
  const box = Object.fromEntries([[0, 3, 7, 1], [0, -3, 7, 1], [3, 0, 1, 7], [-3, 0, 1, 7]].map(([x, z, w, d], i) => [`w${i}`, { mesh: { size: [w, 3, d] }, body: 'static', pos: [x, 1.5, z] }]));
  assert.equal(evalIn('w.path([0, 0, 0], [9, 0, 0])', { ground: GROUND, ...box }), null);
});
test('nav walks a plain entity around a wall to its target', () => {
  const s = sim({ ground: GROUND, wall: { mesh: { size: [1, 3, 6] }, body: 'static', pos: [0, 1.5, 0] }, goal: { pos: [4, 0.5, 0] }, bot: { mesh: { size: 0.5 }, nav: { target: 'goal', speed: 5 }, pos: [-4, 0.5, 0] } });
  let clear = true;
  for (let i = 0; i < 260; i++) { s.step({}); const p = s.world.get('bot').pos; if (Math.abs(p[0]) < 0.5 && Math.abs(p[2]) < 3) clear = false; }
  assert.ok(clear, 'went through the wall'); assert.ok(near(s.world.get('bot').pos[0], 4, 1.6), `ended at ${s.world.get('bot').pos}`);
});
test('aim turns the pointer into a place in the world', () => {
  const look = (cam, p, opts = {}) => {
    const s = sim({ cam, a: { script: 'a' } }, { scripts: { a: 'export function update(self, w) { w.vars.out = w.aim(); }' }, ...opts });
    s.step({ pointer: p });
    return s.world.vars.out;
  };
  const top = look({ camera: { look: [0, 0, 0] }, pos: [0, 10, 0.001] }, [0, 0]);
  assert.ok(near(top[0], 0, 0.01) && near(top[1], 0, 1e-6) && near(top[2], 0, 0.01));
  assert.ok(look({ camera: { look: [0, 0, 0] }, pos: [0, 10, 0.001] }, [0.5, 0])[0] > 2);
  const flat = look({ camera: { ortho: 5 } }, [0, 1], { settings: FLAT }); assert.ok(near(flat[1], 5, 1e-6));
});
test('random helpers stay in range and repeat with the seed', () => {
  const line = "Array.from({ length: 200 }, () => [w.range(2, 3), w.int(1, 6), w.pick(['a', 'b']), w.chance(0.5)])", a = evalIn(line), b = evalIn(line);
  assert.deepEqual(a, b); assert.ok(a.every(([r, d, p]) => r >= 2 && r < 3 && d >= 1 && d <= 6 && 'ab'.includes(p)));
  assert.equal(new Set(a.map((x) => x[1])).size, 6); assert.equal(new Set(a.map((x) => x[3])).size, 2);
});
test('buttons report going down, staying down and coming up once each', () => {
  const s = one("export function update(self, w) { const st = self.state; st.log = [...(st.log || []), (w.pressed('jump') ? 'p' : '') + (w.held('jump') ? 'h' : '') + (w.released('jump') ? 'r' : '')]; st.axis = w.axis('move'); }");
  run(s, 'wait jump:2 left:2');
  assert.deepEqual([s.world.get('a').state.log, s.world.get('a').state.axis], [['', 'ph', 'h', 'r', ''], [-1, 0]]);
});
test('mistakes in calls are explained where they happen', () => {
  for (const [line, why] of [["w.held('move')", /use w\.axis/], ["w.axis('jump')", /use w\.held/], ["w.held('jmp')", /"jump"/], ["w.after(1, () => 1)", /not a function/], ["w.sound('x')", /no sound/], ["w.load('mian')", /"main"/], ["w.spawn({ parent: 'zz' })", /parent "zz"/], ["w.spawn('p', [1, 2, 3])", /overrides is an object/], ["self.add('bodyy')", /"body"/], ["self.add('body', { mas: 1 })", /"mass"/], ["self.remove('zz')", /no component/], ["w.tween(self, 'poss', 1, 1)", /poss/]]) assert.match(errorsIn(run(one(`export function start(self, w) { ${line}; }`), 1))[0] || 'no error', why, line);
});
test('components can be added and removed while running', () => {
  const s = one("export function start(self) { self.add('body', { kind: 'dynamic' }); self.add('mesh', { shape: 'box' }); }\nexport function update(self, w) { if (w.tick === 30) self.remove('body'); }", { pos: [0, 50, 0] });
  run(s, 30); const y = s.world.get('a').pos[1]; assert.ok(y < 49.5);
  run(s, 30); assert.ok(near(s.world.get('a').pos[1], y, 0.4) && !s.world.get('a').body);
});
test('tags and lookAt behave', () => {
  const s = one("export function start(self, w) { self.tag('hot', 'hot').untag('cold'); self.lookAt([10, 0, 0]); w.vars.out = [self.tags, self.is('hot'), self.forward.map(Math.round)]; }", { tags: ['cold', 'big'] });
  run(s, 1); assert.deepEqual(s.world.vars.out, [['big', 'hot'], true, [1, 0, 0]]);
});
test('sound calls reach the log with their volume', () => {
  const s = one("export function start(self, w) { w.sound('ping', { volume: 0.3 }); }", {}, { sounds: { ping: {} } });
  assert.deepEqual(run(s, 1).filter((l) => l.type === 'sound').map((l) => [l.sound, l.volume]), [['ping', 0.3]]);
});
test('rays hit triangle meshes, which also hold things up', () => {
  const s = sim({ hill: { mesh: 'hill', body: { kind: 'static', shape: 'mesh' } }, ball: { mesh: 'sphere', body: {}, pos: [0.3, 4, 0.2] } }, { meshes: { hill: { heights: [[1, 1, 1], [1, 1, 1], [1, 1, 1]], size: [8, 1, 8] } } });
  run(s, 1); const hit = s.api.raycast([0.3, 9, 0.2], [0, -1, 0], 20, { ignore: [s.world.get('ball')] });
  assert.equal(hit.entity.name, 'hill'); assert.ok(near(hit.normal[1], 1, 1e-6));
  run(s, 150);
  assert.ok(near(s.world.get('ball').pos[1], hit.point[1] + 0.5, 0.06), `ball at ${s.world.get('ball').pos[1]}, ground at ${hit.point[1]}`);
});
test('a crowd of bodies settles without falling through or leaking', () => {
  const crowd = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`b${i}`, { mesh: 'box', body: {}, pos: [(i % 10) * 1.3 - 6, 1 + Math.floor(i / 40) * 1.4, (Math.floor(i / 10) % 4) * 1.3] }])), s = sim({ ground: GROUND, ...crowd });
  run(s, 120);
  const low = s.world.list.filter((e) => e.body?.kind === 'dynamic').map((e) => e.pos[1]);
  assert.equal(low.length, 120); assert.ok(Math.min(...low) > 0.4, `lowest at ${Math.min(...low)}`);
});
