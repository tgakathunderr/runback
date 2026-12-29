import { v } from '../core/math.js';

/** About so many places are remembered for one trail, however long it lasts. */
const MOST = 96;
/** Whoever is further away than this one tick later has jumped there; no line is drawn along the way. */
const JUMP = 4;
/** Closer than this is standing still. */
const STILL = 1e-3;

/** Entries of a trail are [tick, x, y, z], or only [tick] where there is a gap. */
export const isPlace = (x) => x?.length > 1;
export const placeOf = (x) => [x[1], x[2], x[3]];

/** Remember where things with a trail are now, and forget where they were too long ago. */
export function runTrails(w) {
  for (const e of w.list) if (e.trail && e.alive) {
    const now = w.clock + 1, life = e.trail.time / w.dt, was = e._.trail || [], kept = e.trail.on ? reach(was, [now, ...e.worldPos], Math.ceil(life / MOST)) : isPlace(was.at(-1)) ? [...was, [now]] : was;
    const first = kept.findIndex((x, i) => i === kept.length - 1 || kept[i + 1][0] > now - life);
    e._.trail = kept.length === 1 && !isPlace(kept[0]) ? [] : kept.slice(Math.max(0, first));
  }
}
/** The newest entry follows the thing until it is `every` ticks from the one before; then it stays and a new one follows. */
function reach(was, here, every) {
  const last = was.at(-1), prev = was.at(-2);
  if (!isPlace(last)) return [...was, here];
  const step = v.dist(placeOf(last), placeOf(here));
  if (step > JUMP) return [...was, [here[0]], here];
  const waits = isPlace(prev) && (last[0] - prev[0] < every || (step < STILL && v.dist(placeOf(prev), placeOf(last)) < STILL));
  return [...(waits ? was.slice(0, -1) : was), here];
}
