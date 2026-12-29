import { v, quat, tan, DEG } from './math.js';
import { Entity, RunbackError, toGravity } from './world.js';
import { hint } from './schema.js';
import { inputsOf, isAxis } from './input.js';
import { playersOf } from './players.js';
import { startTween } from '../systems/systems.js';
import { LOWEST, HIGHEST } from '../render/ears.js';

/** How far away a sound with a place can be heard, unless the script says. */
const EARSHOT = 30;

/** What one player is doing. */
class Hands {
  #w; #n;
  constructor(world, n) { this.#w = world; this.#n = n; }
  /** A copy: the original is the recording of this run. */
  get input() { return Object.fromEntries(Object.entries(this.#w.pressing(this.#n)).map(([k, x]) => [k, Array.isArray(x) ? [...x] : x])); }
  #now(name, axis) {
    const defs = inputsOf(this.#w.bundle.config);
    if (!defs[name]) throw new RunbackError(`no input called "${name}": ${hint(name, Object.keys(defs))}`);
    if (isAxis(defs[name]) !== axis) throw new RunbackError(axis ? `"${name}" is a button; use w.held("${name}")` : `"${name}" is directional; use w.axis("${name}")`);
    return this.#w.pressing(this.#n)[name];
  }
  held(name) { return !!this.#now(name, false); }
  pressed(name) { return !!this.#now(name, false) && !this.#w.pressedBefore(this.#n)[name]; }
  released(name) { return !this.#now(name, false) && !!this.#w.pressedBefore(this.#n)[name]; }
  axis(name) { return [...(this.#now(name, true) || [0, 0])]; }
  aim(height = 0) {
    const w = this.#w, cam = w.camera(this.#n), p = w.pressing(this.#n).pointer;
    if (!cam || !p) return null;
    const t = w.xform(cam), c = cam.camera, [sw, sh] = w.bundle.config.size || [960, 540], half = c.ortho > 0 ? c.ortho : tan(c.fov * DEG / 2), x = p[0] * half * sw / sh, y = p[1] * half;
    const from = c.ortho > 0 ? v.add(t.p, quat.rotate(t.q, [x, y, 0])) : t.p, dir = quat.rotate(t.q, c.ortho > 0 ? [0, 0, -1] : [x, y, -1]);
    const k = w.flat ? 2 : 1, goal = w.flat ? 0 : height;
    if (Math.abs(dir[k]) < 1e-9) return null;
    const d = (goal - from[k]) / dir[k];
    return d < 0 ? null : v.add(from, v.scale(dir, d));
  }
}

/** How much slower and faster than life a game can run. */
const SLOWEST = 0.05, FASTEST = 4;
/** What scripts receive as `w`. */
export class Api {
  #w; #sim;
  constructor(world, sim) { this.#w = world; this.#sim = sim; }
  get vars() { return this.#w.vars; }
  set vars(x) { this.#w.vars = x; }
  get saved() { return this.#w.saved; }
  set saved(x) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw new RunbackError('w.saved is an object: w.saved = {} forgets everything, w.saved.best = 3 keeps a number');
    this.#w.saved = x;
  }
  get tick() { return this.#w.tick; }
  get time() { return this.#w.time; }
  get dt() { return this.#w.dt; }
  get scene() { return this.#w.scene; }
  get outcome() { return this.#w.outcome?.result || null; }
  get message() { return this.#w.outcome?.message || ''; }
  get gravity() { return this.#w.gravity; }
  set gravity(g) { this.#w.gravity = toGravity(g); }
  get camera() { return this.#w.camera(); }
  get paused() { return this.#w.paused; }
  set paused(x) { this.#w.paused = !!x; }
  get speed() { return this.#w.speed; }
  set speed(x) {
    if (typeof x !== 'number' || !(x >= SLOWEST && x <= FASTEST)) throw new RunbackError(`w.speed goes from ${SLOWEST} to ${FASTEST}, and 1 is normal; it can't be ${JSON.stringify(x)}. To stop everything, use w.paused = true`);
    this.#w.speed = x;
  }
  get players() { return [...this.#w.players]; }
  player(n) {
    const most = playersOf(this.#w.bundle.config);
    if (!Number.isInteger(n) || n < 1 || n > most) throw new RunbackError(`w.player(${n}): players are numbered 1 to ${most}; "players" in runback.json sets how many`);
    return new Hands(this.#w, n);
  }
  get input() { return this.player(1).input; }

  get(name) { return this.#w.get(name, this.#sim.current); }
  all(tag) {
    return this.#w.list.filter((e) => e.alive && (!tag || e.is(tag) || (typeof tag === 'string' && tag in e && e[tag] && typeof e[tag] === 'object' && !Array.isArray(e[tag]))));
  }
  near(pos, radius, tag) {
    const at = pos.worldPos || pos;
    return this.all(tag).map((e) => [v.dist(e.worldPos, at), e]).filter(([d, e]) => d <= radius && e !== pos).sort((a, b) => a[0] - b[0] || a[1].id - b[1].id).map((x) => x[1]);
  }
  raycast(from, dir, max, opts) { return this.#sim.phys.raycast(from.worldPos || from, dir, max, opts); }
  overlap(pos, radius, tag) { return this.#sim.phys.overlap(pos.worldPos || pos, radius, { tag }); }
  path(from, to, radius) { return this.#sim.nav.path(from.worldPos || from, to.worldPos || to, radius); }

  spawn(what, over = {}, name) {
    if (over instanceof Entity || Array.isArray(over)) throw new RunbackError('spawn(prefab, overrides): overrides is an object, e.g. {pos: [0, 1, 0]}');
    const def = typeof what === 'string' ? { ...over, prefab: what } : { ...what, ...over };
    const { parent, ...rest } = def, up = parent ? (parent instanceof Entity ? parent : this.get(parent)) : null;
    if (parent && !up) throw new RunbackError(`spawn: parent "${parent}" doesn't exist`);
    const e = this.#w.spawn(rest, name, up);
    this.#w.log.push({ type: 'spawn', text: e.name, entity: e.name });
    return e;
  }
  destroy(e) { this.#w.destroy(typeof e === 'string' ? this.get(e) : e); }
  tween(e, path, to, seconds, ease, then) { startTween(this.#w, typeof e === 'string' ? this.get(e) : e, path, to, seconds, ease, then); }
  load(scene) {
    const all = this.#w.bundle.scenes;
    if (!all[scene]) throw new RunbackError(`no scene called "${scene}": ${hint(scene, Object.keys(all))}`);
    this.#w.nextScene = scene;
  }
  win(message = '') { this.#end('win', message); }
  lose(message = '') { this.#end('lose', message); }
  #end(result, message) {
    if (this.#w.outcome) return;
    this.#w.outcome = { result, message, tick: this.#w.tick };
    this.#w.log.push({ type: 'outcome', text: message ? `${result}: ${message}` : result });
  }

  emit(name, data = null) { this.#w.queue.push({ name, data, to: 0 }); }
  after(seconds, name, data = null) {
    if (typeof name === 'function') throw new RunbackError("w.after takes an event name, not a function (functions can't be rewound). Write w.after(1, 'boom') and export const on = { boom(self, w) {} }");
    this.#w.timers.push({ at: this.#w.clock + Math.max(1, Math.round(seconds / this.dt)), name, data, to: this.#sim.current?.id || 0 });
  }
  sound(name, { volume = 1, pitch = 1, pos = null, range = EARSHOT } = {}) {
    if (!this.#w.bundle.sounds?.[name]) throw new RunbackError(`no sound called "${name}": ${hint(name, Object.keys(this.#w.bundle.sounds || {}))}`);
    if (!(pitch >= LOWEST && pitch <= HIGHEST)) throw new RunbackError(`the pitch of a sound is a number between ${LOWEST} and ${HIGHEST}; 1 is as it was made, not ${pitch}`);
    const w = this.#w, at = pos && [...(pos.worldPos || pos)], tone = pitch === 1 ? {} : { pitch };
    if (w.bundle.sounds[name].loop) {
      const others = Object.fromEntries(Object.entries(w.tunes).filter(([k]) => k !== name));
      w.tunes = volume > 0 ? { ...others, [name]: { sound: name, volume, ...tone, range: at ? range : 0, pos: at } } : others;
      if (volume <= 0) return;
    }
    w.log.push({ type: 'sound', text: name, sound: name, volume, ...tone, ...(at ? { pos: at, range } : {}) });
  }
  log(...a) {
    this.#w.log.push({ type: 'log', text: a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '), entity: this.#sim.current?.name });
  }

  held(name) { return this.player(1).held(name); }
  pressed(name) { return this.player(1).pressed(name); }
  released(name) { return this.player(1).released(name); }
  axis(name) { return this.player(1).axis(name); }
  aim(height) { return this.player(1).aim(height); }

  random() { return this.#w.random(); }
  range(a, b) { return a + (b - a) * this.#w.random(); }
  int(a, b) { return a + Math.floor(this.#w.random() * (b - a + 1)); }
  pick(list) { return list[Math.floor(this.#w.random() * list.length)]; }
  chance(p) { return this.#w.random() < p; }
}
