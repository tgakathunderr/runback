import { Sim } from '../core/sim.js';
import { v, quat } from '../core/math.js';
import { PRIMITIVES } from '../core/components.js';
import { entityBounds, sceneBounds } from '../render/camera.js';
import { eyeRay, toScreen, alongAxis, onPlane, turnOf, snapped, handlesOf, boxLines, boxHit, inPicture, holderOf, localMove, localTurn, tileAt, painted } from './gizmo.js';
import { tidy } from './panel.js';
import { unrelated, orbited, boxedIn, isWhole } from './together.js';

const NS = 'http://www.w3.org/2000/svg', CLICK = 4, STEP_ANGLE = 15, NEAREST = 0.4, SMALL = 0.35, LEAST = 0.05, NO_SIZE = [0, 0, 0];
const svg = (tag, attrs = {}, ...kids) => { const x = document.createElementNS(NS, tag); for (const [k, y] of Object.entries(attrs)) x.setAttribute(k, y); x.append(...kids); return x; };
const cap = (x, a, b) => Math.max(a, Math.min(b, x));
/** The box around boxes. */
const around = (all) => ({ lo: [0, 1, 2].map((k) => Math.min(...all.map((b) => b.lo[k]))), hi: [0, 1, 2].map((k) => Math.max(...all.map((b) => b.hi[k]))) });

/**
 * The hands of the editor: looking around, choosing, and handles for moving,
 * turning and resizing. It draws over the picture and changes the world only
 * for show; what counts is what it reports through `on` when the hand lets go.
 */
export class Hands {
  /** on: {pick(x, y, more), choose(name, more), gather(names), change(moves), paint(rows), rest()}. more adds to what is chosen, moves are {name, list}. marks: false hides the signs for lights, cameras and the like. bench() is the player whose picture this lies on. */
  constructor(layer, bench, on) {
    Object.assign(this, { layer, bench, on, active: false, tool: 'move', step: 0.5, brush: '', target: null, also: [], held: new Set(), drag: null, eye: null });
    layer.addEventListener('pointerdown', (e) => this.down(e)); layer.addEventListener('pointermove', (e) => this.moved(e));
    for (const end of ['pointerup', 'pointercancel']) layer.addEventListener(end, (e) => this.up(e));
    layer.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(1.0015 ** e.deltaY); }, { passive: false });
    layer.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  get world() { return this.bench().sim.world; }
  get frame() { return this.bench().frame; }
  get entity() { const e = this.target && this.world.get(this.target); return e?.alive ? e : null; }
  /** Everything that is chosen; the last one leads. */
  get entities() { return [...this.also.map((n) => this.world.get(n)), this.entity].filter((e) => e?.alive); }
  /** What a hand can move, without things that move along with others anyway. */
  get grips() { return unrelated(this.entities.filter((e) => this.held.has(e.name) && !e.ui)); }
  get lead() { return this.grips.at(-1) || null; }

  /** Begin with what the game's own camera sees, so that the picture doesn't jump. */
  start() { this.active = true; this.layer.removeAttribute('hidden'); this.eye = null; this.look(); }
  stop() { this.active = false; this.drag = null; this.layer.setAttribute('hidden', ''); this.layer.replaceChildren(); this.bench().view = null; this.bench().still = false; }

  // --- looking around ---------------------------------------------------
  look(kind = 'game') {
    const b = this.bench(); b.view = kind === 'game' ? null : kind; b.draw();
    const { cam, flat } = this.frame, ahead = quat.rotate(cam.q, [0, 0, -1]), hit = this.reach(eyeRay(this.frame, 0.5, 0.5)), far = cap(hit ? v.dot(v.sub(hit.point, cam.p), ahead) : 12, 3, 60);
    const target = v.add(cam.p, v.scale(ahead, far));
    this.eye = { flat, target: flat ? [cam.p[0], cam.p[1], 0] : target, back: v.scale(ahead, -1), far, ortho: cam.ortho, fov: cam.fov };
    this.apply();
  }
  apply() {
    const { flat, target, back, far, ortho, fov } = this.eye;
    this.bench().view = flat ? { pos: v.add(target, [0, 0, 50]), ortho } : { pos: v.add(target, v.scale(back, far)), look: target, ortho, fov };
    this.bench().still = false;
  }
  orbit(dx, dy) {
    const { back } = this.eye, yaw = quat.axis([0, 1, 0], -dx * 0.008), side = v.norm(v.cross([0, 1, 0], back)), next = quat.rotate(quat.mul(yaw, quat.axis(v.len(side) ? side : [1, 0, 0], -dy * 0.008)), back);
    this.eye = { ...this.eye, back: Math.abs(next[1]) > 0.995 ? quat.rotate(yaw, back) : v.norm(next) }; this.apply();
  }
  pan(dx, dy) {
    const { height } = this.box(), { cam } = this.frame, { ortho, far, target, fov } = this.eye, k = (ortho > 0 ? 2 * ortho : 2 * far * Math.tan(fov * Math.PI / 360)) / height;
    this.eye = { ...this.eye, target: v.add(target, quat.rotate(cam.q, [-dx * k, dy * k, 0])) }; this.apply();
  }
  zoom(k) { const { far, ortho } = this.eye; this.eye = { ...this.eye, far: cap(far * k, 0.5, 400), ortho: ortho > 0 ? cap(ortho * k, 0.3, 400) : 0 }; this.apply(); }
  /** Bring the chosen thing into the middle, near enough to see it whole. */
  focus() {
    const all = this.entities.filter((e) => !e.ui).map((e) => this.boundsOf(e)); if (!all.length) return;
    const { lo, hi } = around(all), size = Math.max(1, v.dist(lo, hi)), c = v.lerp(lo, hi, 0.5);
    this.eye = { ...this.eye, target: this.eye.flat ? [c[0], c[1], 0] : c, far: size * 2, ortho: this.eye.ortho > 0 ? size : 0 }; this.apply();
  }
  /** Turn to the chosen thing if it is outside the picture. */
  reveal() {
    const e = this.entity, box = e && !e.ui && this.boundsOf(e);
    if (!box || inPicture(this.frame, box)) return;
    const c = v.lerp(box.lo, box.hi, 0.5);
    this.eye = { ...this.eye, target: this.eye.flat ? [c[0], c[1], 0] : c }; this.apply();
  }
  /** The first thing a ray meets, by the boxes around things. */
  reach(ray) {
    let best = null;
    for (const e of this.world.list) {
      const b = e.alive && !this.world.flat && entityBounds(this.world, e), hit = b && boxHit(ray, b);
      if (hit && (!best || hit.t < best.t)) best = { ...hit, point: v.add(ray.from, v.scale(ray.dir, hit.t)) };
    }
    return best;
  }
  /** A place in the middle of the picture for something new that is `rise` high above its foot. */
  spot(rise) {
    const snap = (p) => p.map((x) => snapped(x, this.step));
    if (this.world.flat) return snap([this.eye.target[0], this.eye.target[1], 0]);
    const ray = eyeRay(this.frame, 0.5, 0.5), hit = this.reach(ray), floor = hit ? null : onPlane(ray, NO_SIZE, [0, 1, 0]), p = hit?.point || (floor && v.dist(floor, ray.from) < 80 ? floor : this.eye.target);
    const [x, , z] = snap(hit && hit.axis !== 1 ? v.add(p, v.scale([hit.axis === 0 ? hit.side : 0, 0, hit.axis === 2 ? hit.side : 0], 1)) : p);
    return [x, Math.round((p[1] + rise) * 1000) / 1000, z];
  }

  // --- drawing over the picture -------------------------------------------
  box() { return this.layer.getBoundingClientRect(); }
  at(e) { const r = this.box(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; }
  boundsOf(e) {
    const own = [e, ...this.below(e)].map((x) => entityBounds(this.world, x) || this.solid(x)).filter(Boolean), p = e.worldPos;
    if (!own.length) return { lo: v.sub(p, [SMALL, SMALL, SMALL]), hi: v.add(p, [SMALL, SMALL, SMALL]) };
    return around(own);
  }
  below(e) { return e.children.flatMap((c) => [c, ...this.below(c)]); }
  /** Zones are invisible in the game, but have a size. */
  solid(e) {
    const s = [e.body?.size, e.zone?.size].find((x) => x?.some((y) => y > 0)), p = e.worldPos;
    if (!s) return null;
    const half = v.scale(v.mul(s, this.world.xform(e).s), 0.5), c = e.body ? v.add(p, e.body.offset) : p;
    return { lo: v.sub(c, half), hi: v.add(c, half) };
  }
  /** Which things have nothing to click on in the picture, and what kind they are. */
  unseen(e) { return e.mesh || e.sprite || e.tilemap || e.ui ? '' : e.light ? 'light' : e.camera ? 'camera' : e.sound ? 'sound' : e.body || e.zone ? 'zone' : e.up || this.below(e).some((c) => c.mesh || c.sprite) ? '' : 'spot'; }
  draw() {
    if (!this.active || !this.frame) return;
    const { canvas } = this.bench(), { width, height, left, top } = canvas.style, w = parseFloat(width), h = parseFloat(height), px = ([x, y]) => `${(x * w).toFixed(1)} ${(y * h).toFixed(1)}`, f = this.frame, lead = this.lead, d = this.drag;
    Object.assign(this.layer.style, { width, height, left: `calc(${left} + ${canvas.parentElement.offsetLeft}px)`, top: `calc(${top} + ${canvas.parentElement.offsetTop}px)` });
    this.layer.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const marks = this.on.marks === false ? [] : this.world.list.filter((x) => x.alive && this.unseen(x)).map((x) => [x, toScreen(f, x.worldPos)]).filter(([, p]) => p).map(([x, p]) => this.mark(x, p, w, h));
    const frames = this.entities.filter((e) => !e.ui).map((e) => svg('path', { class: `around${e.name === this.target ? '' : ' also'}`, d: boxLines(f, this.boundsOf(e)).map(([a, b]) => `M${px(a)}L${px(b)}`).join('') }));
    const net = d?.kind === 'gather' && d.to ? [svg('path', { class: 'net', d: `M${px(d.at)}L${px([d.to[0], d.at[1]])}L${px(d.to)}L${px([d.at[0], d.to[1]])}Z` })] : [];
    this.layer.replaceChildren(...marks, ...frames, ...(lead ? this.handles(lead, px) : []), ...net);
  }
  mark(e, [x, y], w, h) {
    const kind = this.unseen(e), g = svg('g', { class: `mark ${kind}${e.name === this.target || this.also.includes(e.name) ? ' on' : ''}`, transform: `translate(${x * w} ${y * h})`, 'data-pick': e.name }, svg('title'));
    g.firstChild.textContent = e.name;
    const shape = { light: 'M-4-5a5.5 5.5 0 1 1 8 0c-2 2-2 3-2 5h-4c0-2 0-3-2-5zM-2 3h4M-1 6h2', camera: 'M-7-4h9v8h-9zM2-1l5-3v8l-5-3', sound: 'M-6-2h3l4-4v12l-4-4h-3zM4-3q3 3 0 6', zone: 'M-6-6h12v12h-12z', spot: 'M-6 0h12M0-6v12' }[kind];
    g.append(svg('circle', { r: 13 }), svg('path', { d: shape })); return g;
  }
  handles(e, px) {
    if (this.tool === 'paint') return [];
    const P = e.worldPos, q = this.world.xform(e).q, lines = this.tool === 'size' && this.grips.length > 1 ? [] : handlesOf(this.frame, P, this.tool, this.world.flat, this.tool === 'size' ? q : undefined), c = toScreen(this.frame, P);
    const out = lines.map(({ axis, points }) => {
      const d = points.map((p, i) => `${i ? 'L' : 'M'}${px(p)}`).join(''), end = points.at(-1), tip = this.tool === 'move' ? { r: 6 } : { r: 5 };
      return svg('g', { class: `handle ${axis} ${this.tool}`, 'data-axis': axis }, svg('path', { class: 'grab', d }), svg('path', { class: 'line', d }), ...(this.tool === 'turn' ? [] : [svg('circle', { ...tip, transform: `translate(${px(end)})` })]));
    });
    return c && this.tool !== 'turn' ? [...out, svg('g', { class: 'handle free', 'data-axis': 'free' }, svg('circle', { r: 9, transform: `translate(${px(c)})` }))] : out;
  }

  // --- the pointer --------------------------------------------------------
  down(e) {
    if (this.drag) return;
    e.preventDefault(); this.layer.setPointerCapture(e.pointerId); document.activeElement?.blur?.();
    const at = this.at(e), axis = e.target.closest?.('[data-axis]')?.dataset.axis, name = e.target.closest?.('[data-pick]')?.dataset.pick, thing = this.entity, more = e.ctrlKey || e.metaKey;
    const paint = this.tool === 'paint' && thing?.tilemap && e.button === 0 && !e.shiftKey, kind = e.button || e.shiftKey ? 'pan' : more ? 'gather' : axis && this.lead ? 'handle' : paint ? 'paint' : this.eye.flat ? 'pan' : 'orbit';
    this.drag = { kind, at, x: e.clientX, y: e.clientY, far: 0, name, more: more || e.shiftKey };
    if (kind === 'handle') this.grip(this.lead, axis);
    if (kind === 'paint') { this.drag.rows = thing.tilemap.rows; this.stroke(at); }
  }
  grip(e, axis) {
    const f = this.frame, t = this.world.xform(e), flat = this.world.flat, unit = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[axis], dir = unit && (this.tool === 'size' ? quat.rotate(t.q, unit) : unit);
    const ahead = quat.rotate(f.cam.q, [0, 0, -1]), plane = flat ? [0, 0, 1] : Math.abs(ahead[1]) > 0.2 ? [0, 1, 0] : Math.abs(ahead[0]) > Math.abs(ahead[2]) ? [1, 0, 0] : [0, 0, 1];
    Object.assign(this.drag, { e, axis, k: 'xyz'.indexOf(axis), dir, plane, f, P: t.p, all: this.grips.map((x) => this.taken(x)) });
  }
  /** A thing as it is when a hand takes hold of it. */
  taken(e) { const by = this.sized(e); return { e, holder: holderOf(this.world, e), P: e.worldPos, by, was: { pos: [...e.pos], q: [...e.q], size: by ? [...e[by].size] : [...e.scale] } }; }
  moved(e) {
    const d = this.drag; if (!d) return;
    const at = this.at(e), dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; d.far += Math.abs(dx) + Math.abs(dy);
    if (d.kind === 'pan') this.pan(dx, dy); else if (d.kind === 'orbit') this.orbit(dx, dy); else if (d.kind === 'paint') this.stroke(at); else if (d.kind === 'gather') { d.to = at; this.draw(); }
    else { this[{ move: 'carry', turn: 'twist', size: 'stretch' }[this.tool]](d, at); this.bench().still = false; }
  }
  up(e) {
    const d = this.drag; this.drag = null;
    if (!d) return;
    this.let(d, e); this.on.rest();
  }
  let(d, e) {
    if (d.kind === 'handle') { if (d.done) this.on.change(d.done); return; }
    if (d.kind === 'paint') { if (d.rows !== d.first) this.on.paint(d.rows); return; }
    if (d.far < CLICK) { if (e.type === 'pointerup' && e.button === 0) { if (d.name) this.on.choose(d.name, d.more); else this.on.pick(e.clientX, e.clientY, d.more); } return; }
    if (d.kind === 'gather' && d.to && e.type === 'pointerup') this.on.gather(this.world.list.filter((x) => x.alive && isWhole(x) && !x.ui && boxedIn(this.frame, d.at, d.to, this.boundsOf(x))).map((x) => x.name));
    this.draw();
  }
  /** How far along its handle the pointer went since it took hold. */
  along(d, at) { const [a, b] = [d.at, at].map((p) => alongAxis(eyeRay(d.f, ...p), d.P, d.dir)); return a === null || b === null ? null : [a, b]; }
  carry(d, at) {
    let to = d.P;
    if (d.axis === 'free') {
      const [a, b] = [d.at, at].map((p) => onPlane(eyeRay(d.f, ...p), d.P, d.plane)); if (!a || !b) return;
      to = v.add(d.P, v.sub(b, a)).map((x, k) => (d.plane[k] ? d.P[k] : snapped(x, this.step)));
    } else { const t = this.along(d, at); if (!t) return; to = d.P.map((x, k) => (k === d.k ? snapped(x + t[1] - t[0], this.step) : x)); }
    this.shift(d, v.sub(to, d.P));
  }
  /** What a thing is written down with after a hand changed these of its own fields. */
  told(e, ...keys) { return { name: e.name, list: keys.map((k) => ['', k, tidy(k, e[k], this.world.flat)]) }; }
  shift(d, by) { d.done = d.all.map(({ e, was, holder }) => { e.pos = v.add(was.pos, localMove(holder, by)); return this.told(e, 'pos'); }); }
  twist(d, at) {
    const by = snapped(turnOf(d.f, d.P, d.dir, d.at, at), this.step ? STEP_ANGLE : 0);
    d.done = d.all.map(({ e, was, holder, P }) => {
      e.q = localTurn(holder, was.q, d.dir, by); if (e === d.e) return this.told(e, 'rot');
      e.pos = v.add(was.pos, localMove(holder, v.sub(orbited(d.P, P, d.dir, by), P))); return this.told(e, 'pos', 'rot'); // it goes around the one that leads
    });
  }
  /** Plain shapes on their own get other measures; whatever consists of parts or has a form of its own is scaled. */
  sized(e) {
    if (e.children.length || (e.body?.size || NO_SIZE).some((x) => x > 0)) return null;
    return e.sprite ? 'sprite' : e.mesh && PRIMITIVES.includes(e.mesh.shape) ? 'mesh' : null;
  }
  stretch(d, at) {
    const t = d.axis === 'free' ? [1, 1 + (at[0] - d.at[0]) * 4] : this.along(d, at);
    if (!t || Math.abs(t[0]) < 1e-6) return;
    const k = Math.max(LEAST, t[1] / t[0]);
    d.done = d.all.map(({ e, by, was }) => {
      const all = d.axis === 'free' || e.mesh?.shape === 'sphere', to = was.size.map((x, i) => (all || i === d.k ? Math.max(LEAST, snapped(x * k, !all && by ? this.step : 0)) : x));
      if (by) e[by].size = to; else e.scale = to;
      return { name: e.name, list: [by ? [by, 'size', to] : ['', 'scale', to]] };
    });
  }
  stroke(at) {
    const d = this.drag, e = this.entity, t = this.world.xform(e), hit = onPlane(eyeRay(this.frame, ...at), t.p, quat.rotate(t.q, e.tilemap.plane === 'xz' ? [0, 1, 0] : [0, 0, 1]));
    d.first ??= d.rows; if (!hit || !this.brush) return;
    const p = quat.rotate(quat.conj(t.q), v.sub(hit, t.p)).map((x, k) => x / (t.s[k] || 1)), next = painted(e.tilemap.rows, tileAt(e.tilemap, p), this.brush, e.tilemap.plane);
    if (next.join('\n') !== e.tilemap.rows.join('\n')) { e.tilemap.rows = d.rows = next; this.bench().still = false; }
  }
  /** Move what is chosen by whole steps with the keyboard. */
  nudge(by) {
    const d = { all: this.grips.map((e) => this.taken(e)) }; if (!d.all.length) return;
    this.shift(d, v.scale(by, this.step || 0.1)); this.bench().still = false; this.on.change(d.done, true);
  }
}
/** Roots and foundations reach into the ground: up to this share of its height, a thing still stands at its pos. */
const ROOTS = 0.3;
/** How far the pos of a thing is above its foot. Models and things made of several are measured, others go by their size. */
export function riseOf(def, bundle) {
  if (bundle && !def.character && !def.light && (def.children || bundle.meshes[def.mesh?.shape ?? def.mesh])) return measured(def, bundle);
  const size = def.mesh?.size ?? def.body?.size ?? def.zone?.size ?? 1, tall = def.character ? def.character.height ?? 1.8 : def.tilemap ? 0 : Array.isArray(size) ? size[1] : size;
  return def.light ? 3 : Math.max(NEAREST, tall / 2);
}
function measured({ script, ...def }, bundle) {
  const { world } = new Sim({ bundle: { ...bundle, config: {}, scenes: { main: { settings: { gravity: 0 }, entities: { it: { ...def, pos: [0, 0, 0] } } } } } }), { lo, hi, empty } = sceneBounds(world);
  return empty || lo[1] >= 0 || -lo[1] < hi[1] * ROOTS ? 0 : Math.round(-lo[1] * 1000) / 1000;
}
