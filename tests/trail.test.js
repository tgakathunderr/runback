import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, FLAT, near } from './helpers.js';
import { buildFrame } from '../src/render/frame.js';
import { renderSoft } from '../src/render/soft.js';
import { hash } from '../src/core/state.js';

const DRIFT = { settings: { gravity: [0, 0, 0], sky: { top: '#000', bottom: '#000' } } };
const comet = (trail = {}, more = {}) => ({ comet: { mesh: { shape: 'sphere', size: 0.2 }, body: { vel: [6, 0, 0], drag: 0 }, trail: { time: 0.5, width: [0.4, 0], colors: ['#ff0000', '#0000ff'], ...trail }, ...more } });
const ribbons = (s, opts) => buildFrame(s.world, opts).draws.filter((d) => d.key.startsWith('trail'));
/** The corners of a ribbon in the world. */
const corners = (d) => Array.from({ length: d.mesh.positions.length / 3 }, (_, i) => [0, 1, 2].map((k) => d.mesh.positions[i * 3 + k] + d.m[12 + k]));

test('a trail reaches from the thing back to where it was that long ago', () => {
  const s = sim(comet(), DRIFT);
  assert.equal(ribbons(s).length, 0, 'nothing behind something that has not moved');
  run(s, 60);
  const [d] = ribbons(s), xs = corners(d).map((p) => p[0]), at = s.world.get('comet').pos[0];
  assert.ok(near(Math.max(...xs), at, 0.01) && near(Math.min(...xs), at - 3, 0.1), `${Math.min(...xs)} to ${Math.max(...xs)}, thing at ${at}`);
});
test('it narrows and changes colour towards its end', () => {
  const s = sim(comet(), DRIFT);
  run(s, 60);
  const [d] = ribbons(s), c = corners(d), wide = (i) => Math.hypot(...[0, 1, 2].map((k) => c[i][k] - c[i + 1][k])), K = d.mesh.colors, last = c.length - 2;
  assert.ok(near(wide(0), 0.4) && wide(last) < 0.02, `${wide(0)} to ${wide(last)}`);
  assert.ok(K[0] > 0.99 && K[2] < 0.01 && K[last * 3] < 0.05 && K[last * 3 + 2] > 0.95);
});
test('a trail that is switched off fades away, and starts anew without a line across the gap', () => {
  const s = sim(comet(), DRIFT), e = s.world.get('comet');
  run(s, 30); e.trail.on = false; run(s, 15);
  assert.equal(ribbons(s).length, 1);
  const end = Math.max(...corners(ribbons(s)[0]).map((p) => p[0]));
  assert.ok(end < e.pos[0] - 1, 'it stays behind');
  e.trail.on = true; run(s, 6);
  assert.equal(ribbons(s).length, 2);
  e.trail.on = false; run(s, 40);
  assert.equal(ribbons(s).length, 0);
});
test('a jump to another place leaves no line across the world', () => {
  const s = sim(comet(), DRIFT);
  run(s, 30); s.world.get('comet').pos = [50, 0, 0]; run(s, 6);
  for (const d of ribbons(s)) { const xs = corners(d).map((p) => p[0]); assert.ok(Math.max(...xs) - Math.min(...xs) < 4); }
});
test('trails are part of the state: rewinding brings them back exactly', () => {
  const s = sim(comet(), DRIFT);
  run(s, 40);
  const shot = s.snapshot(), before = corners(ribbons(s)[0]);
  run(s, 25);
  const once = hash(0, s.snapshot());
  s.restore(shot);
  assert.deepEqual(corners(ribbons(s)[0]), before);
  run(s, 25);
  assert.equal(hash(0, s.snapshot()), once);
});
test('a long trail keeps a limited number of places', () => {
  const s = sim(comet({ time: 20 }), DRIFT);
  run(s, 1500);
  assert.ok(s.world.get('comet')._.trail.length < 110); assert.ok(near(Math.min(...corners(ribbons(s)[0]).map((p) => p[0])), 6 * 5, 0.5));
});
test('between two ticks the trail still touches the thing', () => {
  const s = sim(comet(), DRIFT);
  run(s, 60);
  const e = s.world.get('comet'), prev = new Map([[e.id, { p: [...e.pos], q: [...e.q] }]]);
  run(s, 1);
  const f = buildFrame(s.world, { prev, alpha: 0.5 }), body = f.draws.find((d) => d.id === e.id), [d] = f.draws.filter((x) => x.key.startsWith('trail'));
  assert.ok(near(Math.max(...corners(d).map((p) => p[0])), body.m[12], 0.001));
});
test('a trail that lies flat is a stripe on the ground, whatever the camera does', () => {
  const s = sim(comet({ flat: true }), DRIFT);
  run(s, 60);
  assert.ok(corners(ribbons(s)[0]).every((p) => Math.abs(p[1]) < 1e-6));
});
test('trails are in the picture, in 3D and in 2D', () => {
  for (const settings of [DRIFT.settings, { ...DRIFT.settings, ...FLAT }]) {
    const s = sim({ ...comet({ width: [0.6, 0.6], colors: ['#ff0000', '#ff0000'] }), cam: { camera: { ortho: 6 }, pos: [0, 0, 10] } }, { settings });
    s.world.get('comet').pos = [-3, 0, 0]; run(s, 45);
    const out = renderSoft(s.bundle, buildFrame(s.world, { size: [120, 80] })), x = Math.round(60 + (s.world.get('comet').pos[0] - 1) * 80 / 12), at = (40 * 120 + x) * 4;
    assert.ok(out.data[at] > 120 && out.data[at + 2] < 80, `${[...out.data.slice(at, at + 3)]}`);
  }
});
