import test from 'node:test';
import assert from 'node:assert/strict';
import { Pace } from '../src/web/pace.js';

/** Play for some seconds on a device; time(sharp) is how long it needs for one picture. */
function play(pace, seconds, time) {
  let changes = 0;
  for (let t = 0, k = 0; t < seconds; k++) { const dt = time(pace.sharp, k); t += dt; if (pace.step(dt)) changes++; }
  return changes;
}
const pixels = (full, rest = 0.004) => (sharp) => rest + full * sharp * sharp;
const shownAt = (rate, need) => (sharp, k) => { const every = 1 / rate, n = need(sharp) / every; return Math.max(1, Math.floor(n * (k + 1)) - Math.floor(n * k)) * every; };

test('a fast device keeps every pixel, also when a picture is late now and then', () => {
  const pace = new Pace(); assert.equal(play(pace, 60, (_, k) => (k % 25 ? 1 / 60 : 0.1)), 0); assert.equal(pace.sharp, 1);
});
test('a slow device gets fewer pixels, and no fewer than it needs', () => {
  const pace = new Pace(); play(pace, 30, pixels(0.04)); assert.ok(pace.sharp < 0.85 && pace.sharp > 0.6, String(pace.sharp));
  const screen = new Pace(); play(screen, 30, shownAt(60, pixels(0.045))); assert.ok(screen.sharp < 0.85 && screen.sharp > 0.5, String(screen.sharp));
});
test('a very slow device stops at the least that still looks like something', () => {
  const pace = new Pace(); play(pace, 60, pixels(0.4)); assert.ok(pace.sharp > 0.4 && pace.sharp < 0.5); const { sharp } = pace; play(pace, 60, pixels(0.4)); assert.equal(pace.sharp, sharp);
});
test('when fewer pixels don\'t help, as in a browser that saves power, all of them come back for good', () => {
  for (const time of [() => 1 / 30, () => 1 / 28, () => 0.07]) { const pace = new Pace(); play(pace, 20, time); assert.equal(pace.sharp, 1); assert.equal(play(pace, 60, time), 0, 'and it is not tried over and over'); }
});
test('a device that saves power can still get slow, and one that stops saving power is watched as before', () => {
  const pace = new Pace(); play(pace, 20, () => 1 / 30); play(pace, 20, pixels(0.08)); assert.ok(pace.sharp < 0.9, 'much slower than its usual');
  const awake = new Pace(); play(awake, 20, () => 1 / 30); play(awake, 5, () => 1 / 60); play(awake, 20, pixels(0.032)); assert.ok(awake.sharp < 0.9);
});
