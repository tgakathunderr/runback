import { Sim } from '../core/sim.js';
import { checkProject, testSteps } from '../core/project.js';
import { firstScene } from '../core/world.js';
import { parsePlan, inputsOf } from '../core/input.js';
import { differ } from '../core/state.js';
import { buildFrame } from '../render/frame.js';
import { renderSoft } from '../render/soft.js';
import { visible, brief, n, findHero } from './observe.js';
import { fuzz, defaultActions } from './explore.js';
import { playersOf, partOf } from '../core/players.js';
import { PRIMITIVES } from '../core/components.js';
import { rehearse } from '../net/lab.js';

/** Verify a whole project: files, scripts, behaviour under random play, replay fidelity, speed and tests. */
export function checkAll(bundle, { host = {}, clock = () => performance.now(), tests = true } = {}) {
  const guard = host.guard || ((fn) => fn()), { errors, warnings } = checkProject(bundle, host), notes = [];
  if (errors.length) return { ok: false, errors, warnings, notes: ['Fix these first; scenes were not run.'], tests: [] };
  for (const scene of Object.keys(bundle.scenes)) {
    try {
      guard(() => checkScene(bundle, scene, host, clock, errors, warnings, notes), SCENE_MS);
    } catch (e) { errors.push({ path: `scenes/${scene}.json`, msg: e.message }); }
  }
  if (playersOf(bundle.config) > 1 && !errors.length) try { guard(() => checkOnline(bundle, host, clock, errors, notes), ONLINE_MS); } catch (e) { errors.push({ path: 'online play', msg: e.message }); }
  const results = tests ? Object.keys(bundle.tests).map((t) => runTest(bundle, t, host)) : [];
  return { ok: !errors.length && results.every((r) => r.ok), errors, warnings, notes, tests: results };
}

function checkScene(bundle, scene, host, clock, errors, warnings, notes) {
  const path = `scenes/${scene}.json`, sim = new Sim({ bundle, scene, host }), w = sim.world;
  checkHero(bundle, w, path, warnings);
  for (const e of w.list) if (e.body?.trigger && Object.hasOwn(e.body, 'kind') && e.body.kind === 'dynamic') warnings.push({ path, msg: `${e.name} is a dynamic trigger, so it will fall through the floor` });

  let spent = 0;
  for (let i = 0; i < SETTLE * 5; i++) {
    if (i === SETTLE) { checkView(sim, path, warnings); checkFit(w, path, warnings); checkWords(sim, path, warnings); }
    const t = clock(); sim.step({}); spent += clock() - t;
    for (const l of w.log) if (l.type === 'error' && !errors.some((x) => x.msg === l.text)) errors.push({ path, msg: l.text });
  }
  for (const s of sim.strays()) errors.push(s);
  for (const e of w.list) if (e.body && e.pos[1] < -60 && e.body.vel[1] < -1) warnings.push({ path, msg: `${e.name} has been falling since the start; is there ground under it?` });
  const wild = fuzz(bundle, { scene, host }), split = replay(bundle, scene, host, wild);
  if (split) errors.push({ path, msg: split });
  for (const e of wild.errors) if (!errors.some((x) => x.msg === e.text)) errors.push({ path, msg: `${e.text}  [random play, tick ${e.tick}: ${e.plan.length > 160 ? `...${e.plan.slice(-160)}` : e.plan}]` });
  for (const s of wild.sim.strays()) if (!errors.some((x) => x.path === s.path)) errors.push(s);
  notes.push(`${scene}: ${w.list.length} entities, ${n(spent / (SETTLE * 5))} ms/tick (budget ${n(1000 / (bundle.config.fps || 60))}), ${wild.ticks} ticks of random play`);
}
/** Play the first scene with everybody online, over a simulated connection. */
function checkOnline(bundle, host, clock, errors, notes) {
  const scene = firstScene(bundle), sim = new Sim({ bundle, scene, host }), actions = defaultActions(sim).map((a) => parsePlan(a, bundle.config)[0][0]).filter((f) => !Object.keys(f).some((k) => /^p\d+$/.test(k)));
  const r = rehearse(bundle, { scene, host, clock, moves: (n, rand) => [[partOf(actions[Math.floor(rand() * actions.length)], 1), 4 + Math.floor(rand() * 30)]] }), many = playersOf(bundle.config);
  if (!r.same) errors.push({ path: 'online play', msg: r.error || `the players' games differ from tick ${r.split} on. Look for data kept in module-level variables or closures instead of self.state / w.vars` });
  else notes.push(`online: ${many} players stayed in step over a simulated ${r.ping} ms connection; ${n(100 * r.corrections / (r.ticks * many))}% of ticks brought a correction, of ${n(r.redone / (r.corrections || 1))} ticks on average`);
}
/** A scene plays a few thousand ticks. More time than this means that something never ends. */
const SCENE_MS = 25000, ONLINE_MS = 60000, VIEW = [320, 180], HIDDEN = 0.25, SETTLE = 60, MISFIT = 0.25;
/** What a player steers needs the inputs it listens to. */
function checkHero(bundle, w, path, warnings) {
  const defs = inputsOf(bundle.config);
  for (const e of w.list) {
    const c = e.character ?? e.car, does = e.character ? 'walk' : 'be driven';
    if (c?.control !== 'input') continue;
    if (c.player > playersOf(bundle.config)) warnings.push({ path, msg: `nobody drives ${e.name}: it listens to player ${c.player}, but the game is for ${playersOf(bundle.config)}. Set "players" in runback.json` });
    if (!defs.move) warnings.push({ path, msg: `${e.name} can't ${does}: runback.json defines inputs without "move". Add it, or set ${e.character ? 'character' : 'car'}.control to "script"` });
    if (!defs.jump && c.jump > 0 && w.gravity[1]) warnings.push({ path, msg: `${e.name} can't jump: runback.json defines inputs without "jump". Add it, or set character.jump to 0` });
  }
}
/** A character stands on its capsule, so a simple shape of another height seems to float or to sink. */
function checkFit(w, path, warnings) {
  if (w.flat) return;
  const said = new Set();
  for (const e of w.list) {
    const { character: c, mesh: m } = e, tall = m?.size[1];
    if (!c || !m || !PRIMITIVES.includes(m.shape) || e.scale.some((s) => s !== 1) || e.children.some((k) => k.mesh) || Math.abs(tall - c.height) < c.height * MISFIT || said.has(tall)) continue;
    said.add(tall);
    warnings.push({ path, msg: `${e.name} is drawn ${n(tall)} tall but its character is ${n(c.height)} tall, so it seems to ${tall < c.height ? 'float' : 'sink into the floor'}. Set mesh.size to [${n(c.radius * 2)}, ${n(c.height)}, ${n(c.radius * 2)}] or character.height to ${n(tall)}` });
  }
}
/** Whether what the interface says has room, in every language. */
function checkWords({ world: w, bundle }, path, warnings) {
  const langs = Object.keys(bundle.texts || {}), [W, H] = bundle.config.size || [960, 540];
  for (const lang of langs.length ? langs : ['']) for (const u of buildFrame(w, { lang }).ui) {
    if (!u.text.length) continue;
    const { size, follow } = w.byId.get(u.id).ui, px = (x) => Math.round(x), says = `${lang ? `in "${lang}", ` : ''}"${u.text.map((l) => l.s).join(' ').slice(0, 60)}"`;
    if (size[0] && u.need[0] > u.w + 1) warnings.push({ path, msg: `${says} is wider than ${u.name}: ${px(u.need[0])} of ${px(u.w)} pixels. Make ui.size larger, ui.font smaller or the text shorter` });
    else if (size[1] && u.need[1] > u.h + u.font * 0.6) warnings.push({ path, msg: `${says} is taller than ${u.name}: ${px(u.need[1])} of ${px(u.h)} pixels. Make ui.size larger, ui.font smaller or the text shorter` });
    else if (!follow && (u.x < -1 || u.y < -1 || u.x + u.w > W + 1 || u.y + u.h > H + 1)) warnings.push({ path, msg: `${says} reaches over the edge of the screen (${u.name}, from ${px(u.x)}, ${px(u.y)} to ${px(u.x + u.w)}, ${px(u.y + u.h)} of ${W} x ${H}). Give it a ui.size with a width, so that it breaks into lines` });
  }
}
/** Go back to every mark of a run in a fresh simulation and play on with the same inputs. Returns what differed, or ''. */
function replay(bundle, scene, host, { frames, marks }) {
  for (let i = 0; i + 1 < marks.length; i++) {
    const sim = new Sim({ bundle, scene, host }), [from, next] = [marks[i], marks[i + 1]];
    sim.restore(from);
    while (sim.tick < next.tick) sim.step(frames[sim.tick]);
    const d = differ(next, sim.snapshot());
    if (d) return `not repeatable: going back to tick ${from.tick} and playing the same inputs again ends differently at tick ${next.tick} (${place(d)}). Look for data kept in module-level variables or closures instead of self.state / w.vars`;
  }
  return '';
}
const place = ({ path, a, b }) => `${path.replace(/^entities\./, '').replace(/^vars/, 'w.vars').replace('.c.', '.')}: ${brief(a, 40)} vs ${brief(b, 40)}`;
/** Whether a person would see the game, once the camera has settled. */
function checkView(sim, path, warnings) {
  const w = sim.world, cam = w.camera(), drawn = w.list.some((e) => e.mesh || e.sprite || e.tilemap);
  if (!cam) { warnings.push({ path, msg: 'no active camera; the view is chosen automatically. Add {"camera": {}}' }); return; }
  const img = renderSoft(sim.bundle, buildFrame(w, { size: VIEW, ui: false }), { width: VIEW[0], height: VIEW[1], idsOnly: true });
  if (drawn && !visible(sim, img).names.length) {
    warnings.push({ path, msg: `the camera "${cam.name}" sees nothing after a second; check its pos, look or follow` });
    return;
  }
  const hidden = cover(sim);
  if (hidden) warnings.push({ path, msg: `the camera can hardly see ${hidden.name} after a second: ${hidden.by} is in front of it. Move the camera, or lower what blocks it` });
}
/** Whether something stands between the camera and the player: {name, by} or null. */
function cover(sim) {
  const w = sim.world, hero = findHero(w), root = (id) => w.byId.get(id)?.root;
  if (!hero) return null;
  const f = buildFrame(w, { size: VIEW, ui: false }), draw = (draws) => renderSoft(sim.bundle, { ...f, draws }, { width: VIEW[0], height: VIEW[1], idsOnly: true }).ids;
  const alone = draw(f.draws.filter((d) => root(d.id) === hero)), all = draw(f.draws), blockers = new Map();
  let want = 0, got = 0;
  alone.forEach((id, i) => {
    if (!id) return;
    want++;
    const e = root(all[i]);
    if (e === hero) got++;
    else if (e) blockers.set(e.name, (blockers.get(e.name) || 0) + 1);
  });
  return want > 8 && got / want < HIDDEN ? { name: hero.name, by: [...blockers].sort((a, b) => b[1] - a[1])[0]?.[0] || 'something' } : null;
}
/** Run one test file. A failed expectation reports both sides of the comparison. */
export function runTest(bundle, name, host = {}) {
  const t = bundle.tests[name], fails = [];
  try {
    (host.guard || ((fn) => fn()))(() => {
      const sim = new Sim({ bundle, scene: t.scene, seed: t.seed ?? bundle.config.seed ?? 1, saved: t.saved, host });
      testSteps(t).forEach((s, i) => {
        const where = t.steps ? `step ${i + 1}: ` : '';
        run: for (const [frame, k] of parsePlan(s.play ?? `wait:${s.ticks ?? 0}`, bundle.config)) for (let j = 0; j < k; j++) {
          sim.step(frame);
          for (const l of sim.world.log) if (l.type === 'error') { fails.push(`${where}t${sim.tick - 1} ${l.text}`); return; }
          if (s.until && sim.eval(s.until)) break run;
        }
        if (s.until && !sim.eval(s.until)) fails.push(`${where}never reached: ${s.until}`);
        for (const x of [].concat(s.expect || [])) if (!sim.eval(x)) fails.push(`${where}expected ${x}${sides(sim, x)} at tick ${sim.tick}`);
      });
    });
  } catch (e) { fails.push(e.message); }
  return { name, ok: !fails.length, fails };
}
function sides(sim, x) {
  const m = x.match(/^(.+?)\s*(===|!==|==|!=|>=|<=|>|<)\s*(.+)$/);
  if (!m || /&&|\|\|/.test(x)) return '';
  try { return `, but ${m[1].trim()} is ${brief(sim.eval(m[1]), 80)}`; } catch { return ''; }
}
