import { cleanPart } from '../core/input.js';
import { combine, lasting, partOf, MAX_PLAYERS } from '../core/players.js';

/** How often players compare fingerprints of their worlds, in ticks. */
export const CHECK_EVERY = 120;
/** Snapshots are this many ticks apart; inputs are sent this many ticks early; a guess may run this far ahead. */
const SNAP_EVERY = 3, MARGIN = 2, MAX_MARGIN = 20, MAX_GUESS = 60;
/** Clock corrections: hurry or dawdle by at most these shares, unless further off than this many ticks. */
const HURRY = 0.5, DAWDLE = 0.1, FAR = 20, PINGS = 10, PING_MS = 400;
/** Until the first answer arrives the round trip is taken to be this long. After this long without a late input the margin shrinks again. In milliseconds. */
const FIRST_RTT = 100, CALM = 5000;
/** Sounds of a corrected moment are still worth playing if it is this recent, in ticks. */
const HEARD = 12;

/**
 * One player's side of an online match. Your own inputs act at once. What the
 * others do is guessed (they keep doing what they did) until the room says what
 * really happened; if a guess was wrong, the world goes back to that tick and
 * plays on with the truth. Because the engine is deterministic, everybody ends
 * up in exactly the same world having exchanged nothing but inputs.
 */
export class Online {
  /** start({scene, seed}) makes the simulation, send(message) talks to the room, now() is a clock in milliseconds. */
  constructor({ start, config, send, now, onSound = () => {}, budget = Infinity }) {
    Object.assign(this, { start, config, send, now, onSound, budget, sim: null, you: 0, fps: config.fps || 60, at: 0, error: '', splits: 0 });
    this.stats = { corrections: 0, redone: 0, worst: 0, late: 0 };
    this.pings = []; this.pinged = -Infinity; this.base = null; this.margin = MARGIN; this.missed = 0;
  }
  reset() {
    this.sim = this.start(this.match);
    Object.assign(this, { used: new Map(), mine: new Map(), snaps: new Map(), marks: new Map(), heard: new Map(), redo: Infinity, prev: new Map(), shift: new Map() });
  }
  /** Ticks the room has agreed on. */
  get agreed() { return this.truth?.length ?? 0; }
  get tick() { return this.sim?.tick ?? 0; }
  /** How far between this tick and the next one we are, for drawing. */
  get alpha() { return Math.min(1, Math.max(0, this.at - this.tick + 1)); }
  /** Milliseconds to the room and back. */
  get ping() { return this.base ? Math.round(this.base.rtt) : 0; }

  receive(m) {
    if (m.t === 'welcome') {
      Object.assign(this, { you: m.you, match: { scene: m.scene, seed: m.seed }, truth: [] });
      this.reset(); this.learn(m); this.base = { at: this.now(), clock: m.clock + FIRST_RTT / 2000 * this.fps, rtt: FIRST_RTT };
      this.at = this.target();
    } else if (m.t === 'f') this.learn(m);
    else if (m.t === 'pong') this.hear(m);
    else if (m.t === 'late') { this.stats.late++; this.missed = this.now(); this.margin = Math.min(MAX_MARGIN, this.margin + Math.min(4, m.by)); }
    else if (m.t === 'split') this.split();
  }
  /** Take in agreed ticks and notice where a guess was wrong. */
  learn({ at, runs }) {
    if (at !== this.truth.length) { this.error = 'part of the match went missing; join again'; return; }
    for (const [frame, n] of runs) for (let i = 0; i < n; i++) {
      const t = this.truth.push(frame) - 1, guess = this.used.get(t);
      if (guess !== undefined && t < this.redo && guess !== text(frame)) this.redo = t;
      this.used.delete(t); this.mine.delete(t);
    }
    const last = lasting(this.truth.at(-1) || {});
    this.others = {};
    for (let n = 1; n <= MAX_PLAYERS; n++) if (n !== this.you) this.others[n] = partOf(last, n);
    this.tidy();
  }
  /** Forget what no correction can reach any more. */
  tidy() {
    const need = Math.min(this.agreed, this.redo), keep = Math.max(-1, ...[...this.snaps.keys()].filter((k) => k <= need));
    for (const k of this.snaps.keys()) if (k < keep) this.snaps.delete(k);
    for (const k of this.heard.keys()) if (k < this.agreed - HEARD) this.heard.delete(k);
    for (const [k, h] of this.marks) if (k <= need) { this.marks.delete(k); this.send({ t: 'hash', n: k, h }); }
  }
  /** Someone's world differs, which only scripts that hide data from the engine can cause. Rebuild ours from the inputs. */
  split() {
    if (++this.splits > 2) { this.error = 'the players’ games came apart; runback check finds which script keeps data outside self.state and w.vars'; return; }
    this.reset();
  }

  /** The time of the room, estimated from the quickest recent answer. */
  hear({ sent, clock }) {
    const now = this.now(), rtt = Math.max(0, now - sent);
    this.pings = [...this.pings, { rtt, at: now, clock: clock + rtt / 2000 * this.fps }].slice(-PINGS);
    this.base = this.pings.reduce((a, b) => (b.rtt <= a.rtt ? b : a));
    if (now - this.missed > CALM) this.margin = Math.max(MARGIN, this.margin - 0.2);
  }
  /** The tick to be at, so that inputs reach the room just before they are needed. */
  target() { const { at, clock, rtt } = this.base; return clock + ((this.now() - at) + rtt / 2) / 1000 * this.fps + this.margin; }

  /** Let time pass. input() is asked for this player's frame once for each new tick. */
  update(seconds, input) {
    if (!this.sim || this.error) return;
    const now = this.now(), began = now;
    if (now - this.pinged > PING_MS) { this.pinged = now; this.send({ t: 'ping', at: now }); }
    this.correct(seconds);
    const goal = this.target(), step = seconds * this.fps, off = goal - this.at - step;
    this.at = Math.abs(off) > FAR ? Math.max(this.at, goal) : this.at + Math.max(0, step + Math.max(-DAWDLE * step, Math.min(HURRY * step, off)));
    const from = this.tick, to = Math.floor(this.at);
    while (this.tick <= to) {
      const t = this.tick;
      if (t >= this.agreed + MAX_GUESS) { this.at = t; break; } // the connection has gone quiet: wait
      if (t < this.agreed) this.step(this.truth[t], t === to); else this.step(this.guess(t, input), t === to);
      if (this.tick - from > 2 && this.now() - began > this.budget) break;
    }
    this.busy = to - this.tick > FAR; // still catching up with a match in progress
    this.waiting = this.tick >= this.agreed + MAX_GUESS;
  }
  /** Let go of everything, for when nobody is looking at the game. */
  rest() { if (this.sim) this.send({ t: 'in', n: this.tick + 1, f: {} }); }
  /** Our own input for a new tick, and what the others probably do. */
  guess(t, input) {
    if (input && !this.mine.has(t)) {
      const f = cleanPart(input(), this.config);
      this.mine.set(t, f); this.send({ t: 'in', n: t, f });
    }
    const frame = combine({ ...this.others, [this.you]: this.mine.get(t) || {} }), last = Math.max(-1, ...this.snaps.keys());
    this.used.set(t, text(frame));
    if (last < 0 || t - last >= SNAP_EVERY) this.snaps.set(t, this.sim.snapshot());
    return frame;
  }
  step(frame, show) {
    const { sim } = this, t = sim.tick, w = sim.world;
    if (t % CHECK_EVERY === 0) this.marks.set(t, w.hash());
    if (show) this.prev = poses(w);
    sim.step(frame);
    const known = this.heard.get(t) || new Set();
    for (const l of w.log) if (l.type === 'sound') {
      const key = `${l.sound}|${l.entity || ''}`;
      if (!known.has(key) && t >= this.at - HEARD) this.onSound(l);
      known.add(key);
    }
    this.heard.set(t, known);
  }
  /** Go back to the first wrong guess and play on with the truth. */
  correct(seconds) {
    for (const [id, d] of this.shift) { const k = Math.exp(-12 * seconds), n = d.map((x) => x * k); if (Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) < 0.004) this.shift.delete(id); else this.shift.set(id, n); }
    if (this.redo >= this.tick) { this.redo = Infinity; return; }
    const { sim } = this, end = this.tick, base = Math.max(...[...this.snaps.keys()].filter((k) => k <= this.redo)), before = poses(sim.world);
    sim.restore(this.snaps.get(base));
    for (const k of this.snaps.keys()) if (k > base) this.snaps.delete(k);
    this.redo = Infinity;
    while (sim.tick < end) { const t = sim.tick; this.step(t < this.agreed ? this.truth[t] : this.guess(t), t === end - 1); }
    this.stats.corrections++; this.stats.redone += end - base; this.stats.worst = Math.max(this.stats.worst, end - base);
    for (const e of sim.world.list) this.soften(e, before.get(e.id));
    this.tidy();
  }
  /** A corrected thing glides to its true place instead of jumping. */
  soften(e, was) {
    if (!was || e.up) return;
    const old = this.shift.get(e.id) || [0, 0, 0], d = was.p.map((x, i) => x - e.pos[i] + old[i]), far = Math.hypot(...d);
    if (far > 0.004 && far < 4) this.shift.set(e.id, d); else this.shift.delete(e.id);
  }
}
const text = (frame) => JSON.stringify(frame);
const poses = (w) => new Map(w.list.map((e) => [e.id, { p: [...e.pos], q: [...e.q] }]));
