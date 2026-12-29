import { World, Entity, RunbackError, firstScene, formatErrors, ENTITY_FIELDS } from './world.js';
import { strange } from './state.js';
import { COMPONENT_NAMES } from './components.js';
import { compileScripts, compileExpr, where } from './script.js';
import { hint, suggest } from './schema.js';
import { PRESSABLE, change, ownerOf, readPress, shown } from './controls.js';
import { partOf, playersOf } from './players.js';
import { Api } from './api.js';
import { Areas } from './streaming.js';
import { Physics } from '../physics/physics.js';
import { stepCharacters } from '../physics/character.js';
import { NavGrid, runNav } from '../systems/nav.js';
import { boneXform } from '../systems/pose.js';
import { runMovers, runClocks, runAnimators, runCamera } from '../systems/systems.js';
import { runTrails } from '../systems/trails.js';

const MAX_EVENTS = 2000, KEEP_CHECK = 60;

/**
 * One running game: a world plus everything that advances it. Given the same
 * bundle, scene, seed and inputs it always produces the same states.
 */
export class Sim {
  /** @param {{bundle: object, scene?: string, seed?: number, saved?: object, host?: object}} opts */
  constructor({ bundle, scene, seed = 1, saved, host = {} }) {
    const name = scene || firstScene(bundle);
    if (!bundle.scenes[name]) throw new RunbackError(name ? `no scene called "${name}": ${hint(name, Object.keys(bundle.scenes))}` : 'the project has no scenes yet; create scenes/main.json');
    this.bundle = bundle; this.host = host; this.current = null; this.exprs = new Map(); this.probe = null;
    const { mods, errors, scope } = compileScripts(bundle.scripts, () => this.world, host);
    this.mods = mods; this.scope = scope;
    if (errors.length) throw new RunbackError(`scripts don't compile:\n${formatErrors(errors)}`, errors);
    this.world = new World({ bundle, scene: name, seed, saved });
    this.many = playersOf(bundle.config) > 1;
    this.api = this.world.api = new Api(this.world, this);
    this.world.scriptDefaults = (s) => mods[s]?.props;
    this.world.boneXform = boneXform;
    this.phys = new Physics(this.world);
    this.world.ground = this.phys; // for what is only drawn and stands on something
    this.nav = new NavGrid(this.world, this.phys);
    this.areas = new Areas(this);
    this.world.current = () => this.current;
    this.populate();
  }
  get tick() { return this.world.tick; }

  /** Fill the scene: its own entities and the areas that are in reach. */
  populate() {
    const w = this.world, scenes = this.bundle.scenes, bring = (name) => { w.vars = { ...w.vars, ...structuredClone(scenes[name].vars || {}) }; };
    for (const name of new Set(this.areas.plan.map((a) => a.scene))) bring(name);
    bring(w.scene);
    w.populate();
    runCamera(w, 0); // so the very first picture already shows what the camera follows
    this.areas.run(true);
  }

  /** Advance one tick with an input frame such as {move: [1, 0], jump: true}. */
  step(input = {}) {
    const w = this.world, dt = w.dt;
    w.prevInput = w.input; w.input = input; w.log = [];
    if (this.many) this.arrivals(input); else if (input.ui) this.press(input.ui);
    this.phys.stale();
    this.probe?.mark('scripts');
    if (w.paused) { this.rest(dt); return; }
    this.start();
    this.each('update', dt);
    this.drain();
    this.probe?.mark('movers');
    runMovers(w, dt);
    this.phys.stale();
    this.probe?.mark('navigation');
    runNav(w, this.nav, dt);
    this.probe?.mark('characters');
    this.phys.refresh();
    const hits = stepCharacters(w, this.phys, dt);
    this.phys.step(dt, hits);
    this.phys.stale();
    this.probe?.mark('scripts');
    this.collisions();
    this.probe?.mark('animation');
    runClocks(w, dt);
    runAnimators(w, dt);
    this.probe?.mark('scripts');
    this.each('late', dt);
    this.drain();
    this.probe?.mark('cameras and trails');
    runCamera(w, dt);
    runTrails(w);
    this.floor();
    this.sweep();
    this.probe?.mark('areas');
    this.areas.run();
    if (w.nextScene) this.swap();
    if (w.tick % KEEP_CHECK === 0) this.keepable();
    w.tick++;
  }
  /** A tick of a paused game: nothing moves or gets older, but people can press something and scripts can end it. */
  rest(dt) {
    const w = this.world;
    this.start(); this.each('paused', dt); this.drain();
    this.phys.stale();
    this.sweep();
    if (w.nextScene) this.swap();
    if (w.tick % KEEP_CHECK === 0) this.keepable();
    w.held++; w.tick++;
  }
  /** Tell someone what is being worked on from now on: {mark(part), script(name, hook)}, the latter returning what to call when it is done. It can only listen. */
  watch(probe) { this.probe = this.phys.probe = probe; }
  /** What is saved has to make sense in another run, where no entity of this one exists. */
  keepable() {
    const w = this.world, at = strange(w.saved, 'w.saved');
    if (at) w.log.push({ type: 'error', text: `${at} can't be kept until the next time someone plays. Save plain data such as numbers, names and lists of them` });
  }
  /** Tell scripts who came and who left, and pass on what each player clicked. */
  arrivals({ join = [], leave = [], ...input }) {
    const w = this.world;
    for (const n of leave) {
      if (w.met.includes(n)) w.queue.push({ name: 'left', data: n, to: 0 });
      w.players = w.players.filter((p) => p !== n); w.met = w.met.filter((p) => p !== n);
    }
    w.players = [...new Set([...w.players, ...join])].sort((a, b) => a - b);
    for (const n of w.players) if (!w.met.includes(n)) w.queue.push({ name: 'joined', data: n, to: 0 });
    w.met = [...w.players];
    for (const n of w.players) { const { ui } = partOf(input, n); if (ui) this.press(ui, n); }
  }
  /** Somebody pressed a button, or set a control to a value: "start", "volume=0.7". Whoever is told by its short name hears it too: on.start for menu/start. */
  press(text, player = null) {
    const w = this.world, { name, raw } = readPress(text) || { name: text }, e = w.get(name), kind = e?.ui?.kind, fail = (msg) => w.log.push({ type: 'error', text: msg });
    if (!PRESSABLE.includes(kind)) { fail(`press(${name}): ${e ? `that entity is no ui element to press, such as a ${PRESSABLE.join(', ')}` : `no such button: ${hint(name, w.list.filter((x) => PRESSABLE.includes(x.ui?.kind)).map((x) => x.name))}`}`); return; }
    if (!shown(e) || (player && ownerOf(e) && ownerOf(e) !== player)) return;
    const short = name.split('/').at(-1), tell = (data, by) => w.queue.push({ name, short, data, by, to: 0 });
    if (kind === 'button') { w.log.push({ type: 'event', text: `${name} pressed` }); tell(player); return; }
    try { tell(change(w, e, raw, player || 1), player); } catch (err) { if (!(err instanceof RunbackError)) throw err; fail(err.message); }
  }
  /** Run start() for entities that appeared since last tick, including ones spawned by other starts. */
  start() {
    const w = this.world;
    for (let i = 0; i < w.list.length; i++) {
      const e = w.list[i];
      if (e._.on || !e.alive) continue;
      e._.on = 1;
      if (e.sound?.play) w.log.push({ type: 'sound', text: e.sound.play, sound: e.sound.play, volume: e.sound.volume, ...(e.sound.pitch === 1 ? {} : { pitch: e.sound.pitch }), loop: e.sound.loop, ...(e.sound.range ? { range: e.sound.range, pos: [...w.xform(e).p] } : {}), entity: e.name });
      if (e.particles) e._.born = w.clock;
      for (const s of e.scripts) this.call(e, s, 'start');
    }
  }
  each(hook, dt) {
    const list = this.world.list;
    for (let i = 0, n = list.length; i < n; i++) {
      const e = list[i];
      if (e.scripts.length && e.alive && e._.on) for (const s of e.scripts) if (this.mods[s]?.[hook]) this.call(e, s, hook, dt);
    }
  }
  call(e, script, hook, ...args) {
    const fn = this.mods[script]?.[hook];
    if (typeof fn !== 'function') return;
    this.guarded(e, script, hook, fn, args);
  }
  guarded(e, script, hook, fn, args) {
    const before = this.current, done = this.probe?.script(script, hook);
    this.current = e;
    try { fn(e, this.api, ...args); } catch (err) { this.report(err, e, script, hook); }
    this.current = before;
    done?.();
  }
  report(err, e, script, hook) {
    if (err?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw err;
    let text = err?.message || String(err);
    const add = text.match(/Cannot add property (\w+)/), odd = add && suggest(add[1], ENTITY_FIELDS);
    if (add) text = `entities have no "${add[1]}"${odd ? `; did you mean "${odd}"?` : '; keep your own data in self.state'}`;
    else if (/Cannot (read|set) properties of (null|undefined)/.test(text)) {
      const prop = text.match(/'(\w+)'/)?.[1], comp = COMPONENT_NAMES.find((c) => e[c] === undefined && new RegExp(`\\b${c}\\.${prop}\\b`).test(this.bundle.scripts[script]));
      text += comp ? ` (${e.name} has no ${comp} component)` : ' (did w.get() find nothing?)';
    }
    this.world.log.push({ type: 'error', text: `${where(err, script)} ${hook}(${e.name}): ${text}`, entity: e.name, script });
  }
  /** Deliver queued events, including ones raised by handlers. */
  drain() {
    const w = this.world;
    for (let n = 0; w.queue.length; n++) {
      if (n > MAX_EVENTS) {
        w.log.push({ type: 'error', text: `more than ${MAX_EVENTS} events in one tick; is "${w.queue[0].name}" emitting itself?` });
        w.queue = [];
        return;
      }
      const ev = w.queue.shift();
      if (!ev.to) w.log.push({ type: 'event', text: ev.data === null || ev.data === undefined ? ev.name : `${ev.name} ${brief(ev.data)}` });
      const list = ev.to ? [w.byId.get(ev.to)] : w.list;
      for (const e of [...list]) if (e?.alive) for (const s of e.scripts) {
        const on = this.mods[s]?.on, fn = on?.[ev.name] ?? (ev.short && on?.[ev.short]);
        if (typeof fn === 'function') this.guarded(e, s, `on.${ev.name}`, fn, ev.by ? [ev.data, ev.by] : [ev.data]);
      }
    }
  }
  collisions() {
    const w = this.world;
    for (const ev of this.phys.events) {
      const a = w.byId.get(ev.a), b = w.byId.get(ev.b);
      if (!a || !b) continue;
      if (!a.alive || !b.alive) { if (ev.type === 'exit' && a.alive !== b.alive) this.parted(...(a.alive ? [a, b] : [b, a])); continue; }
      const hook = ev.type === 'hit' ? 'onHit' : ev.type === 'enter' ? 'onEnter' : 'onExit', h = ev.hit;
      w.log.push({ type: ev.type, text: `${a.name} ${b.name}`, a: a.name, b: b.name, speed: h?.speed });
      const back = h && { ...h, normal: h.normal.map((x) => -x || 0) };
      for (const s of a.scripts) this.call(a, s, hook, b, back);
      for (const s of b.scripts) this.call(b, s, hook, a, h);
    }
    this.drain();
  }
  /** Nothing falls forever: moving things below killY are removed. */
  floor() {
    const w = this.world, y = w.settings.killY ?? -100;
    for (const e of w.list) if (e.pos[1] < y && !e.up && e.alive && (e.character || e.body?.kind === 'dynamic')) {
      w.log.push({ type: 'event', text: `${e.name} fell out of the world`, entity: e.name });
      w.destroy(e);
    }
  }
  /** Tell one side that the other was destroyed while they touched. */
  parted(left, gone) {
    this.world.log.push({ type: 'exit', text: `${left.name} ${gone.name}`, a: left.name, b: gone.name });
    for (const s of left.scripts) this.call(left, s, 'onExit', gone);
  }
  /** Say goodbye to everything destroyed this tick, including what those goodbyes destroy, then remove it. */
  sweep() {
    const w = this.world;
    for (let i = 0; i < w.doomed.length; i++) {
      if (i > MAX_EVENTS) {
        w.log.push({ type: 'error', text: `more than ${MAX_EVENTS} things destroyed in one tick; onDestroy keeps destroying what it spawns (${w.doomed[i].name})` });
        break;
      }
      const e = w.doomed[i];
      if (!e.up) w.log.push({ type: 'destroy', text: e.name, entity: e.name });
      for (const s of e.scripts) this.call(e, s, 'onDestroy');
      if (i < w.doomed.length - 1) continue;
      for (const [left, gone] of w.part()) this.parted(left, gone);
      this.drain();
    }
    w.sweep();
  }
  /** Replace the scene, keeping vars, the clock and the random sequence. */
  swap() {
    const w = this.world, name = w.nextScene;
    Object.assign(w, { nextScene: null, paused: false, speed: 1, scene: name, list: [], byId: new Map(), byName: new Map(), kids: new Map(), timers: [], tweens: [], tunes: {}, pairs: new Map(), queue: [], doomed: [], outcome: null, met: [], areas: {} });
    w.forgetGone(); w.applySettings(); w.log.push({ type: 'scene', text: name });
    this.populate();
  }

  snapshot() { return this.world.snapshot(); }
  restore(s) { this.world.restore(s); this.phys.stale(); this.current = null; }
  /** Evaluate an expression with w, v and every script global in scope. */
  eval(src) {
    let fn = this.exprs.get(src);
    if (!fn) this.exprs.set(src, fn = compileExpr(src, this.scope, ['w']));
    return fn(this.api);
  }
  /** Mistakes that don't throw: invented component fields, hooks that never fire. */
  strays() { return this.world.strayFields(); }
}
const brief = (d) => {
  if (d instanceof Entity) return d.name;
  try { const s = JSON.stringify(d); return s.length > 80 ? `${s.slice(0, 77)}...` : s; } catch { return '[data]'; }
};
