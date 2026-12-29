import { Sim } from '../core/sim.js';
import { buildFrame } from '../render/frame.js';
import { renderSoft } from '../render/soft.js';
import { sceneBounds } from '../render/camera.js';
import { quat, v } from '../core/math.js';
import { encodePng } from './png.js';

/** Every thing gets a square of this size and is made larger or smaller until it fits. */
const CELL = 3, ROOM = 0.8, WARM_UP = 45, WIDEST = 6, PIXELS = 170, TILT = [-16, 28, 0], LABEL = 13;
const DESIGN = [640, 360], TILE = [320, 180], EMPTY = [38, 50, 58, 255];
const SKY = '#26323a', STAGE = '#3d4c55', STAND = '#55666f';
/** Roots reach into the ground. Something counts as standing on it if less than this share of its height is below. */
const ROOTS = 0.3, DIAGONAL = 0.75;

/** A picture of things from a project next to each other. items: [{dir, name, flat}]. Scenes and menus get a picture each. */
export function showcase(bundle, items) {
  const fills = (i) => i.dir === 'scenes' || (i.dir === 'prefabs' && screenOf(bundle, i.name)), wholes = items.filter(fills), things = items.filter((i) => !fills(i));
  const parts = [...(wholes.length ? [screens(bundle, wholes)] : []), ...(things.length ? [stage(bundle, things)] : [])];
  return { png: encodePng(below(parts.map((p) => p.image))), text: parts.map((p) => p.text).join('\n') };
}
function stage(bundle, items) {
  const across = Math.min(WIDEST, Math.ceil(Math.sqrt(items.length * 1.6))), down = Math.ceil(items.length / across), size = [across * PIXELS, down * PIXELS];
  const turn = quat.euler(TILT), right = quat.rotate(turn, [1, 0, 0]), up = quat.rotate(turn, [0, 1, 0]), entities = {}, rows = [];
  items.forEach((item, i) => {
    const col = i % across, row = Math.floor(i / across), at = v.add(v.scale(right, (col - (across - 1) / 2) * CELL), v.scale(up, ((down - 1) / 2 - row) * CELL));
    const { def, lo, hi } = measured(bundle, item), k = CELL * ROOM / Math.max(0.05, ...v.sub(hi, lo), v.dist(hi, lo) * DIAGONAL), middle = v.scale(v.add(lo, hi), k / 2), pos = v.sub(v.add(at, [0, -0.1, 0]), middle);
    entities[`thing_${i}`] = { ...def, pos, scale: v.scale(def.scale || [1, 1, 1], k) };
    if (lo[1] === 0 && !item.flat) entities[`stand_${i}`] = { mesh: { shape: 'cylinder', size: [CELL * 0.8, 0.04, CELL * 0.8], color: STAND }, pos: [pos[0] + middle[0], pos[1] - 0.02, pos[2] + middle[2]] };
    entities[`label_${i}`] = { ui: { text: item.name, font: LABEL, anchor: 'top-left', offset: [col * PIXELS + 6, row * PIXELS + 5] } };
    (rows[row] ||= []).push(`${item.name} ${v.sub(hi, lo).map((x) => Math.round(x * 10) / 10).join(' x ')}`);
  });
  const camera = { pos: v.scale(quat.rotate(turn, [0, 0, 1]), 40), rot: TILT, camera: { ortho: down * CELL / 2, far: 120 } };
  const settings = { sky: { top: SKY, bottom: STAGE }, gravity: 0, ambient: 0.75, effects: { bloom: 0.3 } };
  const sim = new Sim({ bundle: { ...bundle, config: { size }, scenes: { main: { settings, entities: { ...entities, sun: { light: { dir: [-0.5, -1, -0.6], shadow: false } }, camera } } } } });
  for (let i = 0; i < WARM_UP; i++) sim.step({});
  return { image: picture(sim, size), text: rows.map((r, i) => `row ${i + 1}: ${r.join(', ')}`).join('\n') };
}
const picture = (sim, size, [width, height] = size) => renderSoft(sim.bundle, buildFrame(sim.world, { size }), { width, height, ss: 2 });

const screenOf = (bundle, name) => { const p = bundle.prefabs[name]; return p.ui || (p.prefab && screenOf(bundle, p.prefab)); };
/** Numbers for displays to show in their picture. */
const SAMPLE = { health: 3, health_max: 5, coins: 7, gems: 2, keys: 1, stars: 3, time: 42 };
/** Scenes, menus and displays, each as a small picture of the whole screen. */
function screens(bundle, items) {
  const across = items.length === 1 ? 1 : Math.min(3, items.length), tile = items.length === 1 ? DESIGN : TILE, out = blank(across * tile[0], Math.ceil(items.length / across) * tile[1]);
  items.forEach((item, i) => {
    const scene = item.dir === 'scenes' ? bundle.scenes[item.name] : { settings: { mode: '2d', sky: STAGE }, vars: SAMPLE, entities: { it: silent(bundle, bundle.prefabs[item.name]) } };
    const label = { label_: { ui: { text: item.name, font: LABEL * 2, anchor: 'top-left', offset: [8, 6] } } };
    const sim = new Sim({ bundle: { ...bundle, config: { ...bundle.config, size: DESIGN, main: 'main' }, scenes: { ...bundle.scenes, main: { ...scene, entities: { ...scene.entities, ...(items.length > 1 ? label : {}) } } } } });
    for (let n = 0; n < WARM_UP; n++) sim.step({});
    paste(out, picture(sim, DESIGN, tile), (i % across) * tile[0], Math.floor(i / across) * tile[1]);
  });
  return { image: out, text: items.map((i) => `${i.dir === 'scenes' ? 'scene' : 'screen'} ${i.name}`).join(', ') };
}
/** A menu without its scripts, and shown, as they would hide it. */
function silent(bundle, { prefab, script, ...own }) {
  const base = prefab ? silent(bundle, bundle.prefabs[prefab]) : {}, { visible, ...ui } = { ...base.ui, ...own.ui };
  return { ...base, ...own, ui, children: { ...base.children, ...Object.fromEntries(Object.entries(own.children || {}).map(([k, { script: off, ...c }]) => [k, c])) } };
}
const blank = (w, h) => ({ w, h, data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => EMPTY[i % 4]) });
function paste(to, from, x, y) { for (let r = 0; r < from.h; r++) to.data.set(from.data.subarray(r * from.w * 4, (r + 1) * from.w * 4), ((y + r) * to.w + x) * 4); }
/** Pictures one below the other. */
function below(images) {
  if (images.length === 1) return images[0];
  const out = blank(Math.max(...images.map((i) => i.w)), images.reduce((n, i) => n + i.h, 0));
  images.reduce((y, i) => { paste(out, i, 0, y); return y + i.h; }, 0);
  return out;
}

/** What to put on the stage for one of them, and how much room that takes. Behaviour is left out: things would walk off. */
function measured(bundle, { dir, name, flat }) {
  const def = dir === 'prefabs' ? { ...still(bundle.prefabs[name], bundle), pos: [0, 0, 0] } : dir === 'meshes' ? { mesh: name } : { mesh: { shape: 'box', size: [1, 1, 0.06], texture: name, normal: bundle.sprites[`${name}_bumps`] ? `${name}_bumps` : '' } };
  const sim = new Sim({ bundle: { ...bundle, config: {}, scenes: { main: { settings: { gravity: 0, mode: flat ? '2d' : '3d' }, entities: { it: def } } } } }); sim.step({});
  const { lo, hi, empty } = sceneBounds(sim.world);
  if (empty) return { def, lo: [-1, -0.2, -1], hi: [1, 1.8, 1] };
  return { def, lo: lo[1] < 0 && -lo[1] < hi[1] * ROOTS ? [lo[0], 0, lo[2]] : lo, hi };
}
const SHOWN = ['mesh', 'sprite', 'tilemap', 'particles', 'animator', 'light', 'rig', 'attach', 'pos', 'rot', 'scale'];
/** A definition with only what can be seen of it. */
function still({ prefab, ...own }, bundle) {
  const base = prefab ? still(bundle.prefabs[prefab], bundle) : {}, out = { ...base, ...Object.fromEntries(Object.entries(own).filter(([k]) => SHOWN.includes(k))) };
  const kids = { ...base.children }; for (const [n, c] of Object.entries(own.children || {})) if (c) kids[n] = { ...kids[n], ...still(c, bundle) };
  if (out.light) out.light = { ...(typeof out.light === 'object' ? out.light : {}), shadow: false, range: 3, power: 0.3 };
  if (out.animator?.rules?.length) out.animator = { play: out.animator.rules.at(-1).play };
  if (out.sprite) out.sprite = typeof out.sprite === 'string' ? { image: out.sprite } : out.sprite;
  return { ...out, ...(Object.keys(kids).length ? { children: kids } : {}) };
}
