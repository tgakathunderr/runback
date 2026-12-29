import { cleanPart, mergeRuns, MAX_TICKS } from '../core/input.js';
import { combine, everyone, lasting, playersOf } from '../core/players.js';
import { CHECK_EVERY } from './online.js';

/** How long a tick may be agreed on before its time when everybody's inputs are in, and how far ahead inputs are accepted, in ticks. */
const EARLY = 30, AHEAD = 180;
/** So many presses of the interface can wait for their turn. */
const WAITING = 16;
/** Matches longer than this can't be joined any more, because a newcomer would have to play all of it to catch up. In seconds. */
export const JOINABLE = 15 * 60;
/** So much of a match is remembered, in characters. Then it can't be joined any more, and only its beginning can be replayed. */
export const MEMORY = 8 * 1024 * 1024;
/** Fingerprints are compared for ticks this recent, and time never jumps further than this many seconds at once, for example after the computer slept. */
const RECENT = 10 * CHECK_EVERY, JUMP = 5;

/**
 * Puts everybody's inputs into one agreed order. That order is the whole match:
 * each player's own machine works out the rest. The room never runs the game,
 * so it costs next to nothing, and it goes by the clock, so nobody has to wait
 * for a slow connection. What arrives too late counts for the next tick.
 */
export class Room {
  constructor(config, { seed = 1, scene } = {}) {
    Object.assign(this, { config, seed, scene, fps: config.fps || 60, size: playersOf(config), time: 0, next: 0, people: new Map(), arrived: [], gone: [], runs: [], news: [], marks: new Map(), chars: 0, full: false });
  }
  get clock() { return this.time * this.fps; }
  get empty() { return !this.people.size; }
  /** Why nobody can join right now, or ''. */
  closed() {
    if (this.people.size >= this.size) return `this room is full (${this.size} players)`;
    return this.full || this.next > JOINABLE * this.fps ? 'this match has been going on for too long to join; start a new room' : '';
  }
  /** Take the first free place. Returns its number. */
  join() {
    const n = everyone(this.config).find((p) => !this.people.has(p));
    this.people.set(n, { last: {}, got: new Map(), owed: {}, presses: [], late: 0 });
    this.arrived.push(n);
    return n;
  }
  leave(n) {
    if (!this.people.delete(n)) return;
    if (this.arrived.includes(n)) this.arrived = this.arrived.filter((p) => p !== n); else this.gone.push(n);
  }
  /** What player n does at a tick. */
  input(n, tick, frame) {
    const p = this.people.get(n), f = cleanPart(frame, this.config);
    if (!p || !Number.isInteger(tick) || tick > this.next + AHEAD) return;
    if (tick >= this.next) { p.got.set(tick, f); return; }
    p.late = Math.max(p.late, this.next - tick);
    for (const k of Object.keys(f)) if (f[k] === true && !p.last[k]) p.owed[k] = f[k]; // a press must not get lost
    line(p.presses, f.ui);
    p.last = lasting(f);
  }
  /** Let time pass and agree on every tick whose time has come. */
  update(seconds) {
    if (this.empty) return;
    this.time += Math.min(JUMP, seconds);
    const ready = () => [...this.people.values()].every((p) => p.got.has(this.next));
    while (this.next < this.clock || (this.next < this.clock + EARLY && ready())) this.agree();
  }
  agree() {
    const parts = {}, absent = this.next === 0 ? everyone(this.config).filter((n) => !this.people.has(n)) : [];
    for (const [n, p] of this.people) {
      const f = p.got.get(this.next);
      if (f) { p.last = lasting(f); p.got.delete(this.next); }
      line(p.presses, f?.ui);
      parts[n] = cleanPart({ ...(f || p.last), ...p.owed, ui: p.presses.shift() }, this.config); p.owed = {};
    }
    // A match starts like a game at home, with everybody there, so it can be replayed as one; whoever isn't leaves at once.
    const frame = combine(parts, { join: this.next === 0 ? [] : this.arrived, leave: [...absent, ...this.gone] });
    this.arrived = []; this.gone = [];
    push(this.news, frame);
    if (!this.full) this.chars += push(this.runs, frame);
    this.full ||= this.next + 1 >= MAX_TICKS || this.chars > MEMORY; // an open room must not grow forever
    this.next++;
  }
  /** What has been agreed since the last call: {at, runs, clock}, or null. */
  flush() {
    if (!this.news.length) return null;
    const runs = this.news, n = runs.reduce((sum, r) => sum + r[1], 0);
    this.news = [];
    return { at: this.next - n, runs, clock: this.clock };
  }
  /** Players whose inputs came too late since the last call, and by how many ticks: [[2, 3]]. */
  tardy() {
    const out = [...this.people].filter(([, p]) => p.late).map(([n, p]) => [n, p.late]);
    for (const p of this.people.values()) p.late = 0;
    return out;
  }
  /** Compare a player's fingerprint of a tick with the others'. Returns the players whose worlds went astray: the minority, or everybody if there is none. */
  mark(n, tick, hash) {
    if (!Number.isInteger(tick) || tick % CHECK_EVERY || tick > this.next || tick < this.next - RECENT || typeof hash !== 'string' || hash.length > 16) return [];
    for (const k of this.marks.keys()) if (k < this.next - RECENT) this.marks.delete(k);
    const votes = this.marks.get(tick) || new Map();
    this.marks.set(tick, votes.set(n, hash));
    const count = new Map();
    for (const h of votes.values()) count.set(h, (count.get(h) || 0) + 1);
    if (count.size < 2) return [];
    const [first, second] = [...count].sort((a, b) => b[1] - a[1]);
    return [...votes].filter(([, h]) => first[1] === second[1] || h !== first[0]).map(([who]) => who);
  }
  /** The match so far as something an agent can load, replay and rewind. */
  match() { return { scene: this.scene, seed: this.seed, runs: mergeRuns(this.runs) }; }
}
/** Puts a press of the interface behind those that wait, as a tick holds only one of them. Of a control that is set several times only the last value counts. */
function line(presses, ui) {
  if (!ui) return;
  const name = ui.split('=')[0], at = ui.includes('=') ? presses.findIndex((x) => x.startsWith(`${name}=`)) : -1;
  if (at >= 0) presses[at] = ui; else if (presses.length < WAITING) presses.push(ui);
}
/** Add a tick to a list of runs. Returns how many characters longer it got. */
function push(list, frame) {
  const last = list.at(-1), text = JSON.stringify(frame);
  if (last && lasting(frame) === frame && JSON.stringify(last[0]) === text) { last[1]++; return 0; }
  list.push([frame, 1]);
  return text.length + 6;
}
