import { nextRandom } from '../core/math.js';
import { steered } from '../core/components.js';
import { Sim } from '../core/sim.js';
import { RunbackError } from '../core/world.js';
import { PAUSE, inputsOf, isAxis, usedButtons, asksFor, parsePlan, formatPlan, mergeRuns, hold as held } from '../core/input.js';
import { playersOf, forPlayer, partOf } from '../core/players.js';
import { findHero, brief } from './observe.js';
import { PRESSABLE, optionsOf, reach, readPress, shown, writePress } from '../core/controls.js';

const HOLDS = [4, 8, 14, 24, 40], SHORTEN_MS = 4000, MAX_ITEMS = 8, MARK_EVERY = 150;
/** Something that takes at least this many values while nobody does anything, looked at this often and so many times, is a clock and no achievement. */
const CLOCK_VALUES = 4, LOOK_EVERY = 30, LOOKS = 9;
/** A switch has only a few positions. Something in a script's state with more than this many values is a timer or a place instead. */
const POSITIONS = 4;
/** How many places wide an area is. */
const AREA = 6;
/** How fast a stage's recent yield of new places is forgotten, and how much attention one without any still gets. */
const LEARN = 0.1, WORN = 0.1;

/** Sensible moves to try when the caller doesn't say: every direction, with and without each button. Pausing helps nobody to win, so only those who look for mistakes ask for it. */
export function defaultActions(sim, { pausing = false } = {}) {
  const w = sim.world, defs = inputsOf(sim.bundle.config), hero = findHero(w), axis = Object.keys(defs).find((d) => isAxis(defs[d]));
  const flatWalk = w.flat && w.gravity[1] !== 0, dirs = !axis ? [] : flatWalk ? ['right', 'left'] : ['up', 'down', 'left', 'right', 'up+right', 'up+left', 'down+right', 'down+left'];
  const canJump = hero?.character?.control === 'input' && w.gravity[1] !== 0 && hero.character.jump > 0, buttons = usedButtons(sim.bundle).filter((b) => (b === PAUSE ? pausing : b !== 'jump' || canJump || asksFor(sim.bundle, 'jump')));
  const clicks = w.list.filter((e) => PRESSABLE.includes(e.ui?.kind)).flatMap((e) => pressesOf(w, e)), out = ['wait', ...dirs, ...buttons, ...clicks];
  for (const b of buttons) for (const d of flatWalk ? dirs : dirs.slice(0, 4)) out.push(`${d}+${b}`);
  return playersOf(sim.bundle.config) > 1 ? together(out, w.players, dirs.slice(0, 4)) : out;
}
/** Ways to press a ui element. Controls are tried at both ends and in the middle, or with their first few options. */
function pressesOf(w, { name, ui }) {
  const { min, max } = ui.kind === 'slider' ? reach(w, ui) : {}, values = { slider: [min, max, (min + max) / 2], choice: optionsOf(ui).slice(0, POSITIONS), field: ['', 'Ann'] }[ui.kind];
  return values ? values.map((x) => `press(${writePress(name, x)})`) : [`press(${name})`];
}
/** Moves for several players: each on their own, all doing the same, and every pair going their own ways. */
function together(actions, players, dirs) {
  const out = players.flatMap((n) => actions.map((a) => forPlayer(a, n))), all = (a) => players.map((n) => forPlayer(a, n)).join('+');
  out.push(...actions.filter((a) => a !== 'wait' && !a.startsWith('press(')).map(all));
  for (const a of players) for (const b of players) if (a < b) for (const x of dirs) for (const y of dirs) if (x !== y) out.push(`${forPlayer(x, a)}+${forPlayer(y, b)}`);
  return [...new Set(out)];
}

/** Moves by who makes them: one list for each player who can act alone, and one with everything. Holding still while somebody else moves is half of teamwork. */
function casts(moves, players) {
  if (players.length < 2) return [moves];
  const who = (move) => new Set(move.flatMap(([f]) => players.filter((n) => Object.keys(partOf(f, n)).length))), alone = players.map((n) => moves.filter((m) => { const s = who(m); return s.size === 1 && s.has(n); }));
  return [...alone.filter((list) => list.length), moves];
}

/** Whether a move makes sense now: a button can only be clicked while it is there. */
const possible = (w, move) => move.every(([f]) => w.players.every((n) => { const { ui } = partOf(f, n); if (ui === undefined) return true; const e = w.get(readPress(ui).name); return !!e && shown(e); }));

/**
 * Search for inputs that reach a goal, by remembering every distinct situation
 * found so far and branching from it again (the idea behind Go-Explore, Ecoffet
 * et al. 2021). Cheap rewinding is what makes this practical. A returned plan
 * has been replayed from the starting state, so it is proof, not a guess.
 */
export function explore(sim, { goal = "w.outcome === 'win'", avoid = "w.outcome === 'lose'", actions, cell, grid = 1, ticks = Infinity, ms = 20000, maxLength = 3600, seed = 7 } = {}) {
  const t0 = Date.now(), start = sim.snapshot(), base = sim.tick, cfg = sim.bundle.config, w = sim.world;
  const parsed = (list) => list.map((a) => {
    const p = parsePlan(a, cfg);
    if (!p.length) throw new RunbackError(`action "${a}" does nothing`);
    return p;
  });
  const given = actions?.length ? parsed(actions) : null, moves = new Map();
  let rng = seed, used = 0;
  const rand = () => { const [s, r] = nextRandom(rng); rng = s; return r; };
  const done = () => !!sim.eval(goal), bottoms = new Map(), items = new Map(), clocks = new Map(), looked = new Set();
  /** Who the player is, and in which scene. Looked up again whenever the scene changes. */
  let me = null;
  const meet = () => {
    me = { scene: w.scene, areas: w.areas, id: findHero(w)?.id };
    // Named, because ids differ when a scene is entered at another moment.
    if (!items.has(w.scene)) items.set(w.scene, w.list.filter((e) => e.body?.trigger && e.scripts.length && !e.up && !e.area).map((e) => e.name));
    if (!moves.has(w.scene)) moves.set(w.scene, casts(given || parsed(defaultActions(sim)), w.players));
    const kinds = [w.scene, ...sim.areas.kinds].join('|');
    if (!looked.has(kinds)) { looked.add(kinds); clocks.set(w.scene, new Set([...(clocks.get(w.scene) || []), ...clocksOf(sim)])); }
    if (!bottoms.has(w.scene)) bottoms.set(w.scene, w.gravity[1] < 0 ? pit(sim) : -Infinity);
  };
  const hero = () => { const e = me.id && w.byId.get(me.id); return e?.alive ? e : null; };
  const dead = () => {
    if (avoid && sim.eval(avoid)) return true;
    if (me.scene !== w.scene || me.areas !== w.areas) meet();
    return !!me.id && (!hero() || hero().pos[1] < bottoms.get(w.scene));
  };
  meet();
  // A situation is a stage (scene, vars, which items are gone and, for several players, how switches stand: what has been achieved) plus where the player is within it.
  const missing = () => {
    const gone = [...(items.get(w.scene) || []).filter((name) => !w.get(name)), ...sim.areas.missing((d) => d.c.body?.trigger && d.scripts.length && !d.up)];
    return gone.length > MAX_ITEMS ? gone.length : gone.join();
  };
  const progress = (x) => (typeof x === 'number' ? Number.isInteger(x) : typeof x === 'string' ? !x.includes(' ') : typeof x === 'boolean'); // sentences are messages
  const switches = new Map();
  /**
   * How doors, plates and other scripted things stand, leaving out whatever keeps changing. Only for several players:
   * one holds a door for another. Alone, a pressed plate says no more than where the player is, and only makes the search longer.
   */
  const standing = () => {
    const out = [];
    if (!sim.many) return '';
    for (const e of w.list) if (e.scripts.length && !e.up && !e.character) for (const [k, x] of Object.entries(e.state)) {
      if (!progress(x) || clocks.get(w.scene).has(`${e.name}.${k}`)) continue;
      const key = `${w.scene}|${e.name}.${k}`, known = switches.get(key) || new Set();
      if (known.size > POSITIONS) continue;
      switches.set(key, known.add(x));
      if (known.size <= POSITIONS && known.size > 1) out.push(`${e.name}.${k}=${x}`);
    }
    return out.join();
  };
  const stageOf = () => `${w.paused ? 'paused|' : ''}${w.scene}|${missing()}|${Object.entries(w.vars).filter(([k, x]) => progress(x) && !clocks.get(w.scene).has(k)).map(([, x]) => x).join()}|${standing()}`;
  /** What a car can do next depends on where it is heading and how fast, not only on where it is. */
  const course = (e) => (e.car ? `${e.vel.map((x) => Math.round(x / 6)).join()}/${e.forward.map((x) => Math.round(x * 1.5)).join()}` : e.grounded ? 1 : 0);
  const spot = (e) => `${e.worldPos.map((x) => Math.round(x / grid)).join()}|${course(e)}`;
  /** With several players there is a place for each, with the rough area the others are in. Telling every exact combination apart would square the work. */
  const area = (e) => `${e.name}~${e.worldPos.map((x) => Math.round(x / grid / AREA)).join()}`;
  const placesOf = () => {
    if (cell) return [JSON.stringify(sim.eval(cell))];
    if (!hero()) return [w.hash()];
    const all = sim.many ? w.list.filter(steered) : [];
    return all.length > 1 ? all.map((e) => `${e.name}@${spot(e)}|${all.filter((o) => o !== e).map(area).join()}`) : [spot(hero())];
  };
  const cells = new Map(), stages = new Map(), scenes = new Map(), deaths = [], errors = new Map(), reach = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
  const visit = (plan, length) => {
    const stage = stageOf(), p = hero()?.worldPos;
    if (p) for (let i = 0; i < 3; i++) { reach.lo[i] = Math.min(reach.lo[i], p[i]); reach.hi[i] = Math.max(reach.hi[i], p[i]); }
    let snap = null;
    for (const place of placesOf()) {
      const k = `${stage}|${place}`, old = cells.get(k);
      if (old) old.seen++;
      if (old && length >= old.length) continue;
      snap ??= sim.snapshot();
      if (old) { Object.assign(old, { snap, plan, length }); continue; }
      const c = { snap, plan, length, tries: 0, seen: 1, pos: p && [...p], stage };
      cells.set(k, c);
      if (!scenes.has(w.scene)) scenes.set(w.scene, { tries: 0, stages: [] });
      if (!stages.has(stage)) {
        stages.set(stage, { name: `${w.scene} ${brief(w.vars, 120)}`, tries: 0, yields: 1, cells: [] });
        scenes.get(w.scene).stages.push(stages.get(stage));
      }
      stages.get(stage).cells.push(c);
    }
  };
  const result = (extra) => ({ ticks: used, ms: Date.now() - t0, cells: cells.size, deaths, errors: [...errors.values()], reach, stages: [...stages.values()].map((s) => ({ name: s.name, cells: s.cells.length })), spots: [...cells.values()].map((c) => c.pos).filter(Boolean), ...extra });
  if (done()) return result({ found: true, plan: '', length: 0 });
  visit([], 0);
  try {
    while (used < ticks && Date.now() - t0 < ms) {
      const from = choose(scenes, rand);
      if (!from) break;
      from.tries++;
      sim.restore(from.snap); meet();
      let plan = from.plan, length = from.length;
      const cast = rand(), known = cells.size, home = stages.get(from.stage);
      for (let hop = 0; hop < 4 && length < maxLength; hop++) {
        const lists = moves.get(w.scene), list = lists[Math.floor(cast * lists.length)], move = list[Math.floor(rand() * list.length)], hold = HOLDS[Math.floor(rand() * HOLDS.length)], steps = move.flatMap(([f, n]) => held(f, n === 1 ? hold : n));
        let stop = null;
        if (!possible(w, move)) continue;
        for (const [frame, n] of steps) for (let i = 0; i < n && !stop; i++) {
          sim.step(frame); used++; length++;
          plan = append(plan, frame);
          const bad = w.log.find((l) => l.type === 'error');
          if (bad && !errors.has(bad.text)) errors.set(bad.text, { text: bad.text, plan: formatPlan(plan, cfg) });
          if (done()) stop = 'goal'; else if (dead()) stop = 'dead';
        }
        if (stop === 'goal') {
          const short = shorten(sim, start, plan, goal, avoid, ((until) => () => Date.now() < until)(Date.now() + SHORTEN_MS));
          return result({ found: true, plan: formatPlan(short, cfg), length: short.reduce((n, s) => n + s[1], 0), steps: short });
        }
        if (stop === 'dead') { deaths.push(hero()?.worldPos.slice() || from.pos); break; }
        visit(plan, length);
      }
      home.yields += (Math.min(1, cells.size - known) - home.yields) * LEARN;
    }
    return result({ found: false, exhausted: used < ticks && Date.now() - t0 < ms });
  } finally { sim.restore(start); if (sim.tick !== base) throw new RunbackError('explore could not return to its starting state'); }
}
/** Vars and script states (as "entity.key") that change by themselves. Counting them as progress would make every second look like a new stage. */
function clocksOf(sim) {
  const home = sim.snapshot(), w = sim.world, { scene } = w, seen = new Map();
  const note = (from, name) => { for (const [k, x] of Object.entries(from)) if (typeof x !== 'object') seen.set(name + k, (seen.get(name + k) || new Set()).add(x)); };
  for (let i = 0; i < LOOKS && w.scene === scene; i++) {
    note(w.vars, '');
    for (const e of w.list) if (e.scripts.length) note(e.state, `${e.name}.`);
    for (let t = 0; t < LOOK_EVERY; t++) sim.step({});
  }
  sim.restore(home);
  return new Set([...seen].filter(([, values]) => values.size >= CLOCK_VALUES).map(([k]) => k));
}
/** Height below which the hero has clearly missed the level. */
function pit(sim) {
  sim.phys.refresh();
  const solid = sim.phys.recs.filter((r) => !r.trigger && r.kind !== 'dynamic');
  return solid.length ? Math.min(sim.areas.bottom, ...solid.map((r) => r.lo[1])) - 6 : -Infinity;
}
const append = (plan, frame) => {
  const last = plan[plan.length - 1];
  return last && last[0] === frame ? [...plan.slice(0, -1), [frame, last[1] + 1]] : [...plan, [frame, 1]];
};

/** Pick a scene, then a stage in it, so a rare achievement gets as much attention as the well-trodden start, and one that still turns up new places gets more than one that is worn out; then a rare, little-tried place. */
function choose(scenes, rand) {
  const newest = (s, i, all) => (1 + i / all.length) / Math.sqrt(1 + s.tries), scene = pick([...scenes.values()], newest, rand), stage = pick(scene.stages, (s, i, all) => newest(s, i, all) * (WORN + s.yields), rand);
  scene.tries++; stage.tries++;
  return pick(stage.cells, (c, i, all) => (1 / Math.sqrt(1 + c.tries) + 0.3 / Math.sqrt(c.seen)) * (0.5 + i / all.length), rand);
}
function pick(list, weight, rand) {
  const weights = list.map(weight);
  let r = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) { r -= weights[i]; if (r <= 0) return list[i]; }
  return list[list.length - 1];
}

/**
 * Drop and trim steps while the plan still works, so the answer is readable.
 * Works backwards from the end: everything before a change is unaffected, so
 * each attempt starts from a snapshot instead of from the beginning.
 */
function shorten(sim, start, plan, goal, avoid, time) {
  const run = (from, steps) => {
    sim.restore(from);
    const done = [];
    for (const [f, n] of steps) for (let i = 1; i <= n; i++) {
      if (!possible(sim.world, [[f, 1]])) return null;
      sim.step(f);
      if (sim.eval(goal)) return [...done, [f, i]];
      if (avoid && sim.eval(avoid)) return null;
      if (i === n) done.push([f, n]);
    }
    return null;
  };
  const marks = (steps) => {
    sim.restore(start);
    return steps.map(([f, n]) => { const s = sim.snapshot(); for (let i = 0; i < n; i++) sim.step(f); return s; });
  };
  let best = mergeRuns(plan);
  for (let pass = 0, better = true; pass < 3 && better && time(); pass++) {
    const before = marks(best);
    better = false;
    for (let i = best.length - 1; i >= 0 && time(); i--) {
      const [f, n] = best[i];
      for (const keep of new Set([0, n >> 1])) {
        const rest = run(before[i], keep ? [[f, keep], ...best.slice(i + 1)] : best.slice(i + 1));
        if (rest) { best = [...best.slice(0, i), ...rest]; better = true; break; }
      }
    }
    best = mergeRuns(best);
  }
  const proof = run(start, best);
  if (!proof) throw new RunbackError('the winning plan did not replay; run check to find what is not deterministic');
  return mergeRuns(proof);
}

/** Play random inputs to shake out crashes. Returns {errors, ticks, sim} and, for replaying it, {frames, marks}: the inputs and regular snapshots. */
export function fuzz(bundle, { scene, ticks = 900, seed = 3, host }) {
  const sim = new Sim({ bundle, scene, seed, host }), w = sim.world, known = new Map(), errors = new Map(), frames = [], marks = [sim.snapshot()];
  const actions = () => {
    if (!known.has(w.scene)) known.set(w.scene, [...defaultActions(sim, { pausing: true }), ...(sim.many ? w.players.slice(1).flatMap((n) => [`p${n}.leave`, `p${n}.join`]) : [])].map((a) => parsePlan(a, bundle.config)));
    return known.get(w.scene).filter((move) => possible(w, move));
  };
  const note = (text) => {
    if (!errors.has(text)) errors.set(text, { text, tick: sim.tick, plan: formatPlan(frames.map((f) => [f, 1]), bundle.config) });
  };
  let rng = seed;
  while (sim.tick < ticks && !w.outcome) {
    const [s, r] = nextRandom(rng), list = actions(), [frame] = list[Math.floor(r * list.length)][0];
    rng = s;
    for (const [f, n] of held(frame, HOLDS[Math.floor(r * 977) % HOLDS.length])) for (let i = 0; i < n; i++) {
      frames.push(f); sim.step(f);
      for (const l of w.log) if (l.type === 'error') note(l.text);
      if (sim.tick % MARK_EVERY === 0) marks.push(sim.snapshot());
    }
  }
  if (marks.at(-1).tick !== sim.tick) marks.push(sim.snapshot());
  return { errors: [...errors.values()], ticks: sim.tick, sim, frames, marks };
}
