import { Player, decodeSprites } from './player.js';
import { Film } from './film.js';
import { Editor } from './editor.js';
import { Files } from './filing.js';
import { Timeline, startOf } from '../agent/timeline.js';
import { inspect, n } from '../agent/observe.js';
import { isWhole, toggled } from './together.js';
import { parsePlan, formatPlan, cleanFrame } from '../core/input.js';
import { testSteps } from '../core/project.js';
import { thingAt } from './picking.js';

const $ = (id) => document.getElementById(id), CATCH_UP_SECONDS = 3, NOTES = 200, LOUD = 8;

/** The player, running on a timeline so everything it shows can be scrubbed. */
class Bench extends Player {
  restart() {
    this.speaker.stop();
    this.line = new Timeline(this.bundle, { scene: this.scene, seed: this.seed, saved: this.saved });
    this.sim = this.line.sim;
    this.prev = new Map();
    this.acc = 0;
    this.still = false;
  }
  load(line) { this.speaker.stop(); this.line = line; this.sim = line.sim; this.prev = new Map(); this.acc = 0; this.still = false; }
  get playing() { return !!this.live && !this.paused; }
  seek(tick) { this.line.seek(Math.max(0, Math.min(tick, this.line.end))); this.load(this.line); }
  tick(input) {
    this.prev = new Map(this.sim.world.list.map((e) => [e.id, { p: [...e.pos], q: [...e.q] }]));
    if (this.live) this.line.advance(input); else if (!this.line.replay()) { this.paused = true; this.acc = 0; }
    for (const l of this.sim.world.log) if (l.type === 'sound' && !this.paused) this.speaker.play(l);
    this.onTick?.();
  }
  draw() { super.draw(); this.onDraw?.(); }
}

const following = () => $('follow').checked && !state.bench?.live;
const state = { bundle: null, bench: null, film: null, picked: null, also: [], stale: 0, slate: 0, text: '', loading: Promise.resolve() };
const api = async (path, options) => { const r = await fetch(path, options); if (!r.ok) throw new Error(await r.text()); return r.json(); };
function say(text, { bad = false, hold = false } = {}) {
  const s = $('slate'); clearTimeout(state.slate);
  s.textContent = text; s.className = `slate${bad ? ' bad' : ''}`;
  if (!hold) state.slate = setTimeout(() => s.classList.add('off'), 3200);
}
const post = (path, data) => api(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Runback': document.querySelector('meta[name=runback]').content }, body: JSON.stringify(data) });
const guarded = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { say(e.message, { bad: true, hold: true }); return null; } };

/** Load project files, if they are others than before, and carry the current run over to them. One call waits for the other. */
const loadProject = () => { state.loading = state.loading.then(readProject, readProject); return state.loading; };
async function readProject() {
  const { bundle, problems } = await api('/api/project'), text = JSON.stringify(bundle);
  if (problems.length) throw new Error(problems.map((p) => `${p.path}: ${p.msg}`).join('\n'));
  if (text === state.text) return;
  await decodeSprites(bundle);
  Object.assign(state, { bundle, text }); $('title').textContent = document.title = bundle.config.name || 'Untitled game';
  if (!state.bench) return;
  if (state.files.active) await state.files.refresh();
  if (state.editor.active || state.editor.queue.waiting) { state.editor.queue.changed(); return; }
  showFiles();
  if (following()) await followAgent(true);
  say('The files changed, so this run was replayed with them.');
}
/** The current run, played again with the files as they are now. */
function showFiles() {
  const b = state.bench, { next } = b.line.rebuild(state.bundle);
  if (!state.editor.active) { mount(next); state.until = null; return; }
  b.bundle = state.bundle; b.load(next); state.film.show(next); refresh(true);
}
function mount(line) {
  const old = state.bench, keep = { speed: old?.speed || 1 };
  old?.dispose();
  const bench = state.bench = new Bench($('stage'), line.sim.bundle, { ...startOf(line), onTick: refresh, onDraw: () => state.editor.hands.draw() });
  bench.load(line); bench.paused = true; bench.speed = keep.speed; setLive(false);
  bench.canvas.addEventListener('pointerdown', pick);
  state.film.show(line); refresh(true);
}
const lineFrom = (s, plan = s.plan) => {
  const cfg = state.bundle.config, line = new Timeline(state.bundle, { ...startOf(s), scene: state.bundle.scenes[s.scene] ? s.scene : undefined });
  const frames = (p) => parsePlan(p || '', cfg, { skipped: new Set() }).flatMap(([f, k]) => Array(k).fill(cleanFrame(f, cfg)));
  line.inputs = frames(plan);
  for (const [name, b] of Object.entries(s.branches || {})) line.branches.set(name, { ...startOf(b), keys: new Map(), inputs: frames(b.plan) });
  return line;
};
/** Show what the agent is doing: replay whatever is new since the last look. */
async function followAgent(first = false) {
  const s = await api('/api/session'), line = lineFrom(s), tick = Math.min(s.tick || 0, line.end), old = state.bench?.line;
  line.seek(tick);
  const known = old && JSON.stringify(startOf(old)) === JSON.stringify(startOf(line)) && old.tick < tick && old.inputs.slice(0, old.tick).every((f, i) => JSON.stringify(f) === JSON.stringify(line.inputs[i])) ? old.tick : null;
  mount(line);
  if (first || known === null) { if (!first) say('The agent moved to another moment.'); return; }
  const bench = state.bench, seconds = (tick - known) * line.sim.world.dt, speed = bench.speed;
  bench.seek(known); bench.speed = Math.max(1, seconds / CATCH_UP_SECONDS); bench.paused = false; refresh(true);
  state.until = { tick, speed };
}

function setLive(on) {
  const b = state.bench; b.live = on;
  $('take').setAttribute('aria-pressed', on); $('take').lastElementChild.textContent = on ? 'Stop' : 'Play it yourself';
  document.querySelector('.gate').classList.toggle('live', on);
}
/** Between watching the run and arranging the scene it starts from. The run itself is kept, and plays on in what was changed. */
function arrange(on) {
  const { editor } = state;
  if (on === editor.active) return;
  if (on) { file(false); if (state.bench.live) takeOver(); $('follow').checked = false; go(0); editor.start(); } else { editor.stop(); state.also = []; mount(state.bench.line); }
  $('arrange').setAttribute('aria-pressed', on); refresh(true);
}
/** Between the panels for watching and the desk for writing files. The picture stays, so that a saved script can be seen at work at once. */
async function file(on) {
  const { files } = state; if (on === files.active) return;
  $('files').setAttribute('aria-pressed', on); if (!on) { files.stop(); return; }
  arrange(false); if (state.bench.live) takeOver(); await files.start();
}
/** Put a saved run on the timeline and play it. */
function watchRun(test) {
  const line = new Timeline(state.bundle, { scene: test.scene, seed: test.seed ?? state.bundle.config.seed ?? 1, saved: test.saved });
  for (const s of testSteps(test)) line.play(s.play ?? `wait:${s.ticks ?? 0}`, { until: s.until, stopOnError: false });
  $('follow').checked = false; mount(line); go(0); state.bench.paused = false; refresh(true);
}
/** The run on the timeline, for a test that keeps it. */
function currentRun() { const { line } = state.bench; return { ...startOf(line), plan: line.end ? formatPlan(line.inputs.map((f) => [f, 1]), state.bundle.config) : '' }; }
/** Show another scene, from its start. */
function openScene(scene) { const { editor } = state; editor.stop(); choose(null); mount(new Timeline(state.bundle, { scene })); editor.start(); refresh(true); }
function takeOver() {
  arrange(false);
  const b = state.bench, line = b.line;
  if (b.live) { setLive(false); b.paused = true; $('send').hidden = !line.tick; state.film.show(line); refresh(true); return; }
  if (line.tick < line.end) line.keepFuture();
  $('follow').checked = false; state.until = null; setLive(true); b.paused = false; b.controls.release(); $('stage').focus(); refresh(true);
  say('You have the controls. Press Escape to stop.');
}
async function sendTake() {
  const { line } = state.bench, { name } = await post('/api/takes', { ...startOf(line), plan: formatPlan(line.inputs.map((f) => [f, 1]), state.bundle.config) });
  $('send').hidden = true; say(`Saved as ${name}. The agent sees it with its next command.`);
}

/** Panels are redrawn a few times a second while playing; the counter and playhead follow every tick. */
function refresh(now) {
  const b = state.bench, { line, sim } = b, t = sim.world.time;
  if (state.until && line.tick >= state.until.tick) { b.paused = true; b.speed = state.until.speed; state.until = null; now = true; }
  $('counter').textContent = `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
  $('run').classList.toggle('on', !b.paused); $('run').lastElementChild.textContent = b.paused ? 'Play' : 'Pause';
  if (b.live && line.tick > state.film.span) state.film.show(line); else state.film.point(line.tick);
  if (now !== true && performance.now() - state.stale < 200) return;
  state.stale = performance.now();
  if (b.live) state.film.show(line);
  cast(sim); if (state.editor.active) state.editor.refresh(); else { card(sim); notes(line); }
  const bad = sim.world.log.find((l) => l.type === 'error');
  if (bad) say(bad.text, { bad: true });
}
function cast(sim) {
  const list = sim.world.list.filter((e) => e.alive && isWhole(e)), key = list.map((e) => e.id).join(), root = $('cast');
  if (root.dataset.key !== key) {
    root.dataset.key = key;
    root.replaceChildren(...list.map((e) => {
      const li = document.createElement('li'), b = document.createElement('button'), pos = document.createElement('small');
      b.append(e.name, pos);
      b.dataset.name = e.name;
      b.addEventListener('click', (click) => choose(e.name, click.ctrlKey || click.metaKey || click.shiftKey));
      li.append(b);
      return li;
    }));
  }
  for (const b of root.querySelectorAll('button')) {
    const e = sim.world.get(b.dataset.name);
    b.lastChild.textContent = e ? e.pos.slice(0, sim.world.flat ? 2 : 3).map(n).join(' ') : 'gone';
    const on = b.dataset.name === state.picked || state.also.includes(b.dataset.name), news = on && b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', on);
    if (news) b.scrollIntoView({ block: 'nearest' });
  }
}
function card(sim) {
  if (!state.picked) { $('card').textContent = 'Pick something in the picture or the list.'; return; }
  const e = sim.world.get(state.picked);
  $('card').textContent = e ? inspect(sim, e) : `${state.picked} doesn't exist at this moment.`;
}
/** Choose one thing, or with more one besides the others, where several can be arranged together. done: it is chosen already. */
function choose(name, more = false, done = false) {
  const all = done ? [...state.also, name] : !name ? (more ? [...state.also, state.picked] : []) : more && state.editor.active ? toggled([...state.also, state.picked].filter(Boolean), name) : [name];
  Object.assign(state, { picked: all.at(-1) || null, also: all.slice(0, -1) }); refresh(true);
}
const quiet = new Set(['exit', 'sound', 'spawn']);
function notes(line) {
  const rows = line.log.filter((l) => !quiet.has(l.type) && !(l.type === 'hit' && !(l.speed > LOUD))).slice(-NOTES), root = $('notes');
  root.replaceChildren(...rows.map((l) => {
    const li = document.createElement('li'), b = document.createElement('button'), t = document.createElement('span'), x = document.createElement('span');
    t.className = 't';
    t.textContent = (l.tick * line.sim.world.dt).toFixed(2);
    x.textContent = l.type === 'enter' || l.type === 'hit' ? l.text.replace(' ', ' touched ') : l.type === 'destroy' ? `${l.text} removed` : l.text;
    b.className = l.type;
    b.append(t, x);
    b.addEventListener('click', () => go(l.tick));
    li.append(b);
    return li;
  }));
  if (!state.bench.paused) root.scrollTop = root.scrollHeight;
}
function go(tick) { arrange(false); const b = state.bench; setLive(false); state.until = null; b.paused = true; b.seek(tick); refresh(true); }
function playPause() {
  arrange(false);
  const b = state.bench;
  if (b.live) { takeOver(); return; }
  if (b.paused && b.line.tick >= b.line.end) {
    if (!b.line.end) { say('Nothing has been played yet. Play it yourself, or wait for the agent.'); return; } b.seek(0);
  }
  b.paused = !b.paused; state.until = null; refresh(true);
}
function pick(e) {
  const b = state.bench;
  if (b.live || (state.editor.active && !e.arranging)) return;
  const hit = thingAt(b, e.clientX, e.clientY);
  if (hit) choose(hit.root.name, e.more); else if (e.arranging && !e.more) choose(null);
}

function keys(e) {
  const b = state.bench;
  if (!b || /^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
  if (b.live) { if (e.code === 'Escape') takeOver(); return; }
  if (/^(BUTTON|SUMMARY)$/.test(e.target.tagName) && (e.code === 'Space' || e.code === 'Enter')) return;
  if (e.code === 'KeyE' && !e.ctrlKey && !e.metaKey && !state.editor.active) { e.preventDefault(); guarded(file)(!state.files.active); return; }
  if (e.code === 'KeyA' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); arrange(!state.editor.active); return; }
  if (state.editor.active) { if (state.editor.key(e)) e.preventDefault(); if (state.editor.keeps(e)) return; }
  const step = e.shiftKey ? 10 : 1, act = { Space: playPause, ArrowLeft: () => go(b.line.tick - step), ArrowRight: () => go(b.line.tick + step), Home: () => go(0), End: () => go(b.line.end), KeyR: takeOver }[e.code];
  if (act && !e.ctrlKey && !e.metaKey) { e.preventDefault(); act(); }
}
function openBranch(name) {
  const line = state.bench.line, here = `was-${line.branches.size}`;
  if (line.end) line.save(here);
  const at = line.branches.get(name).inputs.length;
  line.switchTo(name); line.branches.delete(name);
  mount(line); go(at); $('follow').checked = false; say(`Opened ${name}. The run you were on is ${here}.`);
}

const start = guarded(async () => {
  state.film = new Film($('film'), { seek: (t) => go(Math.min(t, state.bench.line.end)), open: guarded(openBranch) });
  state.editor = new Editor(state, { api, post, load: guarded(loadProject), show: guarded(showFiles), say, choose, open: openScene, pick: (clientX, clientY, more) => pick({ clientX, clientY, more, arranging: true }) });
  state.files = new Files(state, { api, post, load: guarded(loadProject), say, watch: guarded(watchRun), run: currentRun });
  await loadProject(); await followAgent(true);
  $('arrange').onclick = () => arrange(!state.editor.active);
  $('files').onclick = guarded(() => file(!state.files.active));
  $('run').onclick = playPause;
  $('first').onclick = () => go(0);
  $('back').onclick = () => go(state.bench.line.tick - 1);
  $('next').onclick = () => go(state.bench.line.tick + 1);
  $('take').onclick = takeOver; $('send').onclick = guarded(sendTake); $('speed').onchange = (e) => { state.bench.speed = Number(e.target.value); };
  $('follow').onchange = guarded(async (e) => { if (e.target.checked) { arrange(false); await followAgent(); } });
  addEventListener('keydown', keys, { capture: true });
  const feed = new EventSource('/api/events');
  feed.addEventListener('project', guarded(loadProject));
  feed.addEventListener('session', guarded(async () => { if (following()) await followAgent(); }));
});
start();
