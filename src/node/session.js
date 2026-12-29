import fs from 'node:fs';
import path from 'node:path';
import { RunbackError } from '../core/world.js';
import { formatPlan, parsePlan, cleanFrame } from '../core/input.js';
import { Timeline, startOf } from '../agent/timeline.js';
import { observe, inspect, events, visible, ascii, brief, n, vec, findHero, stance } from '../agent/observe.js';
import { explore } from '../agent/explore.js';
import { checkAll, runTest } from '../agent/check.js';
import { profile, profileText } from '../agent/profile.js';
import { guide } from '../agent/guide.js';
import { outline } from '../agent/outline.js';
import { buildFrame } from '../render/frame.js';
import { VIEWS } from '../render/camera.js';
import { renderSoft } from '../render/soft.js';
import { annotate } from '../render/annotate.js';
import { hint } from '../core/schema.js';
import { encodePng } from './png.js';
import { makeHost } from './host.js';
import { proveChanges } from './prove.js';
import { parseFile } from './project.js';
import { writeFile } from './files.js';


const MAX_PIXELS = 1920 * 1080, DEFAULT_SIZE = [640, 360], OLD_SESSION = 'session.old.json', PICTURE_MS = 30000;

/** The texts on the screen, for reading rather than guessing from the picture. */
const written = (ui, max = 12) => {
  const all = ui.filter((u) => u.text.length).map((u) => `${u.name} ${JSON.stringify(u.text.map((l) => l.s).join(' '))}`);
  return all.length ? `\nit says: ${all.slice(0, max).join(' | ')}${all.length > max ? ` | +${all.length - max} more` : ''}` : '';
};
/**
 * What an agent can do to a project. The CLI and the MCP server are thin
 * wrappers around these methods; each returns {text, png?}.
 */
export class Session {
  constructor(project, host = makeHost()) {
    this.project = project;
    this.host = host;
    this.timeline = null;
    this.file = path.join(project.root, '.runback', 'session.json');
  }

  /** Pick up file changes, however they were made, and carry the current run over to them. */
  sync() {
    const changed = this.project.refresh(), bundle = this.project.ready;
    if (!this.timeline) { const note = this.resume(bundle); this.timeline ??= new Timeline(bundle, { host: this.host }); return note + this.takes(); }
    if (!changed) return this.takes();
    const at = this.timeline.tick, { next, changed: differs } = this.timeline.rebuild(bundle);
    this.timeline = next;
    return this.takes() + (at ? `(files changed: replayed ${at} ticks with them; this moment is ${differs ? 'different now' : 'unchanged'})\n` : '');
  }
  /** Continue the run a previous process left behind. Returns a note when some or all of it had to be left out. */
  resume(bundle) {
    if (!fs.existsSync(this.file)) return '';
    const raw = fs.readFileSync(this.file, 'utf8'), skipped = new Set(), lost = [];
    try {
      const s = JSON.parse(raw), plan = (p) => this.frames(p, bundle.config, skipped);
      if (!bundle.scenes[s.scene]) throw new RunbackError(`its scene "${s.scene}" is gone`);
      const t = new Timeline(bundle, { ...startOf(s), host: this.host });
      t.inputs = plan(s.plan); t.runs = Number(s.runs) || 0;
      for (const [name, b] of Object.entries(s.branches || {})) try {
        if (!bundle.scenes[b.scene]) throw new RunbackError(`its scene "${b.scene}" is gone`);
        t.branches.set(name, { ...startOf(b), inputs: plan(b.plan), keys: new Map() });
      } catch (e) { lost.push(`branch "${name}": ${e.message}`); }
      t.seek(Math.min(Number(s.tick) || 0, t.end));
      this.timeline = t;
    } catch (e) { lost.push(`the last run couldn't be continued: ${e.message}`); }
    if (skipped.size) lost.push(`the saved inputs ${[...skipped].map((k) => `"${k}"`).join(', ')} no longer exist and were left out`);
    if (!lost.length) return '';
    this.write(OLD_SESSION, raw);
    return `(${lost.join('; ')}. The original is kept in .runback/${OLD_SESSION})\n`;
  }
  /** Saved plan text to one input frame per tick. */
  frames(plan, config, skipped) {
    return parsePlan(String(plan ?? ''), config, { skipped }).flatMap(([f, k]) => Array(k).fill(cleanFrame(f, config)));
  }
  /** Runs a person recorded in the studio arrive as files; offer each one once as a branch. */
  takes() {
    const dir = path.join(path.dirname(this.file), 'takes'), t = this.timeline, cfg = this.project.bundle.config, fresh = [];
    if (!fs.existsSync(dir)) return '';
    for (const f of fs.readdirSync(dir)) {
      const name = f.replace(/\.json$/, '');
      if (t.branches.has(name) || !/^[\w-]{1,40}\.json$/.test(f)) continue;
      try {
        const x = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (!this.project.bundle.scenes[x.scene]) continue;
        t.branches.set(name, { ...startOf(x), keys: new Map(), inputs: this.frames(x.plan, cfg) });
        fresh.push(name);
      } catch { /* an unreadable take is skipped; the person can record another */ }
    }
    return fresh.length ? `(played by people since you last looked: ${fresh.map((x) => `branch "${x}"`).join(', ')}; runback with that branch shows what happened)\n` : '';
  }
  save() {
    const t = this.timeline, cfg = t.sim.bundle.config, text = (inputs) => formatPlan(inputs.map((f) => [f, 1]), cfg);
    const data = { ...startOf(t), tick: t.tick, plan: text(t.inputs), runs: t.runs, branches: Object.fromEntries([...t.branches].map(([k, b]) => [k, { ...startOf(b), plan: text(b.inputs) }])) };
    this.write('session.json', JSON.stringify(data));
  }
  write(name, data) { return writeFile(this.project.root, path.join('.runback', name), data); }

  guide({ topic } = {}) { return { text: guide(topic || 'start') }; }
  read({ file, at } = {}) {
    this.project.refresh();
    if (file) return { text: this.project.read(file, at) };
    const bad = this.project.problems;
    return { text: `${outline(this.project.bundle)}${bad.length ? `\nunreadable: ${bad.map((p) => `${p.path}: ${p.msg}`).join('; ')}` : ''}` };
  }
  edit({ changes } = {}) {
    let next = null;
    const { files, warnings } = this.project.edit(changes, this.host, (bundle) => { next = this.prove(bundle, changes); });
    let note = '';
    if (this.timeline) {
      const at = this.timeline.tick;
      this.timeline = next?.next || null;
      if (this.timeline) this.save();
      note = !next ? '\nThe game still gets stuck, as it did before this change.' : at ? `\nReplayed the current run (${at} ticks) with it: this moment is ${next.changed ? 'different now' : 'unchanged'}.` : '';
      const bad = this.timeline?.log.filter((l) => l.type === 'error') || [];
      if (bad.length) note += `\n${events(bad)}`;
    }
    return { text: `saved ${files.join(', ')}${note}${warnings.length ? `\n${warnings.map((w) => `warning ${w.path}: ${w.msg}`).join('\n')}` : ''}` };
  }
  /** The current run, replayed with changed files, once they are known to give a game that starts. */
  prove(bundle, changes) { return proveChanges(this.project, bundle, changes.map((c) => c.file), this.host, (b) => this.timeline?.rebuild(b)); }

  play({ input = '', until, restart, scene, seed, saved } = {}) {
    let note = this.sync();
    if (scene && !this.project.bundle.scenes[scene]) throw new RunbackError(`no scene called "${scene}": ${hint(scene, Object.keys(this.project.bundle.scenes))}`);
    if (saved !== undefined && (!saved || typeof saved !== 'object' || Array.isArray(saved))) throw new RunbackError('saved is what w.saved holds at the start, such as {"level": 3}');
    if (restart || scene || seed !== undefined || saved) {
      const old = this.timeline;
      this.timeline = new Timeline(this.project.ready, { scene: scene || old.scene, seed: seed ?? old.seed, saved: saved || old.saved, host: this.host });
      this.timeline.branches = old.branches;
      this.timeline.runs = old.runs;
    }
    const t = this.timeline, before = t.kept;
    let r;
    try { r = t.play(input, { until }); } finally { this.save(); }
    if (t.kept !== before) note += `(the ticks after ${r.from} were kept as branch "${t.kept}")\n`;
    const why = { win: 'the game was won', lose: 'the game was lost', error: 'a script failed', until: 'the until condition was met' }[r.stopped], log = events(t.log.filter((l) => l.tick >= r.from));
    const missed = until !== undefined && r.stopped !== 'until' ? `; until never became true: ${until}` : '';
    return { text: `${note}played ${r.ran} ticks${why ? `, stopped: ${why}` : ''}${missed}\n${log ? `${log}\n` : ''}${observe(t.sim)}` };
  }

  look({ view, size = DEFAULT_SIZE, labels = false, map = false, player = 1, lang } = {}) {
    const note = this.sync(), sim = this.timeline.sim, langs = Object.keys(sim.bundle.texts || {});
    if (lang && !langs.includes(lang)) throw new RunbackError(`there is no texts/${lang}.json: ${hint(lang, langs)}`);
    if (typeof view === 'string' && !VIEWS.includes(view)) throw new RunbackError(`no view "${view}": ${hint(view, VIEWS)}, or {pos, look}`);
    if (map) {
      if (view && !['top', 'front', 'side'].includes(view)) throw new RunbackError('a text map needs view top, front or side');
      return { text: note + ascii(sim, { view }) };
    }
    const [w, h] = size.map(Math.round);
    if (!(w >= 16 && h >= 16 && w * h <= MAX_PIXELS)) throw new RunbackError('size must be between [16, 16] and 1920x1080 pixels in total');
    const f = buildFrame(sim.world, { view, size: sim.bundle.config.size || [960, 540], player, lang }), g = view && view !== 'camera' ? buildFrame(sim.world, { view, size: [w, h], lang }) : f;
    const fit = g === f ? fitTo(f.size, w, h) : [w, h], img = this.timeline.guard(() => renderSoft(sim.bundle, g, { width: fit[0], height: fit[1], ss: w * h > 640 * 480 ? 1 : 2 }), 0, PICTURE_MS), seen = visible(sim, img);
    if (labels) annotate(img, seen.boxes);
    return { text: `${note}${sim.world.scene} tick ${sim.tick}, ${typeof view === 'string' ? view : view ? 'custom' : 'camera'} view, ${fit[0]}x${fit[1]}\n${seen.text}${written(g.ui)}`, png: encodePng(img) };
  }
  inspect({ what = [] } = {}) {
    const note = this.sync(), { sim } = this.timeline, list = [].concat(what), keep = sim.snapshot();
    if (!list.length) return { text: note + observe(sim, { max: 60 }) };
    const show = (x) => {
      const e = sim.world.get(x);
      if (e) return inspect(sim, e);
      try { return `${x} = ${brief(this.timeline.guard(() => sim.eval(x)), 1500)}`; } catch (err) {
        if (/^[\w/-]+$/.test(x)) throw new RunbackError(`no entity "${x}": ${hint(x, sim.world.list.map((y) => y.name))}`);
        throw err;
      } finally { sim.restore(keep); }
    };
    return { text: note + list.map(show).join('\n\n') };
  }

  /** Move through time: to a tick, by an amount, to a named branch, or just list what there is. */
  runback({ to, branch, save } = {}) {
    let note = this.sync();
    const t = this.timeline;
    if (save) { t.save(save); note += `saved this run as "${save}"\n`; }
    if (branch) t.switchTo(branch);
    if (to !== undefined) t.seek(this.tickOf(to));
    this.save();
    const list = [...t.branches].map(([k, b]) => `${k} (${b.scene}, ${b.inputs.length} ticks)`);
    return { text: `${note}at tick ${t.tick} of ${t.end}${t.tick < t.end ? ' (playing from here starts a new branch and keeps the old one)' : ''}${list.length ? `\nbranches: ${list.join(', ')}` : ''}\n${observe(t.sim)}` };
  }
  tickOf(to) {
    const t = this.timeline, s = String(to), k = s === 'start' ? 0 : s === 'end' ? t.end : /^[-+]/.test(s) ? Math.max(0, t.tick + Number(s)) : Number(s);
    if (!Number.isInteger(k)) throw new RunbackError('to must be a tick number, "start", "end", or a step back such as "-60"');
    return k;
  }
  whatif({ inputs = [], until, watch = [], tail = 0 } = {}) {
    const note = this.sync(), t = this.timeline;
    if (!inputs.length) throw new RunbackError('inputs must list the plans to compare, such as ["right:60", "right+jump:10 right:50"]');
    const end = (sim) => {
      const h = findHero(sim.world);
      return `${h ? `${h.name} ${vec(h.worldPos, sim.world.flat)}${stance(h) && ` ${stance(h)}`}` : 'no player'}${Object.keys(sim.world.vars).length ? `  vars ${brief(sim.world.vars)}` : ''}`;
    };
    const out = t.whatif(inputs, { until, watch: [].concat(watch), tail, end });
    return { text: `${note}from tick ${t.tick} (nothing below has happened yet)\n${out.map((r, i) => `${i + 1}. ${r.plan}\n   ${r.ticks} ticks${r.stopped ? `, ${r.stopped}` : ''}: ${r.end}${[].concat(watch).map((w, k) => `\n   ${w} = ${brief(r.watch[k])}`).join('')}${r.events.length ? `\n   ${events(r.events, 6).replaceAll('\n', '\n   ')}` : ''}`).join('\n')}` };
  }
  profile({ input } = {}) {
    const note = this.sync(), t = this.timeline;
    return { text: note + profileText(profile(t, { input }), t.sim.bundle.config) };
  }
  explore({ goal, avoid, actions, cell, grid, seconds = 30, save } = {}) {
    const note = this.sync();
    if (save) parseFile(`tests/${save}.json`); // a bad name should not cost a finished search
    if (!goal && !Object.values(this.project.bundle.scripts).some((s) => /\bwin\b/.test(s))) throw new RunbackError('no script calls w.win(), so nothing counts as winning yet. Call it when the player succeeds, or give a goal such as "w.get(\'hero\').pos[0] > 10"');
    const t = this.timeline, ms = Math.max(1, Math.min(300, seconds)) * 1000, from = t.tick, hero = findHero(t.sim.world);
    const r = this.host.guard(() => explore(t.sim, { goal, avoid, actions, cell, grid, ms }), ms * 2 + 5000);
    const bugs = r.errors.length ? `\nscripts failed along the way:\n${r.errors.slice(0, 5).map((e) => `  ${e.text}\n    reproduce: ${e.plan}`).join('\n')}` : '', stats = `${r.cells} situations, ${r.ticks} ticks in ${n(r.ms / 1000)}s`;
    if (r.found) {
      const fps = t.sim.bundle.config.fps || 60;
      let saved = '';
      if (save) {
        const all = formatPlan([...t.inputs.slice(0, from).map((f) => [f, 1]), ...(r.steps || [])], t.sim.bundle.config);
        this.project.edit([{ file: `tests/${save}.json`, json: { ...startOf(t), steps: [{ play: all, expect: [goal || "w.outcome === 'win'"] }] } }], this.host);
        t.sim.bundle.tests[save] = this.project.bundle.tests[save];
        saved = `\nsaved as tests/${save}.json`;
      }
      return { text: `${note}found a way (${n(r.length / fps)}s of play, verified by replaying it) after ${stats}\nplay: ${r.plan || '(already true)'}${saved}${bugs}` };
    }
    const where = hero && r.spots.length > 1 ? `\nplaces reached (+):\n${ascii(t.sim, { marks: r.spots })}` : '', deaths = r.deaths.filter(Boolean);
    const died = deaths.length ? `\nended badly ${deaths.length} times, mostly around ${common(deaths, t.sim.world.flat)}` : '';
    const got = r.stages.length > 1 ? `\nstages reached:\n${r.stages.slice(-8).map((s) => `  ${s.name} (${s.cells} places)`).join('\n')}` : '';
    return { text: `${note}no way found: ${stats}. That isn't proof there is none; try more seconds, a goal part of the way there, or different actions.${died}${got}${where}${bugs}` };
  }

  check({ test } = {}) {
    this.project.refresh();
    if (test) {
      if (!this.project.ready.tests[test]) throw new RunbackError(`no test "${test}": ${hint(test, Object.keys(this.project.bundle.tests))}`);
      const r = runTest(this.project.bundle, test, this.host);
      return { ok: r.ok, text: testLine(r) };
    }
    if (this.project.problems.length) return { ok: false, text: `FAIL\n${this.project.problems.map((e) => `error ${e.path}: ${e.msg}`).join('\n')}` };
    const r = checkAll(this.project.bundle, { host: this.host });
    return { ok: r.ok, text: [r.ok ? 'PASS' : 'FAIL', ...r.errors.map((e) => `error ${e.path}: ${e.msg}`), ...[...this.project.stray, ...r.warnings].map((e) => `warning ${e.path}: ${e.msg}`), ...r.tests.map(testLine), ...r.notes].join('\n') };
  }
}
const testLine = (r) => `test ${r.name}: ${r.ok ? 'pass' : `FAIL\n  ${r.fails.join('\n  ')}`}`;
const fitTo = ([a, b], w, h) => { const k = Math.min(w / a, h / b); return [Math.max(16, Math.round(a * k)), Math.max(16, Math.round(b * k))]; };
/** The densest 2-unit square among some points. */
function common(points, flat) {
  const by = new Map();
  for (const p of points) { const k = p.map((x) => Math.round(x / 2)).join(); by.set(k, [...(by.get(k) || []), p]); }
  const best = [...by.values()].sort((a, b) => b.length - a.length)[0];
  return `${vec([0, 1, 2].map((i) => best.reduce((s, p) => s + p[i], 0) / best.length), flat)} (${best.length} times)`;
}
