import { v, quat, clamp, damp, hash01, EASE } from '../core/math.js';
import { compileExpr } from '../core/script.js';
import { suggest } from '../core/schema.js';
import { UNSAFE_KEYS } from '../core/state.js';
import { RunbackError } from '../core/world.js';
import { kindOf } from '../physics/physics.js';
import { clipOf, mix, sample, wrap } from './clips.js';

/** Moving platforms, spinners, and kinematic bodies that were given a velocity. */
export function runMovers(w, dt) {
  for (const e of w.list) {
    if (e.body && kindOf(e) === 'kinematic') coast(e, dt);
    const m = e.mover;
    if (!m) continue;
    if (m.spin[0] || m.spin[1] || m.spin[2]) e.q = quat.norm(quat.mul(e.q, quat.euler(v.scale(m.spin, dt))));
    if (m.path.length < 2) continue;
    const s = (e._.mv ??= { at: [...e.pos], i: 0, dir: 1, hold: 0 });
    if (s.done) continue;
    if (s.hold > 0) { s.hold -= dt; continue; }
    let left = m.speed * dt;
    for (let guard = 0; left > 1e-9 && guard < 8; guard++) {
      const next = s.i + s.dir, to = v.add(s.at, m.path[(next + m.path.length) % m.path.length]), d = v.dist(e.pos, to);
      if (d > left) { e.pos = v.add(e.pos, v.scale(v.sub(to, e.pos), left / d)); break; }
      e.pos = to; left -= d; s.i = (next + m.path.length) % m.path.length;
      const end = s.dir > 0 ? s.i === m.path.length - 1 : s.i === 0;
      if (end && m.mode === 'once') { s.done = true; break; }
      if (end && m.mode === 'pingpong') s.dir *= -1;
      if (m.wait) { s.hold = m.wait; break; }
    }
  }
}

function coast(e, dt) {
  const { vel, spin } = e.body, turn = v.len(spin);
  if (vel[0] || vel[1] || vel[2]) e.pos = v.add(e.pos, v.scale(vel, dt));
  if (turn) e.q = quat.norm(quat.mul(quat.axis(v.scale(spin, 1 / turn), turn * dt), e.q));
}

/** Tweens, lifetimes and timers. */
export function runClocks(w, dt) {
  for (const e of w.list) if (e.life && e.alive) { e._.age = (e._.age || 0) + dt; if (e._.age >= e.life.seconds - 1e-9) w.destroy(e); }
  if (w.timers.length) {
    const due = w.timers.filter((t) => t.at <= w.clock);
    if (due.length) { w.timers = w.timers.filter((t) => t.at > w.clock); for (const t of due) w.queue.push({ name: t.name, data: t.data, to: t.to }); }
  }
  if (!w.tweens.length) return;
  w.tweens = w.tweens.filter((t) => {
    const e = w.byId.get(t.id);
    if (!e?.alive) return false;
    const k = clamp((w.clock - t.t0) / Math.max(1, t.n)), f = EASE[t.ease](k);
    try { setPath(e, t.path, mix(t.from, t.to, f)); } catch (err) {
      w.log.push({ type: 'error', text: `the tween of "${t.path}" on ${e.name} stopped: ${err.message}`, entity: e.name });
      return false;
    }
    if (k >= 1 && t.then) w.queue.push({ name: t.then, data: null, to: t.id });
    return k < 1;
  });
}
/** Split a path such as "sprite.opacity"; paths come from files, so they may not lead into JavaScript itself. */
export function pathKeys(path) {
  const keys = String(path).split('.'), bad = keys.find((k) => UNSAFE_KEYS.has(k));
  if (bad) throw new RunbackError(`"${bad}" can't be used in a path`);
  return keys;
}
export function getPath(e, path) { return pathKeys(path).reduce((o, k) => (o === undefined || o === null ? undefined : o[k]), e); }
export function setPath(e, path, value) {
  const keys = pathKeys(path), last = keys.pop(), o = keys.reduce((x, k) => x?.[k], e);
  if (!o) throw new RunbackError(`${e.name} has nothing at "${path}"`);
  o[last] = Array.isArray(value) ? [...value] : value;
}
export function startTween(w, e, path, to, seconds, ease = 'inOut', then = '') {
  const from = getPath(e, path);
  if (from === undefined) throw new RunbackError(`can't tween "${path}" on ${e.name}: it has no such value`);
  if (typeof from !== 'number' && !(Array.isArray(from) && from.every(Number.isFinite))) throw new RunbackError(`can't tween "${path}": only numbers and vectors`);
  if (!EASE[ease]) throw new RunbackError(`no easing "${ease}": did you mean "${suggest(ease, Object.keys(EASE)) || 'inOut'}"?`);
  const goal = Array.isArray(from) ? (Array.isArray(to) ? from.map((x, i) => to[i] ?? x) : from.map(() => to)) : to;
  w.tweens = [...w.tweens.filter((t) => t.id !== e.id || t.path !== path), { id: e.id, path, from: structuredClone(from), to: goal, t0: w.clock, n: Math.max(1, Math.round(seconds / w.dt)), ease, then }];
}

// --- animation --------------------------------------------------------------
const ruleCache = new Map();
/** What animator conditions can read. */
export const RULE_PARAMS = ['speed', 'vy', 'grounded', 'swimming', 'state', 'vars', 'self'];
export const RULE_HELP = `Rules can use ${RULE_PARAMS.join(', ')}`;
/** Exported games carry their conditions precompiled, so they never need eval. */
export const presetRules = (fns) => { for (const [src, fn] of Object.entries(fns)) ruleCache.set(src, fn); };
/** Clips: {length, loop, tracks: {"arm.rot": [[time, value, ease?], ...]}}. "" or "self" targets the entity itself. */
export function runAnimators(w, dt) {
  for (const e of w.list) {
    const a = e.animator;
    if (!a) continue;
    const s = (e._.an ??= { clip: '', t: 0, prev: '', pt: 0, fade: 1 });
    if (a.rules.length) choose(w, e, a, s);
    if (s.clip !== a.play) { Object.assign(s, { prev: s.clip, pt: s.t, clip: a.play, t: 0, fade: s.clip && a.fade ? 0 : 1 }); }
    if (a.over || s.over) runOver(w, e, a, s, dt);
    const clip = clipOf(w.bundle, a.play);
    if (!clip) continue;
    announce(w, e, clip, s.t, s.t += dt * a.speed);
    s.pt += dt * a.speed;
    s.fade = Math.min(1, s.fade + (a.fade ? dt / a.fade : 1));
    const from = s.fade < 1 ? clipOf(w.bundle, s.prev) : null;
    for (const [path, keys] of Object.entries(clip.tracks)) {
      if (path.startsWith('bone:')) continue; // worked out when the skeleton is needed
      try { pose(w, e, path, keys, clip, from, s); } catch (err) {
        once(w, e, s, 'lost', `clips/${a.play}.json moves "${path}", but ${err.message}`);
      }
    }
  }
}
/** The clip on top fades in, plays, and lets go by itself when it doesn't loop. */
function runOver(w, e, a, s, dt) {
  if (s.over !== a.over) Object.assign(s, { over: a.over, ot: 0, ow: a.fade ? 0 : 1 });
  const clip = a.over && clipOf(w.bundle, a.over);
  if (!clip) { s.over = ''; return; }
  announce(w, e, clip, s.ot, s.ot += dt * a.speed);
  const left = clip.loop === false ? (clip.length || 1) - s.ot : Infinity, k = a.fade ? dt * a.speed / Math.min(a.fade, (clip.length || 1) / 4) : 1;
  s.ow = clamp(left < Math.min(a.fade, (clip.length || 1) / 4) ? s.ow - k : s.ow + k);
  if (left <= 1e-9) { a.over = ''; s.over = ''; }
}
/** Send a clip's events whose moment lies between two times. */
function announce(w, e, clip, t0, t1) {
  if (!clip.events || t1 <= t0) return;
  const l = clip.length || 1, loops = clip.loop !== false;
  for (const [at, name, data = null] of clip.events) {
    const times = loops ? Math.ceil((t1 - at) / l) - Math.ceil((t0 - at) / l) : at >= t0 && at < t1 ? 1 : 0;
    if (times > 0) w.queue.push({ name, data, to: e.id });
  }
}
/** Report a problem that would repeat every tick a single time. */
function once(w, e, s, flag, text) {
  if (s[flag]) return;
  s[flag] = 1;
  w.log.push({ type: 'error', text, entity: e.name });
}
/** Pick the clip of the first rule that holds. */
function choose(w, e, a, s) {
  const vel = e.vel, ctx = [Math.sqrt(vel[0] ** 2 + (w.flat ? 0 : vel[2] ** 2)), vel[1], e.grounded, e.swimming, e.state, w.vars, e];
  const hit = a.rules.find((r) => {
    try { return rule(r.when)(...ctx); } catch (err) {
      once(w, e, s, 'bad', `${e.name}'s animator rule "${r.when}" failed: ${err.message}. ${RULE_HELP}`);
      return false;
    }
  });
  if (hit) a.play = hit.play;
}
/** Set one animated property for this moment, blending from the previous clip while it fades out. */
function pose(w, e, path, keys, clip, from, s) {
  const t = target(w, e, path);
  if (!t) throw new RunbackError(`${e.name} has no child called "${path.split('.')[0]}"`);
  const whole = WHOLE.test(path), hold = { hold: whole }, val = sample(keys, wrap(s.t, clip), hold);
  apply(t.e, t.prop, from?.tracks[path] && !whole ? mix(sample(from.tracks[path], wrap(s.pt, from), hold), val, s.fade) : val);
}
function rule(src) {
  if (!ruleCache.has(src)) ruleCache.set(src, compileExpr(src, {}, RULE_PARAMS));
  return ruleCache.get(src);
}
function target(w, e, path) {
  const i = path.indexOf('.'), who = path.slice(0, i), prop = path.slice(i + 1), x = !who || who === 'self' ? e : w.get(`${e.name}/${who}`);
  return x ? { e: x, prop } : null;
}
/** Values that only make sense whole are held, never blended. */
const WHOLE = /\b(frame|layer|order)$/;
function apply(e, prop, val) { if (prop === 'rot') e.rot = val; else setPath(e, prop, val); }

// --- camera -------------------------------------------------------------------
export function runCamera(w, dt) {
  for (const e of w.list) {
    const c = e.camera;
    if (!c) continue;
    if (c.shake > 0) c.shake = c.shake < 0.002 ? 0 : c.shake * (1 - damp(6, dt));
    const t = c.follow ? w.get(c.follow, e) : null;
    if (t) {
      const p = t.worldPos, k = c.smooth && e._.seen ? damp(c.smooth, dt) : 1;
      const goal = w.flat ? clampView([p[0] + c.offset[0], p[1] + c.offset[1], e.pos[2] || 10], c.bounds) : v.add(p, c.behind ? quat.rotate(heading(t), chase(c)) : chase(c));
      e.pos = v.lerp(e.pos, goal, k);
      e._.seen = 1;
    }
    if (w.flat) continue;
    const look = Array.isArray(c.look) ? c.look : c.look ? w.get(c.look, e)?.worldPos : t ? t.worldPos : null;
    if (!look) continue;
    if (t && c.behind && !c.look) e.lookAt(v.add(look, [0, 1, 0]));
    else if (t && !c.look) { // aim along the offset, so smoothing never makes the view wobble
      const d = v.sub(e.pos, v.add(v.sub(e.pos, chase(c)), [0, 0.6, 0]));
      e.q = quat.look(d);
    } else e.lookAt(look);
  }
}
const CHASE = [0, 5, 9];
/** Turned to look the way something faces, but level. */
const heading = (t) => { const f = t.forward; return Math.abs(f[0]) + Math.abs(f[2]) > 1e-6 ? quat.look(v.norm([-f[0], 0, -f[2]])) : [0, 0, 0, 1]; };
const chase = (c) => (c.offset[0] || c.offset[1] || c.offset[2] ? c.offset : CHASE);
const clampView = (p, b) => (b?.length === 4 ? [clamp(p[0], b[0], b[2]), clamp(p[1], b[1], b[3]), p[2]] : p);

/** Offset of the shaken camera; derived from the tick, so replays shake identically. */
export function shakeOffset(w, c) {
  if (!c.shake) return [0, 0, 0];
  return [(hash01(w.clock, 7) * 2 - 1) * c.shake, (hash01(w.clock, 8) * 2 - 1) * c.shake, 0];
}
