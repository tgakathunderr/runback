import { parsePlan, planTicks } from '../core/input.js';
import { buildFrame } from '../render/frame.js';
import { batchKey } from '../render/batch.js';
import { n } from './observe.js';
import { RunbackError } from '../core/world.js';

/** A run plays out the same every time, so each tick can be timed this often and its quickest time taken: that leaves other programs' noise out. */
const REPEATS = 3, LOOK_BACK = 600, WAIT = 120, SHOWN = 8;
const add = (map, key, ms, calls = 0) => { const x = map.get(key) || { ms: 0, calls: 0 }; map.set(key, { ms: x.ms + ms, calls: x.calls + calls }); };

/** Collects the times of one tick at a time. The simulation tells it what it is about to do. */
class Probe {
  constructor(clock) { this.clock = clock; this.begin(); }
  begin() { this.parts = new Map(); this.scripts = new Map(); this.part = null; this.from = this.since = this.clock(); }
  mark(name) {
    const now = this.clock();
    if (this.part) add(this.parts, this.part, now - this.since);
    this.part = name; this.since = now;
  }
  script(name, hook) { const from = this.clock(); return () => add(this.scripts, `${name} ${hook}`, this.clock() - from, 1); }
  end() { this.mark(null); return { ms: this.since - this.from, parts: this.parts, scripts: this.scripts }; }
}

/**
 * Where the time goes. Plays the input from this moment, or, without one, once
 * more what led here, in a game of its own that nobody else sees.
 * clock returns milliseconds. Returns {from, ticks, ms, worst, parts, scripts, counts, picture}.
 */
export function profile(line, { input, clock = () => performance.now() } = {}) {
  const steps = input ? parsePlan(input, line.sim.bundle.config) : line.tick ? null : [[{}, WAIT]], from = steps ? line.tick : Math.max(0, line.tick - LOOK_BACK);
  const frames = steps ? steps.flatMap(([f, k]) => Array(k).fill(f)) : line.inputs.slice(from, line.tick);
  if (!frames.length) throw new RunbackError(`"${input.trim()}" lasts no time, so there is nothing to measure: write for example "right:120", or leave the input out`);
  return line.guard(() => {
    const sim = line.fresh(), home = startAt(sim, line, from), probe = new Probe(clock), runs = [];
    for (let i = 0; i < REPEATS; i++) { sim.restore(home); runs.push(time(sim, frames, probe)); }
    return { from, ticks: frames.length, ...summary(runs, from), ...weigh(sim, clock) };
  }, frames.length * (REPEATS + 1) + (steps ? planTicks(steps) : LOOK_BACK));
}
/** Bring a new game to a tick of the recorded run. Returns its state there. */
function startAt(sim, line, tick) {
  if (tick === line.tick) return line.sim.snapshot();
  const key = Math.max(-1, ...[...line.keys.keys()].filter((k) => k <= tick));
  if (key >= 0) sim.restore(line.keys.get(key));
  while (sim.tick < tick) sim.step(line.inputs[sim.tick]);
  return sim.snapshot();
}
function time(sim, frames, probe) {
  sim.watch(probe);
  try {
    return frames.map((f) => { probe.begin(); sim.step(f); return probe.end(); });
  } finally { sim.watch(null); }
}
/** The quickest of the runs for every tick, and from those the averages and the slowest tick. */
function summary(runs, from) {
  const ticks = runs[0].map((_, i) => {
    const all = runs.map((r) => r[i]), best = (kind) => new Map([...all[0][kind]].map(([k, x]) => [k, { ms: Math.min(...all.map((a) => a[kind].get(k)?.ms ?? Infinity)), calls: x.calls }]));
    return { tick: from + i, ms: Math.min(...all.map((a) => a.ms)), parts: best('parts'), scripts: best('scripts') };
  });
  const mean = (kind) => {
    const sum = new Map();
    for (const t of ticks) for (const [k, x] of t[kind]) add(sum, k, x.ms, x.calls);
    return ranked(sum, ticks.length);
  };
  const worst = ticks.reduce((a, b) => (b.ms > a.ms ? b : a));
  return { ms: ticks.reduce((s, t) => s + t.ms, 0) / ticks.length, worst: { tick: worst.tick, ms: worst.ms, parts: ranked(worst.parts, 1), scripts: ranked(worst.scripts, 1) }, parts: mean('parts'), scripts: mean('scripts') };
}
const ranked = (map, k) => [...map].map(([name, x]) => ({ name, ms: x.ms / k, calls: x.calls / k })).sort((a, b) => b.ms - a.ms || (a.name < b.name ? -1 : 1));

/** How much there is to simulate, to draw and to remember at the end of it. */
function weigh(sim, clock) {
  const w = sim.world, times = [];
  let f;
  for (let i = 0; i < REPEATS; i++) { const t = clock(); f = buildFrame(w); times.push(clock() - t); }
  const seen = f.draws.filter((d) => d.seen), { bodies, asleep, contacts } = sim.phys.stats;
  return { picture: Math.min(...times), counts: { entities: w.list.length, bodies, asleep, contacts, draws: seen.length, batches: new Set(seen.map(batchKey)).size, triangles: seen.reduce((s, d) => s + (d.count || d.mesh.indices.length) / 3, 0), lights: f.lights.length + (f.sun ? 1 : 0), bytes: JSON.stringify(sim.snapshot()).length } };
}

/** The same for reading. */
export function profileText({ from, ticks, ms, worst, parts, scripts, counts: c, picture }, { fps = 60 } = {}) {
  const top = (list) => list.filter((x) => n(x.ms) !== '0' || x.calls).slice(0, SHOWN), row = (x) => `  ${n(x.ms).padStart(6)}  ${ms ? `${Math.round(100 * x.ms / ms)}%`.padStart(4) : '  0%'}  ${x.name}${x.calls ? `, ${n(x.calls)} call${x.calls === 1 ? '' : 's'}` : ''}`, more = (list) => (list.length > SHOWN ? `\n  and ${list.length - SHOWN} more` : '');
  const share = (list) => top(list).slice(0, 4).filter((x) => x.ms > 0).map((x) => `${x.name} ${n(x.ms)}`).join(', ');
  return [`${ticks} ticks from tick ${from}, each the quickest of ${REPEATS} runs on this computer`,
    `a tick takes ${n(ms)} ms on average and ${n(worst.ms)} ms at worst, at tick ${worst.tick}. At ${fps} a second there are ${n(1000 / fps)} ms for the tick and the picture`,
    `ms a tick:\n${top(parts).map(row).join('\n')}`,
    scripts.length ? `scripts, ms a tick:\n${top(scripts).map(row).join('\n')}${more(scripts)}` : '',
    `tick ${worst.tick}: ${share(worst.parts) || 'nothing'}${worst.scripts.some((x) => x.ms > 0) ? `; ${share(worst.scripts)}` : ''}`,
    `to simulate: ${c.entities} entities, ${c.bodies} colliders (${c.asleep} asleep), ${c.contacts} contacts`,
    `to draw: ${c.draws} surfaces in ${c.batches} batches, ${c.triangles} triangles, ${c.lights} light${c.lights === 1 ? '' : 's'}, ${n(picture)} ms to work out what is in the picture`,
    `to remember: ${n(c.bytes / 1024)} KB for each moment`].filter(Boolean).join('\n');
}
