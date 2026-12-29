import { v } from './math.js';
import { steered } from './components.js';
import { World } from './world.js';
import { areasOf, vec3 } from './areas.js';
import { differ, hash, load, save } from './state.js';
import { Near } from '../physics/near.js';
import { Physics, kindOf } from '../physics/physics.js';

/** Areas arrive at once when a player is this close, otherwise one per tick. They leave a bit later than they came, one every so many ticks. */
const CLOSE = 12, SLACK = 1.25, LEAVE_EVERY = 10;
/** Things with any of these change by themselves, so they are always remembered. */
const LIVELY = ['character', 'car', 'mover', 'animator', 'nav', 'life', 'sound', 'joint', 'particles', 'trail'];

/** What only makes sense when the scene is played by itself. */
function alone({ comps: c }) {
  return !!(c.camera || (c.light && (c.light.kind ?? 'sun') === 'sun') || (c.ui && !c.ui.follow) || steered(c));
}
/** An entity's data as it is in the big world: its own ids, name and place. */
function settle(d, { name, at }, first) {
  const c = { ...d.c }, move = (x) => (Array.isArray(x) && x.length > 1 ? v.add(vec3(x), at) : x), each = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, move(x)]));
  if (c.joint && !c.joint.to && c.joint.toAnchor) c.joint = { ...c.joint, toAnchor: move(c.joint.toAnchor) };
  if (c.nav) c.nav = { ...c.nav, target: move(c.nav.target) };
  if (c.rig) c.rig = { ...c.rig, ...(c.rig.look && { look: each(c.rig.look) }), ...(c.rig.reach && { reach: each(c.rig.reach) }) };
  return { ...d, id: d.id + first - 1, up: d.up && d.up + first - 1, name: `${name}/${d.name}`, area: name, home: name, pos: d.up ? d.pos : v.add(d.pos, at), c };
}

/**
 * The parts of a world too big to be there all at once. An area comes when a
 * player gets near and goes when everybody is far away. world.areas remembers
 * each one that was ever there: {here, first} with its lowest id and, while it is
 * away, what is different from its scene: things that changed and things that are gone.
 */
export class Areas {
  constructor(sim) {
    this.sim = sim; this.contents = new Map(); this.scene = null; this.grounds = new WeakMap();
    sim.phys.waits = (e, p) => this.away(e, p);
  }
  get world() { return this.sim.world; }

  /** The areas of the scene being played, each with the box it fills. */
  get plan() {
    const w = this.world;
    if (this.scene === w.scene) return this.all;
    const all = areasOf(w.bundle.scenes[w.scene], w.flat);
    this.scene = w.scene; this.byName = new Map(); this.near = new Near(); this.far = 0; this.all = all; this.ends = [Infinity, -Infinity];
    all.forEach((a, i) => {
      const { box } = this.content(a.scene), k = w.flat ? 2 : 1;
      Object.assign(a, { i, slot: -1, grow: 0, lo: v.add(box.lo, a.at), hi: v.add(box.hi, a.at) });
      a.bottom = a.lo[1]; this.ends = [Math.min(this.ends[0], a.lo[1]), Math.max(this.ends[1], a.hi[1])];
      a.lo[k] = a.hi[k] = 0; // distance is measured on the ground
      this.near.put(a); this.byName.set(a.name, a); this.far = Math.max(this.far, a.reach);
    });
    return all;
  }
  /** What a scene brings along, worked out once in a world of its own: {entries, box, count}. */
  content(scene) {
    const known = this.contents.get(scene);
    if (known) return known;
    const { bundle, flat, scriptDefaults, boneXform } = this.world, w = Object.assign(new World({ bundle, scene }), { flat, scriptDefaults, boneXform });
    w.populate(alone);
    const phys = new Physics(w), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    phys.refresh();
    for (const [a, b] of [...phys.recs.map((r) => [r.lo, r.hi]), ...w.list.map((e) => [e.worldPos, e.worldPos])]) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], a[k]); hi[k] = Math.max(hi[k], b[k]); }
    const out = { entries: w.pack(w.list, new Map()), count: w.nextId - 1, box: w.list.length ? { lo, hi } : { lo: [0, 0, 0], hi: [0, 0, 0] } };
    this.contents.set(scene, out);
    return out;
  }

  /** Where players are and look: characters steered by input, whatever is called or tagged player or hero (statues in areas don't count), and what the active cameras follow. */
  eyes() {
    const w = this.world, k = w.flat ? 2 : 1, out = [];
    for (const e of w.list) {
      if (!e.alive || !(steered(e) || e.camera?.active || (!e.area && (e.is('player') || e.is('hero'))))) continue;
      const p = [...((e.camera && w.get(e.camera.follow, e)) || e).worldPos];
      p[k] = 0; out.push(p);
    }
    return out;
  }
  /** Whether something stands over an area that isn't here. It has to wait then, or it would fall out of the world. */
  away(e, [x, y, z]) {
    const w = this.world;
    if (!this.plan.length) return false;
    let g = this.grounds.get(e);
    // The lowest point of the missing areas at this place: it depends on nothing but the place and which areas are here.
    if (!g || g.areas !== w.areas || g.x !== x || g.z !== z) {
      const [lo, hi] = w.flat ? this.ends.map((end) => [x, end, 0]) : [[x, 0, z], [x, 0, z]], missing = this.near.within(lo, hi, 0).filter((a) => !w.areas[a.name]?.here);
      this.grounds.set(e, g = { areas: w.areas, x, z, low: Math.min(...missing.map((a) => a.bottom)) });
    }
    return y >= g.low;
  }
  distance({ lo, hi }, eyes) {
    let best = Infinity;
    for (const p of eyes) {
      const [x, y, z] = [0, 1, 2].map((k) => Math.max(lo[k] - p[k], 0, p[k] - hi[k]));
      best = Math.min(best, Math.sqrt(x * x + y * y + z * z));
    }
    return best;
  }
  /** Bring and take away areas. At the start of a scene, everything in reach comes at once. */
  run(opening = false) {
    const w = this.world;
    if (!this.plan.length) return;
    const eyes = this.eyes(), wanted = new Map();
    for (const p of eyes) for (const a of this.near.within(p, p, this.far)) if (!w.areas[a.name]?.here && !wanted.has(a)) wanted.set(a, this.distance(a, eyes));
    const next = [...wanted].filter(([a, d]) => d <= a.reach).sort((x, y) => x[1] - y[1] || x[0].i - y[0].i);
    this.arrive(next.filter(([, d], i) => opening || d <= CLOSE || i === 0).map(([a]) => a));
    if (opening || !eyes.length || w.tick % LEAVE_EVERY) return;
    const past = this.here.map((name) => this.byName.get(name)).map((a) => [a, this.distance(a, eyes) - a.reach * SLACK]).filter(([, d]) => d > 0);
    if (past.length) this.leave(past.reduce((x, y) => (y[1] > x[1] ? y : x))[0], eyes);
  }
  /** The entities of an area as its scene describes them. */
  original(a, first) { return this.content(a.scene).entries.map((d) => settle(d, a, first)); }

  arrive(coming) {
    const w = this.world, areas = { ...w.areas };
    if (!coming.length) return;
    for (const a of coming) areas[a.name] = this.bring(a, areas[a.name]);
    w.list.sort((x, y) => x.id - y.id);
    w.areas = areas;
  }
  bring(a, was) {
    const w = this.world, first = was?.first ?? w.nextId, seen = new Map();
    if (!was) w.nextId += this.content(a.scene).count;
    const changed = new Map((was?.kept || []).map((d) => [d.id, d])), gone = new Set(was?.gone), start = this.original(a, first);
    const known = new Set(start.map((d) => d.id)), entries = [...start.filter((d) => !gone.has(d.id)).map((d) => changed.get(d.id) || d), ...(was?.kept || []).filter((d) => !known.has(d.id))];
    for (const e of w.unpack(entries, seen)) w.rouse(e);
    if (was) {
      w.timers = [...w.timers, ...load(was.timers, w, seen).map((t) => ({ ...t, at: t.at + w.clock }))];
      w.tweens = [...w.tweens, ...load(was.tweens, w, seen).map((t) => ({ ...t, t0: t.t0 + w.clock }))];
    }
    w.log.push({ type: 'area', text: `${a.name} is here` });
    return { here: true, first };
  }
  /** The things of an area that have come along to where the players are, with everything that is jointed to them or to something moving that belongs elsewhere. */
  along(a, mine, eyes) {
    const w = this.world, k = w.flat ? 2 : 1, tied = new Map();
    const tie = (x, y) => tied.set(x, [...(tied.get(x) || []), y]), near = (e) => { const p = [...e.pos]; p[k] = 0; return this.distance({ lo: p, hi: p }, eyes) <= a.reach; };
    for (const e of w.list) {
      const o = e.alive && e.joint?.to && w.get(e.joint.to, e);
      if (o) { tie(e.root, o.root); tie(o.root, e.root); }
    }
    const out = new Set(mine.filter((e) => !e.up && (near(e) || tied.get(e)?.some((o) => o.area !== a.name && o.body && kindOf(o) !== 'static'))));
    for (const e of out) for (const o of tied.get(e) || []) if (o.area === a.name) out.add(o); // a set goes on through what is added on the way
    return out;
  }
  /** Pack an area up. Whatever has come along stays with the players, and belongs to the whole world from now on. */
  leave(a, eyes) {
    const w = this.world, { first } = w.areas[a.name], mine = w.list.filter((e) => e.alive && e.area === a.name), along = this.along(a, mine, eyes);
    const rest = mine.filter((e) => !along.has(e.root)), ids = new Set(rest.map((e) => e.id)), seen = new Map(), original = new Map(this.original(a, first).map((d) => [d.id, d]));
    for (const e of mine) if (!ids.has(e.id)) e.area = '';
    const away = {
      kept: w.pack(rest, seen).filter((d) => !same(d, original.get(d.id))), gone: [...original.keys()].filter((id) => !ids.has(id)),
      timers: w.timers.filter((t) => ids.has(t.to)).map((t) => ({ ...save(t, 'timers', seen), at: t.at - w.clock })), tweens: w.tweens.filter((t) => ids.has(t.id)).map((t) => ({ ...save(t, 'tweens', seen), t0: t.t0 - w.clock })),
    };
    w.timers = w.timers.filter((t) => !ids.has(t.to)); w.tweens = w.tweens.filter((t) => !ids.has(t.id));
    for (const e of rest) e.alive = false;
    for (const [left, gone] of w.part()) this.sim.parted(left, gone);
    w.remove(rest);
    this.sim.drain();
    if (w.doomed.length) this.sim.sweep();
    w.areas = { ...w.areas, [a.name]: { here: false, first, ...away, mark: hash(0, away) } };
    w.log.push({ type: 'area', text: `${a.name} is far away now` });
  }

  /** Names of things that are gone for good from the areas that were ever there. pick chooses which count, by their data. */
  missing(pick) {
    const w = this.world, out = [];
    if (!this.plan.length) return out;
    for (const [name, { here, first, gone }] of Object.entries(w.areas)) {
      for (const d of this.content(this.byName.get(name).scene).entries) {
        const id = d.id + first - 1;
        if (pick(d) && !w.byId.get(id)?.alive && (here || gone.includes(id))) out.push(`${name}/${d.name}`);
      }
    }
    return out;
  }
  /** Names of the areas that are here now. */
  get here() { return Object.entries(this.world.areas).filter(([, a]) => a.here).map(([name]) => name); }
  /** Which kinds of area were ever here. */
  get kinds() { return this.plan.length ? [...new Set(Object.keys(this.world.areas).map((name) => this.byName.get(name).scene))].sort() : []; }
  /** The lowest point of any area. */
  get bottom() { return this.plan.length ? this.ends[0] : Infinity; }
}
/** Whether a thing can be forgotten, because its scene would bring it back just like this. */
function same(d, original) {
  if (!original || d.scripts.length || LIVELY.some((c) => d.c[c]) || (d.c.body && (d.c.body.kind ?? 'dynamic') !== 'static')) return false;
  return !differ({ ...d, _: null }, { ...original, _: null });
}
