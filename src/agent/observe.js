import { COMPONENT_NAMES, steered } from '../core/components.js';
import { v, mat4 } from '../core/math.js';
import { buildFrame } from '../render/frame.js';
import { entityBounds } from '../render/camera.js';
import { renderSoft } from '../render/soft.js';
import { PRESSABLE, letters, optionsOf, reach, setting, shown, writePress } from '../core/controls.js';

/** This many buttons and controls are listed. */
const MOST_OFFERS = 12;

export const n = (x) => (typeof x !== 'number' ? String(x) : Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100).replace(/^-0$/, '0'));
export const vec = (a, flat) => `[${(flat ? a.slice(0, 2) : a).map(n).join(', ')}]`;
/** Compact one-line rendering of any value, rounded, with entities shown by name. */
export function brief(x, max = 160) {
  const go = (y, d) => {
    if (typeof y === 'number') return n(y);
    if (typeof y === 'string') return JSON.stringify(y);
    if (y === null || typeof y !== 'object') return String(y);
    if (y.name && y.scripts) return `<${y.name}>`;
    if (d > 3) return '...';
    if (Array.isArray(y)) return `[${y.slice(0, 12).map((z) => go(z, d + 1)).join(', ')}${y.length > 12 ? `, +${y.length - 12}` : ''}]`;
    return `{${Object.entries(y).slice(0, 16).map(([k, z]) => `${k}: ${go(z, d + 1)}`).join(', ')}}`;
  };
  const s = go(x, 0);
  return s.length > max ? `${s.slice(0, max - 3)}...` : s;
}

/** The entity the game is about: input-driven, or named/tagged player. */
export function findHero(world) {
  const live = world.list.filter((e) => e.alive);
  const followed = live.find((e) => e.camera?.follow)?.camera.follow;
  return live.find(steered) || live.find((e) => e.is('player') || e.is('hero')) || (followed ? world.get(followed) : null);
}
/** How a character or a car stands, in words. */
export function stance(e) {
  if (e.character) return e.swimming ? 'swimming' : e.grounded ? 'grounded' : 'airborne';
  if (!e.car) return '';
  const wheels = e.children.filter((k) => k.wheel);
  return `${wheels.filter((k) => k.grounded).length} of ${wheels.length} wheels down`;
}
const active = (e) => e.scripts.length || e.character || e.nav || e.mover || (e.body && Object.hasOwn(e.body, 'kind') ? e.body.kind !== 'static' : e.body);

function line(world, e, wide) {
  const p = [`${e.name.padEnd(wide)} ${vec(e.worldPos, world.flat)}`], vel = e.vel;
  if (v.len(vel) > 0.01) p.push(`vel ${vec(vel, world.flat)}`);
  if (stance(e)) p.push(stance(e));
  if (e.nav?.target && e._.path?.stuck) p.push('NO PATH to target');
  if (Object.keys(e.state).length) p.push(`state ${brief(e.state, 120)}`);
  return p.join('  ');
}
/** The areas around the players, of how many. */
function areasHere({ areas: { here, plan } }) {
  if (!here.length) return `none of ${plan.length}`;
  return `${here.slice(0, 12).join(', ')}${here.length > 12 ? ', ...' : ''} (${here.length} of ${plan.length})`;
}
/** What an agent needs to know about this moment, in as few tokens as possible. */
export function observe(sim, { max = 14 } = {}) {
  const w = sim.world, hero = findHero(w), out = [`${w.scene} tick ${w.tick} (${n(w.time)}s)${w.paused ? '  PAUSED' : ''}${w.speed !== 1 ? `  SPEED ${w.speed}` : ''}${w.outcome ? `  OUTCOME ${w.outcome.result}${w.outcome.message ? `: ${w.outcome.message}` : ''}` : ''}`];
  if (sim.many) out.push(`players here: ${w.players.join(', ') || 'none'}`);
  if (Object.keys(w.vars).length) out.push(`vars ${brief(w.vars, 300)}`);
  if (sim.areas.plan.length) out.push(`areas here: ${areasHere(sim)}`);
  const all = w.list.filter((e) => e.alive), list = all.filter((e) => active(e) && !e.up), at = hero?.worldPos || [0, 0, 0];
  list.sort((a, b) => (b === hero) - (a === hero) || v.dist(a.worldPos, at) - v.dist(b.worldPos, at) || a.id - b.id);
  const shown = [], perKind = new Map();
  for (const e of list) {
    const k = e.from || e.name, c = (perKind.get(k) || 0) + 1;
    perKind.set(k, c);
    if (shown.length < max && c <= 4) shown.push(e);
  }
  const wide = Math.min(24, Math.max(4, ...shown.map((e) => e.name.length)));
  out.push(...shown.map((e) => line(w, e, wide)));
  const more = [...perKind].map(([k, c]) => [k, c - shown.filter((e) => (e.from || e.name) === k).length]).filter(([, c]) => c > 0);
  if (more.length) out.push(`also: ${more.slice(0, 10).map(([k, c]) => (c > 1 ? `${k} x${c}` : k)).join(', ')}${more.length > 10 ? ', ...' : ''}`);
  const rest = all.length - list.length, press = offers(w);
  if (press) out.push(press);
  if (rest) out.push(`${rest} passive (scenery, lights, camera, ui, children)`);
  return out.join('\n');
}

/** How each button and control on the screen is pressed, with what it is set to and what else it takes. */
function offers(w) {
  const takes = ({ ui: u }) => { const { min, max } = u.kind === 'slider' ? reach(w, u) : {}; return { slider: ` ${n(min)} to ${n(max)}`, choice: ` of ${optionsOf(u).join(', ')}`, field: ` up to ${letters(u)} letters` }[u.kind] || ''; };
  const all = w.list.filter((e) => e.alive && PRESSABLE.includes(e.ui?.kind) && shown(e)).map((e) => (e.ui.kind === 'button' ? `press(${e.name})` : `press(${writePress(e.name, setting(w, e.ui))})${takes(e)}`));
  return all.length ? `can press: ${all.slice(0, MOST_OFFERS).join(' | ')}${all.length > MOST_OFFERS ? ` | +${all.length - MOST_OFFERS} more` : ''}` : '';
}
/** Everything about one entity, leaving out defaults. */
export function inspect(sim, e) {
  const out = [`${e.name}  id ${e.id}${e.from ? `  prefab ${e.from}` : ''}${e.tags.length ? `  tags ${e.tags.join(', ')}` : ''}${e.up ? `  parent ${e.parent?.name}` : ''}${e.area ? `  area ${e.area}` : ''}`, `pos ${vec(e.pos)}  rot ${vec(e.rot)}  scale ${vec(e.scale)}${e.parent ? `  worldPos ${vec(e.worldPos)}` : ''}`];
  for (const c of COMPONENT_NAMES) if (e[c]) out.push(`${c} ${brief(Object.fromEntries(Object.entries(e[c]).filter(([, x]) => !(Array.isArray(x) && (!x.length || x.every((y) => y === 0))))), 400)}`);
  if (e.scripts.length) out.push(`script ${e.scripts.join(', ')}  props ${brief(e.props)}  state ${brief(e.state, 400)}`);
  const touching = [...sim.world.pairs.values()].filter((p) => (p.a === e.id || p.b === e.id) && (p.on || p.trig)).map((p) => sim.world.get(p.a === e.id ? p.b : p.a)?.name).filter(Boolean);
  if (touching.length) out.push(`touching ${touching.join(', ')}`);
  if (e.children.length) out.push(`children ${e.children.map((c) => c.name).join(', ')}`);
  return out.join('\n');
}

/** Fold a log into readable lines; repeats collapse, routine floor contact is left out. */
export function events(log, max = 30) {
  const rows = [], floor = new Set();
  for (const l of log) {
    if (l.type === 'hit' && (l.speed ?? 0) < 1.5 && !rows.some((r) => r.text === l.text)) { if (floor.has(l.text)) continue; floor.add(l.text); }
    if (l.type === 'exit') continue;
    const last = rows.find((r) => r.type === l.type && r.text === l.text && (l.type === 'error' || l.tick - r.to < 120));
    if (last) { last.count++; last.to = l.tick; } else rows.push({ ...l, count: 1, to: l.tick });
  }
  const errors = rows.filter((r) => r.type === 'error'), rest = rows.filter((r) => r.type !== 'error'), keep = rest.length > max ? [...rest.slice(0, max / 2), null, ...rest.slice(-max / 2)] : rest;
  const text = (r) => (r ? `t${r.tick} ${r.type} ${r.type === 'hit' || r.type === 'enter' ? r.text.replace(' ', ' <> ') : r.text}${r.type === 'hit' && r.speed > 1.5 ? ` at ${n(r.speed)}` : ''}${r.count > 1 ? ` (x${r.count}, last t${r.to})` : ''}` : `... ${rest.length - max} more ...`);
  return [...errors.map((r) => `t${r.tick} ERROR ${r.text}${r.count > 1 ? ` (x${r.count})` : ''}`), ...keep.map(text)].join('\n');
}

/** Which entities the picture shows, how big, and where. Children count toward their root. */
export function visible(sim, img, max = 16) {
  const w = sim.world, seen = new Map(), total = img.w * img.h;
  for (let y = 0, i = 0; y < img.h; y++) for (let x = 0; x < img.w; x++, i++) {
    const id = img.ids[i];
    if (!id) continue;
    let s = seen.get(id);
    if (!s) seen.set(id, s = { c: 0, x0: x, x1: x, y0: y, y1: y });
    s.c++; if (x < s.x0) s.x0 = x; if (x > s.x1) s.x1 = x; if (y > s.y1) s.y1 = y;
  }
  const by = new Map();
  for (const [id, s] of seen) {
    const e = w.byId.get(id)?.root;
    if (!e) continue;
    const o = by.get(e.name);
    by.set(e.name, o ? { c: o.c + s.c, x0: Math.min(o.x0, s.x0), x1: Math.max(o.x1, s.x1), y0: Math.min(o.y0, s.y0), y1: Math.max(o.y1, s.y1) } : s);
  }
  const rows = [...by].sort((a, b) => b[1].c - a[1].c), text = rows.slice(0, max).map(([k, s]) => `${k} ${n(s.c / total * 100)}% x${s.x0}-${s.x1} y${s.y0}-${s.y1}`);
  return { names: rows.map((r) => r[0]), boxes: by, text: text.length ? `visible: ${text.join(' | ')}${rows.length > max ? ` | +${rows.length - max} more` : ''}` : 'visible: nothing (the view is empty)' };
}

/** A text map from an orthographic render: cheap spatial awareness without an image. */
export function ascii(sim, { view, cols = 64, marks = null } = {}) {
  const w = sim.world, kind = view || (w.flat ? 'front' : 'top'), hero = findHero(w);
  const probe = buildFrame(w, { view: kind, size: [160, 90], ui: false }), { cam } = probe, halfH = cam.ortho, halfW = halfH * probe.aspect;
  const rows = Math.max(8, Math.round(cols * halfH / halfW / 2)), f = buildFrame(w, { view: { ...cam, pos: cam.p, ortho: halfW * rows * 2 / cols }, size: [cols, rows * 2], ui: false });
  f.cam.q = cam.q; Object.assign(f, gridView(cam, cols, rows, halfW));
  const img = renderSoft(sim.bundle, f, { width: cols, height: rows, idsOnly: true }), used = new Map(), legend = [];
  const glyph = (e) => {
    const k = e.from || (e.name.replace(/[_\d]+$/, '') || e.name);
    if (used.has(k)) return used.get(k);
    const fixed = e === hero ? '@' : e.tilemap || (e.body && e.body.kind === 'static' && !e.body.trigger && !e.scripts.length) ? (bigFloor(w, e, kind) ? '.' : '#') : null, taken = new Set(used.values());
    const g = fixed || [...k, ...k.toUpperCase(), ...'0123456789*%&$'].find((c) => /[A-Za-z0-9*%&$]/.test(c) && !taken.has(c)) || '?';
    used.set(k, g); legend.push(`${g} ${k}`);
    return g;
  };
  const cover = new Map();
  for (const id of img.ids) cover.set(id, (cover.get(id) || 0) + 1);
  const backdrop = (e) => cover.get(e.id) > cols * rows * 0.3 && !e.body && !e.tilemap; // scenery behind everything would hide the map
  const grid = Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => {
    const e = w.byId.get(img.ids[y * cols + x])?.root;
    return e && !backdrop(e) ? glyph(e) : ' ';
  }));
  const put = (p, c, soft) => {
    const q = [f.vp[0] * p[0] + f.vp[4] * p[1] + f.vp[8] * p[2] + f.vp[12], f.vp[1] * p[0] + f.vp[5] * p[1] + f.vp[9] * p[2] + f.vp[13]], x = Math.floor((q[0] + 1) / 2 * cols), y = Math.floor((1 - q[1]) / 2 * rows);
    if (grid[y]?.[x] !== undefined && (!soft || ' .'.includes(grid[y][x]))) grid[y][x] = c;
  };
  for (const m of marks || []) put(m, '+', true);
  for (const e of w.list) if (e.alive && !e.up && active(e) && (e.mesh || e.sprite || e.character || e.children.length) && e !== hero && !backdrop(e)) put(e.worldPos, glyph(e));
  if (hero) put(hero.worldPos, glyph(hero));
  const per = 2 * halfW / cols, axes = kind === 'top' ? ['x', 'z', cam.p[0], cam.p[2], 1] : kind === 'side' ? ['z', 'y', cam.p[2], cam.p[1], -1] : ['x', 'y', cam.p[0], cam.p[1], -1];
  const x0 = axes[2] - halfW, yAt = (r) => axes[3] - axes[4] * per * (rows - 2 * r);
  let top = 0, bot = grid.length - 1;
  while (top < bot && grid[top].every((c) => c === ' ')) top++;
  while (bot > top && grid[bot].every((c) => c === ' ')) bot--;
  return `${kind} view: ${axes[0]} ${n(x0)} to ${n(axes[2] + halfW)} left to right, ${axes[1]} ${n(yAt(top))} to ${n(yAt(bot + 1))} top to bottom, 1 char = ${n(per)} x ${n(per * 2)}\n${grid.slice(top, bot + 1).map((r) => r.join('').trimEnd()).join('\n')}\n${legend.join('  ')}${marks ? '  + reached' : ''}`;
}
/** Projection for a character grid, whose cells are twice as tall as wide. */
function gridView(cam, cols, rows, hw) {
  const hh = hw * rows * 2 / cols, view = mat4.view(cam.p, cam.q), proj = mat4.ortho(hw, hh, -cam.far, cam.far);
  return { view, proj, vp: mat4.mul(proj, view), eye: cam.p, aspect: hw / hh };
}
function bigFloor(w, e, kind) {
  const b = entityBounds(w, e);
  return kind === 'top' && b && b.hi[1] - b.lo[1] <= 1.2 && Math.min(b.hi[0] - b.lo[0], b.hi[2] - b.lo[2]) > 6;
}
