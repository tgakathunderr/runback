import { v, quat, nextRandom } from './math.js';
import { everyone, partOf } from './players.js';
import { COMPONENTS, COMPONENT_NAMES, ENTITY_KEYS, makeComponent, bareComponent, checkComponent, checkEntity, asTags } from './components.js';
import { hint } from './schema.js';
import { ENTITY, save, saveFields, load, loadFields, forget, hash } from './state.js';

/** An error whose message is written for the agent that caused it. */
export class RunbackError extends Error {
  constructor(message, details = []) { super(message); this.name = 'RunbackError'; this.details = details; }
}
export const formatErrors = (errs) => errs.map((e) => `${e.path}: ${e.msg}`).join('\n');

const WORLD = Symbol('world'), DEFAULT_GRAVITY = -20;
/** The scene a game opens with: the one runback.json names, or main, or the only one there is. */
export const firstScene = ({ config, scenes }) => config.main || (scenes.main ? 'main' : Object.keys(scenes)[0]);
/** A number means straight down (or up); 2D scenes may leave out z. */
export function toGravity(g) {
  const list = typeof g === 'number' ? [0, g, 0] : Array.isArray(g) ? [g[0], g[1], g[2] || 0] : [];
  if (list.length !== 3 || !list.every(Number.isFinite)) throw new RunbackError('gravity is a number (y) or [x, y, z], such as -20');
  return list;
}

/**
 * A thing in the world. Fields are plain data so the whole world can be copied,
 * compared and rewound. Sealed: writing a misspelt property throws.
 */
export class Entity {
  constructor(world, id, name) {
    Object.defineProperty(this, WORLD, { value: world, enumerable: false });
    // area is the one it belongs to, home the one whose names it uses.
    this.id = id; this.name = name; this.from = ''; this.area = this.home = ''; this.up = 0; this.tags = [];
    this.pos = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.scale = [1, 1, 1];
    this.scripts = []; this.props = {}; this.state = {}; this._ = {}; this.alive = true;
    for (const c of COMPONENT_NAMES) this[c] = undefined;
    Object.seal(this);
  }
  get [ENTITY]() { return true; }
  /** Rotation as Euler degrees [x, y, z]. Assign a number to set only z (2D). Reading returns a copy. */
  get rot() { return quat.toEuler(this.q); }
  set rot(d) { this.q = quat.euler(typeof d === 'number' ? [0, 0, d] : d); }
  get vel() { return (this.character || this.body)?.vel || [0, 0, 0]; }
  set vel(x) {
    const c = this.character || this.body, fixed = !this.character && this.body?.kind === 'static';
    if (!c) throw new RunbackError(`${this.name} has no body or character, so vel does nothing. Add "body": {"kind": "kinematic"}, or change pos yourself`);
    if (fixed) throw new RunbackError(`${this.name} is static, so it never moves. Give its body kind "kinematic" or "dynamic"`);
    c.vel = [x[0], x[1], x[2] || 0];
  }
  get grounded() { return !!this._.ground; }
  /** Whether a character is in water too deep to stand in. */
  get swimming() { return !!this._.swim; }
  /** Unit vector the entity faces (+Z; +X in 2D). */
  get forward() { return quat.rotate(this.q, this[WORLD].flat ? [1, 0, 0] : [0, 0, 1]); }
  /** Where a bone of this entity's skeleton is now, as [x, y, z] in the world. */
  bone(name) {
    const t = this[WORLD].boneXform?.(this[WORLD], this, name);
    if (!t) throw new RunbackError(`${this.name} has no bone called "${name}"`);
    return t.p;
  }
  get worldPos() { return this[WORLD].xform(this).p; }
  get parent() { return this.up ? this[WORLD].byId.get(this.up) || null : null; }
  /** The outermost parent, or the entity itself. */
  get root() { let e = this; while (e?.up) e = this[WORLD].byId.get(e.up); return e || this; }
  get children() { return this[WORLD].childrenOf(this); }
  child(name) { return this[WORLD].get(`${this.name}/${name}`); }
  is(tag) { return this.tags.includes(tag) || this.from === tag || this.name === tag; }
  tag(...t) { this.tags = [...new Set([...this.tags, ...t])]; return this; }
  untag(...t) { this.tags = this.tags.filter((x) => !t.includes(x)); return this; }
  destroy() { this[WORLD].destroy(this); }
  /** Deliver an event to this entity's scripts (on.<name>). */
  send(name, data) { this[WORLD].queue.push({ name, data, to: this.id }); }
  add(name, data = {}) { this[WORLD].addComponent(this, name, data); return this[name]; }
  remove(name) { if (!COMPONENTS[name]) throw new RunbackError(`no component "${name}": ${hint(name, COMPONENT_NAMES)}`); this[name] = undefined; }
  /** Turn to face a point or entity. Cameras aim their -Z, everything else its +Z (+X in 2D). */
  lookAt(target) {
    const d = v.sub(target.worldPos || target, this.worldPos);
    if (this[WORLD].flat && !this.camera) { this.q = quat.fromAxes(v.norm([d[0], d[1], 0]), v.norm([-d[1], d[0], 0]), [0, 0, 1]); return; }
    if (v.len(d) > 1e-9) this.q = quat.look(this.camera ? v.scale(d, -1) : d);
  }
  toJSON() { return `#${this.name}`; }
}
/** Names an agent may try on an entity, for error hints. */
export const ENTITY_FIELDS = ['pos', 'rot', 'scale', 'vel', 'grounded', 'swimming', 'forward', 'worldPos', 'parent', 'root', 'children', 'child', 'tags', 'props', 'state', 'name', 'id',
  'is', 'tag', 'untag', 'destroy', 'send', 'add', 'remove', 'lookAt', 'alive', ...COMPONENT_NAMES];

export class World {
  /** @param {{bundle: object, scene: string, seed?: number, saved?: object}} opts */
  constructor({ bundle, scene, seed = 1, saved = {} }) {
    this.bundle = bundle; this.scene = scene;
    this.tick = 0; this.paused = false; this.held = 0; // so many ticks were spent paused
    this.speed = 1; // how fast a player's clock runs; a tick is the same length for the simulation at any speed
    this.rng = seed >>> 0; this.nextId = 1; this.outcome = null;
    this.vars = {}; this.saved = structuredClone(saved); this.tunes = {}; this.timers = []; this.tweens = []; this.pairs = new Map(); this.areas = {};
    this.input = {}; this.prevInput = {}; this.nextScene = null;
    this.players = everyone(bundle.config); this.met = []; // who is here, and whom the scripts of this scene have been told about
    this.list = []; this.byId = new Map(); this.byName = new Map(); this.kids = new Map();
    this.queue = []; this.log = []; this.doomed = [];
    this.applySettings();
  }
  get dt() { return 1 / (this.bundle.config.fps || 60); }
  /** Ticks that the game itself went on for. Whatever takes its time counts these, so that a pause changes nothing. */
  get clock() { return this.tick - this.held; }
  get time() { return this.clock * this.dt; }
  applySettings() {
    const s = this.bundle.scenes[this.scene]?.settings || {};
    this.flat = s.mode === '2d';
    this.gravity = toGravity(s.gravity ?? DEFAULT_GRAVITY);
    this.settings = s;
  }

  random() { const [s, r] = nextRandom(this.rng); this.rng = s; return r; }

  // --- entities ---------------------------------------------------------
  /** Create the scene's entities, parents before children whatever the file order. skip leaves some out, with everything that hangs on them. */
  populate(skip = () => false) {
    const scene = this.bundle.scenes[this.scene], errors = [];
    let left = Object.entries(scene.entities || {}).map(([n, d]) => [n, checkEntity(d, `scenes/${this.scene}.json entities.${n}`, errors, { assets: this.bundle })]);
    if (errors.length) throw new RunbackError(`scene "${this.scene}" has problems:\n${formatErrors(errors)}`, errors);
    const out = [], omit = (s, name) => skip(s) && !!out.push(name), hangs = (p) => out.some((n) => p === n || p?.startsWith(`${n}/`));
    while (left.length) {
      const next = left.filter(([n, s]) => {
        if (hangs(s.parent)) { out.push(n); return false; }
        if (s.parent && !this.get(s.parent)) return true;
        this.build(s, n, null, omit); return false;
      });
      if (next.length === left.length) throw new RunbackError(`scene "${this.scene}": ${next.map(([n, s]) => `${n} has parent "${s.parent}", which doesn't exist`).join('; ')}`);
      left = next;
    }
  }
  /** Create an entity from a definition. Throws RunbackError listing every problem. */
  spawn(def, name, parent = null, omit) {
    const errors = [], spec = checkEntity(def, name || def.prefab || 'entity', errors, { assets: this.bundle });
    if (errors.length) throw new RunbackError(`can't spawn: ${formatErrors(errors)}`, errors);
    return this.build(spec, name, parent, omit);
  }
  /** omit says of each entity, by its data and name, whether to leave it out. */
  build(spec, name, parent, omit) {
    if (omit?.(spec, parent ? `${parent.name}/${name}` : name)) return null;
    const id = this.nextId++;
    let full = name ? (parent ? `${parent.name}/${name}` : name) : `${spec.from || 'entity'}_${id}`;
    if (this.byName.has(full)) full = `${full}_${id}`;
    const e = new Entity(this, id, full);
    e.from = spec.from; e.tags = [...spec.tags]; e.pos = [...spec.pos]; e.scale = [...spec.scale]; e.q = quat.euler(spec.rot);
    for (const [k, d] of Object.entries(spec.comps)) e[k] = makeComponent(k, d);
    for (const s of spec.scripts) {
      e.scripts.push(s.use);
      e.props = { ...e.props, ...structuredClone(this.scriptDefaults?.(s.use) || {}), ...structuredClone(s.props) };
    }
    const up = parent || (spec.parent ? this.get(spec.parent) : null);
    if (spec.parent && !up) throw new RunbackError(`${full}: parent "${spec.parent}" doesn't exist (define it earlier in the scene)`);
    const kin = up || this.current?.();
    e.up = up ? up.id : 0; e.area = kin?.area || ''; e.home = kin?.home || '';
    this.link(e);
    for (const [n, c] of Object.entries(spec.children)) this.build(c, n, e, omit);
    if (e.tilemap) this.spawnTiles(e, omit);
    return e;
  }
  link(e) {
    this.list.push(e); this.byId.set(e.id, e); this.byName.set(e.name, e);
    if (e.up) { if (!this.kids.has(e.up)) this.kids.set(e.up, []); this.kids.get(e.up).push(e); }
  }
  /** Legend entries with a prefab place one instance per character; the prefab's own pos is an offset from the tile's centre. */
  spawnTiles(e, omit) {
    const { rows, legend } = e.tilemap;
    rows.forEach((row, r) => [...row].forEach((ch, c) => {
      const p = legend[ch]?.prefab;
      if (!p) return;
      const at = v.add(v.add(this.xform(e).p, tileCenter(e.tilemap, c, r)), this.bundle.prefabs[p]?.pos || [0, 0, 0]);
      this.spawn({ prefab: p, pos: at }, `${p}_${c}_${rows.length - 1 - r}`, null, omit);
    }));
  }
  addComponent(e, name, data) {
    if (!COMPONENTS[name]) throw new RunbackError(`no component "${name}": ${hint(name, COMPONENT_NAMES)}`);
    const errors = [], d = checkComponent(name, data, `${e.name}.${name}`, errors, { assets: this.bundle });
    if (errors.length) throw new RunbackError(formatErrors(errors), errors);
    e[name] = makeComponent(name, d);
  }
  destroy(e) {
    if (!e?.alive) return;
    e.alive = false; this.doomed.push(e);
    for (const c of this.childrenOf(e)) this.destroy(c);
  }
  /** End the contacts of entities that are being destroyed. Returns [survivor, gone] for each overlap or touch that ended. */
  part() {
    const ended = [];
    for (const [k, p] of this.pairs) {
      const a = this.byId.get(p.a), b = this.byId.get(p.b);
      if (a?.alive && b?.alive) continue;
      this.pairs.delete(k);
      const left = a?.alive ? a : b?.alive ? b : null;
      if (!left) continue;
      this.rouse(left);
      if (p.trig || p.on) ended.push([left, left === a ? b : a]);
    }
    return ended;
  }
  /** Wake a sleeping body; something it depended on has changed. */
  rouse(e) { if (e.body) { e._.z = false; e._.rest = 0; e._.stay = 0; e._.spot = null; } }
  /** Remove destroyed entities. Runs at the end of a tick so scripts never iterate over holes. */
  sweep() {
    if (!this.doomed.length) return;
    const gone = this.doomed;
    this.doomed = [];
    this.remove(gone);
  }
  /** Take entities out that are no longer alive. */
  remove(gone) {
    const names = new Set(gone.map((e) => e.name));
    for (const e of gone) {
      this.byId.delete(e.id);
      if (this.byName.get(e.name) === e) this.byName.delete(e.name);
      if (e.up) this.kids.set(e.up, (this.kids.get(e.up) || []).filter((k) => k !== e));
      this.kids.delete(e.id);
    }
    this.list = this.list.filter((e) => e.alive);
    for (const e of this.list) if (e.joint?.to && (names.has(e.joint.to) || names.has(`${e.home}/${e.joint.to}`))) this.rouse(e);
    this.forgetGone();
  }
  /** What scripts remember about entities that no longer exist becomes null, exactly as it would after a rewind. */
  forgetGone() {
    const seen = new Set(), isGone = (e) => this.byId.get(e.id) !== e;
    for (const x of [this.vars, this.saved, this.timers, ...this.list.flatMap((e) => [e.state, e.props])]) forget(x, isGone, seen);
  }
  /** An entity by name or id. Something that comes from an area (who) finds its neighbours there by their short names. */
  get(name, who) {
    const e = typeof name === 'number' ? this.byId.get(name) : (who?.home && this.byName.get(`${who.home}/${name}`)) || this.byName.get(name);
    return e?.alive ? e : null;
  }
  childrenOf(e) { return (this.kids.get(e.id) || []).filter((k) => k.alive); }
  /** World-space position, rotation and scale. */
  xform(e) {
    const up = e.up && this.byId.get(e.up);
    if (!up) return { p: e.pos, q: e.q, s: e.scale };
    const t = (e.attach && this.boneXform?.(this, up, e.attach.bone)) || this.xform(up);
    return { p: v.add(t.p, quat.rotate(t.q, v.mul(t.s, e.pos))), q: quat.mul(t.q, e.q), s: v.mul(t.s, e.scale) };
  }
  /** The camera a player sees through: their own, else the one for everybody. */
  camera(player = 1) {
    let best = null;
    for (const e of this.list) {
      if (!e.alive || !e.camera?.active) continue;
      if (e.camera.player === player) return e;
      if (!best || (best.camera.player && !e.camera.player)) best = e;
    }
    return best;
  }
  /** What a player is pressing, this tick or the one before. */
  pressing(player) { return partOf(this.input, player); }
  pressedBefore(player) { return partOf(this.prevInput, player); }

  // --- time travel ------------------------------------------------------
  /** A complete, detached copy of the simulation state. */
  snapshot() {
    try { return this.copy(new Map()); } catch (e) { throw e.state ? new RunbackError(e.message) : e; }
  }
  copy(seen) {
    const entities = this.pack(this.list, seen);
    return {
      scene: this.scene, tick: this.tick, paused: this.paused, held: this.held, speed: this.speed, rng: this.rng, nextId: this.nextId, outcome: this.outcome && { ...this.outcome }, players: [...this.players], met: [...this.met],
      gravity: save(this.gravity, 'w.gravity', seen), vars: save(this.vars, 'w.vars', seen), saved: save(this.saved, 'w.saved', seen), tunes: save(this.tunes, 'tunes', seen), timers: save(this.timers, 'timers', seen), tweens: save(this.tweens, 'tweens', seen),
      input: save(this.input, 'input', seen), prevInput: save(this.prevInput, 'input', seen),
      entities, pairs: [...this.pairs.values()].map((p) => save(p, 'contacts', seen)),
      areas: this.areas, // replaced whenever something in it changes, never changed in place
    };
  }
  /** Detached copies of entities. */
  pack(list, seen) {
    // Components first: they are special objects that scripts may also have stored in their state.
    const parts = list.map((e) => {
      const c = {};
      for (const k of COMPONENT_NAMES) if (e[k]) c[k] = saveFields(e[k], `${e.name}.${k}`, seen);
      return c;
    });
    return list.map((e, i) => {
      const own = (k) => save(e[k], `${e.name}.${k}`, seen);
      return { id: e.id, name: e.name, from: e.from, area: e.area, home: e.home, up: e.up, tags: own('tags'), pos: own('pos'), q: own('q'), scale: own('scale'),
        scripts: [...e.scripts], props: own('props'), state: own('state'), _: own('_'), c: parts[i] };
    });
  }
  /** Bring entities back from their copies. Returns them. */
  unpack(entries, seen) {
    const made = entries.map((d) => {
      const e = new Entity(this, d.id, d.name);
      e.from = d.from; e.area = d.area; e.home = d.home; e.up = d.up; e.scripts = [...d.scripts];
      this.link(e);
      return e;
    });
    entries.forEach((d, i) => { for (const k in d.c) seen.set(d.c[k], made[i][k] = bareComponent(k)); });
    entries.forEach((d, i) => {
      const e = made[i];
      for (const k of ['tags', 'pos', 'q', 'scale', 'props', 'state', '_']) e[k] = load(d[k], this, seen);
      for (const k in d.c) loadFields(d.c[k], e[k], this, seen);
    });
    return made;
  }
  /** Put the world back exactly as it was when the snapshot was taken. */
  restore(s) {
    const seen = new Map(), back = (x) => load(x, this, seen);
    if (s.scene !== this.scene) { this.scene = s.scene; this.applySettings(); }
    Object.assign(this, { tick: s.tick, paused: s.paused, held: s.held, speed: s.speed ?? 1, rng: s.rng, nextId: s.nextId, outcome: s.outcome && { ...s.outcome }, players: [...s.players], met: [...s.met], nextScene: null, queue: [], log: [], doomed: [] });
    this.list = []; this.byId = new Map(); this.byName = new Map(); this.kids = new Map();
    this.unpack(s.entities, seen);
    this.areas = s.areas;
    for (const k of ['gravity', 'vars', 'saved', 'tunes', 'timers', 'tweens', 'input', 'prevInput']) this[k] = back(s[k]);
    this.pairs = new Map(s.pairs.map((p) => [p.key, back(p)]));
  }
  /** Fingerprint of the state. Equal histories give equal hashes on every machine. */
  hash() {
    let h = 0x811c9dc5;
    for (const x of [this.tick, this.rng, this.gravity, this.vars, this.saved, this.tunes, this.timers, this.tweens, this.outcome, this.players, this.met]) h = hash(h, x);
    if (this.held || this.paused) h = hash(h, [this.held, this.paused]);
    if (this.speed !== 1) h = hash(h, this.speed);
    for (const [name, a] of Object.entries(this.areas)) h = hash(hash(h, name), a.here ? a.first : a.mark);
    for (const e of this.list) {
      for (const x of [e.id, e.name, e.up, e.tags, e.pos, e.q, e.scale, e.props, e.state]) h = hash(h, x);
      if (e.area) h = hash(h, e.area);
      if (e.home !== e.area) h = hash(h, [e.home]);
      for (const k of COMPONENT_NAMES) if (e[k]) h = hash(hash(h, k), e[k]);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  /** Fields scripts invented on components: always a mistake, usually a name from another engine. */
  strayFields() {
    const out = [];
    for (const e of this.list) for (const k of COMPONENT_NAMES) if (e[k]) for (const key of Object.keys(e[k])) {
      const fields = COMPONENTS[k].fields;
      if (!fields[key]) out.push({ path: `${e.name}.${k}.${key}`, msg: `${k} has no field "${key}": ${hint(key, Object.keys(fields))}` });
    }
    return out;
  }
}

/** Centre of tile (column, row) relative to the tilemap's pos. */
export function tileCenter(t, col, row) {
  const s = t.tile;
  return t.plane === 'xy' ? [(col + 0.5) * s, (t.rows.length - row - 0.5) * s, 0] : [(col + 0.5) * s, 0, (row + 0.5) * s];
}
export { asTags, ENTITY_KEYS };
