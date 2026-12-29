import { v, quat, mat4, lerp, hash01, sin, cos, PI } from '../core/math.js';
import { getMesh, meshKey, meshBounds, tileBox } from '../assets/mesh.js';
import { simpler, pixelsAcross } from '../assets/simpler.js';
import { skinMatrices } from '../assets/rig.js';
import { getSprite, isSmooth } from '../assets/sprite.js';
import { readPaint } from '../assets/paint.js';
import { RunbackError } from '../core/world.js';
import { poseRig, boneXform } from '../systems/pose.js';
import { pickCamera } from './camera.js';
import { addLights, planes, touches } from './lights.js';
import { layoutUi } from './ui.js';
import { pickLanguage } from './text.js';
import { isMirror } from './mirror.js';
import { addTrails } from './trail.js';
import { strew, tidy } from './scatter.js';
import { finer } from '../assets/finer.js';
import { lin, rgb, readSky, readEffects } from './look.js';

const QUAD = { positions: Float32Array.of(-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0), normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1), uvs: Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1), indices: Uint32Array.of(0, 1, 2, 0, 2, 3) };
const FULL = [0, 0, 1, 1];
/** The colour and roughness a mesh has when nobody chose one. */
const PLAIN = '#cccccc', ROUGH = 0.75, NO_LOOK = {}, WHITE = [1, 1, 1];

/**
 * Describe one picture of the world as plain data. Every renderer draws from
 * this, so what an agent sees headlessly is what a player sees in a browser.
 * opts: {size, view: {pos, look, ortho, fov}, prev: Map, alpha, ui,
 * player: whose screen it is, speaks: the languages they know, best first, lang: one to insist on, focus: name of the ui element that keys have chosen, shift: Map of offsets for things that glide to a corrected place}
 */
export function buildFrame(world, opts = {}) {
  const size = opts.size || world.bundle.config.size || [960, 540], aspect = size[0] / size[1], s = world.settings;
  const pose = opts.prev ? smoothPose(world, opts.prev, opts.alpha ?? 1, opts.shift) : (e) => world.xform(e);
  const cam = pickCamera(world, opts.view, pose, aspect, opts.player);
  const draws = [], back = opts.prev && !world.paused ? (1 - (opts.alpha ?? 1)) * world.dt : 0;
  for (const e of world.list) if (e.alive) addEntity(world, e, pose(e), cam, draws, back);
  tidy(world); addTrails(world, pose, cam, draws, back);
  const far = cam.far, view = mat4.view(cam.p, cam.q), proj = cam.ortho > 0 ? mat4.ortho(cam.ortho * aspect, cam.ortho, -far, far) : mat4.perspective(cam.fov, aspect, cam.near, far);
  const f = { size, aspect, flat: world.flat, view, proj, vp: mat4.mul(proj, view), eye: cam.p, cam, draws, time: world.time, paused: world.paused, sky: readSky(s, world.flat), effects: readEffects(s, world.flat), ambient: s.ambient ?? 0.4, fog: s.fog ? { color: lin(rgb(s.fog.color || '#aabbcc')), near: s.fog.near ?? 20, far: s.fog.far ?? 80 } : null };
  addLights(world, f, pose);
  f.bounce = s.bounce > 0 && !world.flat ? senders(world, f, s.bounce) : null;
  const sides = planes(f.vp);
  for (const d of draws) { if (!d.strewn || !d.ball) d.ball = ball(d); d.seen = world.flat || touches(sides, d.ball); }
  if (!world.flat) f.draws = draws.map((d) => plainer(f, d)).filter((d) => d.count !== 0);
  const mirrors = f.effects.reflections > 0 ? f.draws.filter((d) => isMirror(world.bundle, d)) : [];
  f.mirrors = mirrors.filter((d) => d.seen);
  f.effects.on ||= mirrors.length > 0; // also for those out of view, so that looking around doesn't change how pictures are made
  f.ui = opts.ui === false ? [] : layoutUi(world, f, pose, opts.player, pickLanguage(world.bundle, [opts.lang, world.saved?.language, ...(opts.speaks || [])]), opts.focus);
  return f;
}

const stores = new WeakMap();
/** Everything that takes part in passing light on: what stands still, and all the lamps. Moving things only receive it. */
function senders(world, f, power) {
  if (stores.get(world)?.scene !== world.scene) stores.set(world, { scene: world.scene });
  const still = new Map(), known = (e) => { if (!still.has(e)) still.set(e, stays(e) && (!e.up || known(e.parent))); return still.get(e); };
  const draws = f.draws.filter((d) => d.lit && !d.skin && !d.strewn && d.opacity >= 0.5 && known(world.byId.get(d.id)));
  return { power, bundle: world.bundle, draws, sun: f.sun, lamps: f.lamps, sky: f.sky, ambient: f.ambient, eye: f.eye, ahead: quat.rotate(f.cam.q, [0, 0, -1]), above: f.cam.ortho > 0, far: f.cam.ortho > 0 ? f.cam.far : NEARBY, store: stores.get(world) };
}
/** A camera with perspective cares about what is at most this far away. */
const NEARBY = 28;
const stays = (e) => !(e.character || e.mover || e.animator || e.nav || e.attach || e.life || (e.body && e.body.kind === 'dynamic' && !e.body.trigger));

/** Entity poses blended between the previous and current tick, for displays faster than the simulation. */
function smoothPose(world, prev, a, shift) {
  const local = (e) => {
    const o = prev.get(e.id), off = shift?.get(e.id);
    if (off) return { p: v.add(o ? v.lerp(o.p, e.pos, a) : e.pos, off), q: e.q, s: e.scale };
    return !o || v.dist(o.p, e.pos) > 4 ? { p: e.pos, q: e.q, s: e.scale } : { p: v.lerp(o.p, e.pos, a), q: quat.slerp(o.q, e.q, a), s: e.scale };
  };
  const go = (e) => {
    const l = local(e), up = e.up && world.byId.get(e.up);
    if (!up) return l;
    const at = go(up), t = (e.attach && boneXform(world, up, e.attach.bone, at, (1 - a) * world.dt)) || at;
    return { p: v.add(t.p, quat.rotate(t.q, v.mul(t.s, l.p))), q: quat.mul(t.q, l.q), s: v.mul(t.s, l.s) };
  };
  return go;
}

const BENT = 1.8;
/** A ball around everything a draw touches. Skeletons can reach beyond the resting shape, so theirs are larger. */
function ball({ mesh, m, skin, paint, strewn }) {
  if (paint?.js.move && !strewn) return [m[12], m[13], m[14], Infinity]; // a formula can move it anywhere
  const { lo, hi } = meshBounds(mesh), c = mat4.point(m, v.lerp(lo, hi, 0.5)), s = Math.sqrt(Math.max(...[0, 4, 8].map((k) => m[k] ** 2 + m[k + 1] ** 2 + m[k + 2] ** 2)));
  return [c[0], c[1], c[2], v.dist(lo, hi) / 2 * s * (skin || paint?.js.move ? BENT : 1.001)];
}
/** The same thing with less detail when it is too far away for all of it. */
function plainer(f, d) {
  const less = d.part >= 0 && (d.strewn || !d.paint?.js.move) ? simpler(d.mesh, pixelsAcross(f, d.ball, d.ball[3] / (d.skin ? BENT : 1))) : null;
  return less ? { ...d, mesh: less.mesh, key: d.key + less.name, at: less.groups[d.part][0], count: less.groups[d.part][1] } : d;
}
/** What formulas make of a surface, as the renderers need it. */
function painted(e, part) {
  const { paint } = e[part]; if (!paint) return null;
  try { return { paint: readPaint(paint), k: paint.k || 0 }; } catch (err) { throw new RunbackError(`${e.name}: ${part}.paint: ${err.message}`); }
}
/** Where a texture that has moved this many repeats is read, 0..1. */
const slid = (x) => Math.ceil(x) - x;
/** One draw for each material of a mesh. The component's own settings win over the material's. */
function addMesh(world, e, t, draws, back) {
  const m = e.mesh, looks = painted(e, 'mesh'), whole = getMesh(world.bundle, m.shape, m.size), g = looks?.paint?.js.move && !e.scatter ? finer(whole) : whole, skin = g.rig ? skinMatrices(g.rig, poseRig(world, e, back).m) : null, own = (g.colors || g.materials) && m.color === PLAIN;
  const all = { skin, id: e.id, key: meshKey(m.shape, m.size) + (g === whole ? '' : '+'), mesh: g, m: mat4.compose(t.p, t.q, v.mul(t.s, m.size)), uv: FULL, tile: m.tile, slide: m.scroll ? m.scroll.map((x) => slid(x * world.time)) : null, shadow: m.shadow, lit: !world.flat, layer: 0, z: t.p[2], ...looks }, tint = own ? WHITE : rgb(m.color);
  (g.groups || [[0, g.indices.length, -1]]).forEach(([at, count, k], part) => {
    const x = g.materials?.[k] || NO_LOOK;
    draws.push({ ...all, part, at, count, color: x.color ? v.mul(tint, rgb(x.color)) : tint, tex: m.texture || x.texture || '', smooth: m.texture ? isSmooth(world.bundle, m.texture) : !!x.texture, normal: m.normal || x.normal || '', surface: x.surface || '', glowMap: x.glowMap || '',
      glowColor: x.glowColor ? rgb(x.glowColor) : null, metal: m.metal || (x.metal ?? 0), rough: m.rough === ROUGH ? x.rough ?? ROUGH : m.rough, glow: m.glow || (x.glow ?? 0), opacity: m.opacity * (x.opacity ?? 1), two: !!x.two });
  });
}
function addEntity(world, e, t, cam, draws, back) {
  if (e.scatter) strew(world, e, t, cam, draws, (at, mine) => addLooks(world, e, at, cam, mine, back)); else addLooks(world, e, t, cam, draws, back);
  if (e.tilemap) addTiles(world, e, t, draws);
  if (e.particles) addParticles(world, e, t, cam, draws);
}
/** The mesh and the sprite of an entity, at one place. */
function addLooks(world, e, t, cam, draws, back) {
  if (e.mesh && e.mesh.visible && e.mesh.opacity > 0) addMesh(world, e, t, draws, back);
  const s = e.sprite;
  if (s && s.visible && s.opacity > 0) {
    const img = getSprite(world.bundle, s.image), n = img?.frames || 1, i = ((s.fps ? Math.floor((world.time - (e._.born || 0) * world.dt) * s.fps) : 0) + Math.floor(s.frame)) % n;
    const u0 = i / n, u1 = (i + 1) / n;
    draws.push({ id: e.id, key: 'quad', mesh: QUAD, m: mat4.compose(t.p, s.billboard ? cam.q : t.q, [t.s[0] * s.size[0], t.s[1] * s.size[1], 1]), color: rgb(s.color), tex: s.image, smooth: isSmooth(world.bundle, s.image), uv: s.flip ? [u1, 0, u0, 1] : [u0, 0, u1, 1], tile: [1, 1], metal: 0, rough: 1, glow: s.glow, opacity: s.opacity, shadow: false, lit: false, two: true, layer: s.layer, z: t.p[2], ...painted(e, 'sprite') });
  }
}

function addTiles(world, e, t, draws) {
  const m = e.tilemap, T = m.tile, side = m.plane === 'xy', R = m.rows.length, flat = world.flat;
  const put = (d, x, y, w, h) => {
    const tall = d.solid === false ? 0.04 : d.height ?? m.depth, c = side ? [(x + w / 2) * T, (R - y - h / 2) * T, 0] : [(x + w / 2) * T, tall / 2, (y + h / 2) * T], quad = side && (flat || d.sprite);
    const size = quad ? [w * T, h * T, 1] : side ? [w * T, h * T, d.solid === false ? 0.05 : m.depth] : [w * T, tall, h * T];
    const box = quad ? { key: 'quad', mesh: QUAD } : d.sprite ? tileBox(...size.map((x) => x / T)) : { key: 'box', mesh: getMesh(world.bundle, 'box') };
    draws.push({ id: e.id, ...box, m: mat4.compose(v.add(t.p, quat.rotate(t.q, v.mul(t.s, c))), t.q, v.mul(t.s, size)), color: rgb(d.color, d.sprite ? [1, 1, 1] : [0.6, 0.6, 0.65]), tex: d.sprite || '', smooth: isSmooth(world.bundle, d.sprite), uv: FULL, tile: quad ? [w, h] : [1, 1], metal: 0, rough: 0.9, glow: d.glow || 0, opacity: 1, shadow: true, lit: !flat, two: quad, layer: -1, z: t.p[2] });
  };
  const used = new Set();
  m.rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) {
    const ch = row[x], d = m.legend[ch];
    if (!d || d.prefab || used.has(y * 4096 + x)) continue;
    let w = 1, h = 1;
    while (row[x + w] === ch && !used.has(y * 4096 + x + w)) w++;
    const same = (yy) => { for (let i = 0; i < w; i++) if (m.rows[yy]?.[x + i] !== ch || used.has(yy * 4096 + x + i)) return false; return true; };
    while (same(y + h)) h++;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) used.add((y + j) * 4096 + x + i);
    put(d, x, y, w, h);
  } });
}

/** Particles are a pure function of the clock, so rewinding rewinds the smoke too. */
function addParticles(world, e, t, cam, draws) {
  const p = e.particles, age = world.time - (e._.born ?? 0) * world.dt;
  if (!p.on || age < 0) return;
  const first = p.burst ? 0 : Math.max(0, Math.ceil((age - p.life) * p.rate)), last = p.burst ? p.burst - 1 : Math.floor(age * p.rate);
  const [c0, c1] = [rgb(p.colors?.[0]), rgb(p.colors?.[1] ?? p.colors?.[0])], d = v.norm(p.dir);
  for (let i = first; i <= last; i++) {
    const a = age - (p.burst ? 0 : i / p.rate), k = a / p.life;
    if (k < 0 || k >= 1) continue;
    const r = (n) => hash01(e.id * 131 + 7, i, n), th = r(1) * 2 * PI, cz = r(2) * 2 - 1, sz = Math.sqrt(1 - cz * cz);
    const wild = world.flat ? v.norm([cos(th), sin(th), 0]) : [sz * cos(th), cz, sz * sin(th)], dir = v.norm(v.lerp(d, wild, p.spread)), sp = p.speed * (0.6 + 0.8 * r(3));
    const from = v.mul(p.area, [r(4) - 0.5, r(5) - 0.5, r(6) - 0.5]);
    const at = v.add(t.p, quat.rotate(t.q, v.add(v.add(from, v.scale(dir, sp * a)), v.scale(p.gravity, a * a / 2)))), size = lerp(p.size[0], p.size[1], k);
    if (size <= 0) continue;
    draws.push({ id: -e.id, key: 'quad', mesh: QUAD, m: mat4.compose(at, cam.q, [size, size, 1]), color: v.lerp(c0, c1, k), tex: '', uv: FULL, tile: [1, 1], metal: 0, rough: 1, glow: p.glow, opacity: Math.min(1, (1 - k) * 2) * 0.95, shadow: false, lit: false, two: true, soft: true, layer: 50, z: at[2] });
  }
}
