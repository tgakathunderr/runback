import { nextRandom } from '../core/math.js';
import { Sim } from '../core/sim.js';
import { playersOf } from '../core/players.js';
import { cleanPart } from '../core/input.js';
import { Room } from './room.js';
import { Online } from './online.js';

const FRAME = 1 / 60, SETTLE = 3;

/**
 * Play an online match with everybody in this one process, over a make-believe
 * network with delays, on a make-believe clock. Finds out whether all players
 * end up in the same world, without opening a single connection.
 * moves(player, random) gives a player's frames: [[frame, ticks], ...].
 */
export function rehearse(bundle, { scene, seed = 1, host, seconds = 8, delay = 60, jitter = 30, moves, joinLate = true, clock = () => 0 }) {
  const config = bundle.config, start = (m) => new Sim({ bundle, scene: m.scene, seed: m.seed, host }), room = new Room(config, { seed, scene });
  let rng = seed, time = 0, spent = 0;
  const rand = () => { const [s, r] = nextRandom(rng); rng = s; return r; };
  // Messages arrive in order, each a little later than it was sent, as over a real connection.
  const wire = () => { const line = []; let last = 0; return { send(m) { last = Math.max(last, time + (delay + rand() * jitter) / 1000); line.push([last, JSON.stringify(m)]); }, take() { const n = line.findIndex(([at]) => at > time), ready = line.splice(0, n < 0 ? line.length : n); return ready.map(([, m]) => JSON.parse(m)); } }; };
  const people = Array.from({ length: playersOf(config) }, (_, i) => {
    const up = wire(), down = wire(), late = joinLate && i > 0 ? seconds * 0.25 * i / playersOf(config) : 0;
    return { up, down, from: late, n: 0, plan: [], game: new Online({ start, config, send: up.send, now: () => time * 1000 }) };
  });
  const next = (p) => {
    if (time > seconds) return {};
    while (!p.plan.length) p.plan = moves(p.n, rand).filter(([, n]) => n > 0).map((x) => [...x]);
    const [step] = p.plan;
    if (--step[1] <= 0) p.plan.shift();
    return cleanPart(step[0], config);
  };
  const serve = () => {
    for (const p of people) {
      if (!p.n && time >= p.from) { p.n = room.join(); p.down.send({ t: 'welcome', you: p.n, scene, seed, at: 0, runs: room.runs, clock: room.clock }); }
      for (const m of p.n ? p.up.take() : []) if (m.t === 'in') room.input(p.n, m.n, m.f); else if (m.t === 'ping') p.down.send({ t: 'pong', sent: m.at, clock: room.clock }); else if (m.t === 'hash' && room.mark(p.n, m.n, m.h).length) split = split || m.n;
    }
    room.update(FRAME);
    const news = room.flush();
    for (const p of people) if (p.n && news) p.down.send({ t: 'f', ...news });
    for (const [n, by] of room.tardy()) people.find((p) => p.n === n).down.send({ t: 'late', by });
  };
  let split = 0;
  for (; time < seconds + SETTLE; time += FRAME) {
    serve();
    for (const p of people) {
      for (const m of p.down.take()) p.game.receive(m);
      const t = clock();
      p.game.update(FRAME, () => next(p));
      spent = Math.max(spent, clock() - t);
    }
  }
  return report({ people, room, split, spent, start, scene, seed });
}
function report({ people, room, split, spent, start, scene, seed }) {
  const games = people.map((p) => p.game).sort((a, b) => a.agreed - b.agreed), truth = start({ scene, seed }), todo = room.runs.flatMap(([f, n]) => Array(n).fill(f));
  // Each player's world, once corrected, against a plain replay of what the room agreed on.
  const wrong = games.filter((g) => { settle(g); while (truth.tick < g.agreed) truth.step(todo[truth.tick]); return g.sim.world.hash() !== truth.world.hash(); });
  const sum = (k) => games.reduce((n, g) => n + g.stats[k], 0), error = games.find((g) => g.error)?.error || '';
  return {
    same: !split && !wrong.length && !error, split: split || (wrong.length ? wrong[0].agreed : 0), error, ticks: room.next, match: room.match(), spent,
    corrections: sum('corrections'), redone: sum('redone'), worst: Math.max(...games.map((g) => g.stats.worst)), late: sum('late'), ping: Math.max(...games.map((g) => g.ping)),
  };
}
/** Bring a player's world to exactly the last tick everybody has agreed on, leaving out guesses. */
function settle(game) {
  game.correct(0);
  const { sim, snaps, truth } = game;
  if (sim.tick > truth.length) sim.restore(snaps.get(Math.max(...[...snaps.keys()].filter((k) => k <= truth.length))));
  while (sim.tick < truth.length) sim.step(truth[sim.tick]);
}
