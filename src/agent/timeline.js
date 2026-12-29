import { Sim } from '../core/sim.js';
import { RunbackError, firstScene } from '../core/world.js';
import { parsePlan, formatPlan, planTicks, MAX_TICKS } from '../core/input.js';

const GUARD_MS = 4000, TICK_MS = 20;
const KEY_EVERY = 30, MAX_KEYS = 240, MAX_LOG = 4000;

/** Where a run begins: its scene, its seed and what was saved by earlier ones. */
export const startOf = ({ scene, seed, saved }) => ({ scene, seed, ...(saved && Object.keys(saved).length ? { saved } : {}) });
/**
 * A run you can move around in. The whole history is just the inputs plus
 * occasional snapshots; any tick can be rebuilt exactly, so rewinding, trying
 * alternatives and re-running after a code change are all the same operation.
 */
export class Timeline {
  constructor(bundle, { scene, seed, saved, host } = {}) {
    this.host = host || {}; this.saved = saved || {}; this.seed = seed ?? bundle.config.seed ?? 1; this.scene = scene || firstScene(bundle);
    this.sim = this.guard(() => this.fresh(bundle));
    this.inputs = []; this.log = []; this.keys = new Map(); this.branches = new Map(); this.runs = 0;
  }
  get tick() { return this.sim.tick; }
  get end() { return this.inputs.length; }
  fresh(bundle = this.sim.bundle) { return new Sim({ bundle, ...startOf(this), host: this.host }); }
  /** Run simulation work; a script that never returns is stopped and named. extra is time for other work, in milliseconds. */
  guard(fn, ticks = 0, extra = 0) {
    if (!this.host.guard) return fn();
    try { return this.host.guard(fn, GUARD_MS + ticks * TICK_MS + extra); } catch (e) {
      if (e?.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw e;
      const s = this.sim, who = s?.current;
      throw Object.assign(new RunbackError(who ? `stopped at tick ${s.tick}: a script on ${who.name} (${who.scripts.join(', ')}) didn't return. Look for a loop that never ends` : `stopped${s ? ` at tick ${s.tick}` : ''}: a script didn't return, or the scene is far too heavy`), { stuck: true });
    }
  }
  /** After a stuck script the world is half-updated; rebuild the last complete tick. */
  recover(tick) {
    this.inputs = this.inputs.slice(0, tick);
    const base = Math.max(-1, ...[...this.keys.keys()].filter((k) => k <= tick));
    if (base < 0) this.sim = this.fresh(); else this.sim.restore(this.keys.get(base));
    this.log = this.log.filter((l) => l.tick < this.tick);
    while (this.tick < tick) this.step(this.inputs[this.tick]);
  }

  /**
   * Play a plan. until is an expression over w that stops it early.
   * Returns {ran, stopped, from} where stopped says why it ended early.
   */
  play(plan, { until, stopOnError = true } = {}) {
    const steps = parsePlan(plan, this.sim.bundle.config), total = planTicks(steps), from = this.tick;
    if (from + total > MAX_TICKS) throw new RunbackError(`that would pass the ${MAX_TICKS}-tick limit; restart the run or play less`);
    if (from < this.end) this.keepFuture();
    let stopped = null;
    if (until !== undefined) this.guard(() => this.sim.eval(until)); // reject a broken expression before running anything
    const run = () => {
      for (const [frame, n] of steps) for (let i = 0; i < n && !stopped; i++) {
        this.advance(frame);
        if (stopOnError && this.sim.world.log.some((l) => l.type === 'error')) stopped = 'error';
        else if (this.ended()) stopped = this.ended();
        else if (until !== undefined && this.sim.eval(until)) stopped = 'until';
      }
    };
    try { this.guard(run, total); } catch (e) { if (e.stuck) this.recover(this.sim.tick); throw e; }
    return { from, ran: this.tick - from, stopped };
  }
  /** "win" or "lose" when the last tick decided the game; playing on afterwards is allowed. */
  ended() { const o = this.sim.world.outcome; return o && o.tick === this.tick - 1 ? o.result : null; }
  advance(frame) {
    if (this.tick % KEY_EVERY === 0) this.key();
    this.inputs.push(frame);
    this.step(frame);
  }
  /** Play one already recorded tick. Returns false at the end of the recording. */
  replay() { if (this.tick >= this.end) return false; if (this.tick % KEY_EVERY === 0) this.key(); this.step(this.inputs[this.tick]); return true; }
  step(frame) {
    const t = this.tick;
    this.sim.step(frame);
    for (const l of this.sim.world.log) this.log.push({ tick: t, ...l });
    if (this.log.length > MAX_LOG * 1.5) this.log = this.log.slice(-MAX_LOG);
  }
  key() {
    if (this.keys.has(this.tick)) return;
    this.keys.set(this.tick, this.sim.snapshot());
    if (this.keys.size > MAX_KEYS) [...this.keys.keys()].forEach((k, i, all) => { if (i % 2 && i < all.length - 20) this.keys.delete(k); });
  }

  /** Go to a tick at or before the end of the recorded run. */
  seek(tick) {
    if (!Number.isInteger(tick) || tick < 0 || tick > this.end) throw new RunbackError(`tick ${tick} isn't in this run; it covers 0 to ${this.end}`);
    if (tick === this.tick) return;
    let base = tick > this.tick ? this.tick : -1;
    if (base < 0 || [...this.keys.keys()].some((k) => k <= tick && k > base)) {
      base = Math.max(-1, ...[...this.keys.keys()].filter((k) => k <= tick));
      if (base < 0) { this.sim = this.fresh(); base = 0; } else this.sim.restore(this.keys.get(base));
      this.log = this.log.filter((l) => l.tick < base);
    }
    this.guard(() => { while (this.tick < tick) this.replay(); }, tick - this.tick);
  }
  /** Playing after a rewind would overwrite what came next, so save it as a branch first. */
  keepFuture() {
    let name;
    do name = `run${++this.runs}`; while (this.branches.has(name));
    this.save(name);
    this.kept = name;
    this.inputs = this.inputs.slice(0, this.tick);
    this.keys = new Map([...this.keys].filter(([k]) => k <= this.tick));
    this.log = this.log.filter((l) => l.tick < this.tick);
  }
  save(name) {
    if (!/^[\w-]{1,40}$/.test(name)) throw new RunbackError('branch names use letters, digits, - and _');
    this.branches.set(name, { inputs: [...this.inputs], keys: new Map(this.keys), ...startOf(this), at: this.tick });
  }
  switchTo(name) {
    const b = this.branches.get(name);
    if (!b) throw new RunbackError(`no branch called "${name}"; there ${this.branches.size ? `are: ${[...this.branches.keys()].join(', ')}` : 'are none yet'}`);
    Object.assign(this, { inputs: [...b.inputs], keys: new Map(b.keys), scene: b.scene, seed: b.seed, saved: b.saved || {}, log: [] });
    this.sim = this.fresh();
    this.seek(b.inputs.length);
  }

  /** Try several plans from here and put everything back. */
  whatif(plans, { until, watch = [], tail = 0, end = () => null } = {}) {
    const home = this.sim.snapshot(), at = this.tick, out = [], look = (w) => { try { return this.sim.eval(w); } catch (e) {
      return `error: ${e.message}`;
    } };
    let budget = MAX_TICKS;
    try {
      for (const plan of plans) {
        const steps = parsePlan(plan, this.sim.bundle.config), events = [], total = planTicks(steps) + tail;
        if ((budget -= total) < 0) throw new RunbackError(`these plans are more than ${MAX_TICKS} ticks together; compare fewer or shorter ones`);
        let stopped = null;
        this.guard(() => {
          if (until !== undefined) this.sim.eval(until);
          for (const [frame, n] of tail ? [...steps, [{}, tail]] : steps) for (let i = 0; i < n && !stopped; i++) {
            this.sim.step(frame);
            for (const l of this.sim.world.log) events.push({ tick: this.tick - 1, ...l });
            if (events.some((l) => l.type === 'error')) stopped = 'error';
            else if (this.ended()) stopped = this.ended();
            else if (until !== undefined && this.sim.eval(until)) stopped = 'until';
          }
        }, total);
        out.push({ end: end(this.sim), plan: typeof plan === 'string' ? plan : formatPlan(plan, this.sim.bundle.config), ticks: this.tick - at, stopped, watch: this.guard(() => watch.map(look)), events });
        this.sim.restore(home);
      }
    } finally { this.sim.restore(home); }
    return out;
  }

  /** Run the same inputs against changed files: see what the edit does at this very moment. */
  rebuild(bundle) {
    const next = new Timeline(bundle, { ...startOf(this), scene: bundle.scenes[this.scene] ? this.scene : undefined, host: this.host }), before = this.sim.world.hash(), at = this.tick;
    next.guard(() => { for (const f of this.inputs.slice(0, at)) next.advance(f); }, at);
    next.inputs = [...this.inputs]; // what was played after this moment is still there to go forward to
    next.branches = new Map([...this.branches].map(([k, b]) => [k, { ...b, keys: new Map() }]));
    next.runs = this.runs;
    return { next, changed: next.sim.world.hash() !== before };
  }
  /** Everything needed to recreate this run elsewhere. */
  export() {
    return { ...startOf(this), tick: this.tick, plan: formatPlan(this.inputs.map((f) => [f, 1]), this.sim.bundle.config) };
  }
}
