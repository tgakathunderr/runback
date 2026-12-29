import { parseColor, hint } from '../core/schema.js';
import { RunbackError } from '../core/world.js';
import { PATTERN_NAMES, paintPattern, bumpMap } from './textures.js';

const cache = new WeakMap(), SMOOTH_FROM = 128;
const PALETTE = { k: '#1b1b22', w: '#ffffff', r: '#e5484d', o: '#f76b15', y: '#ffd60a', g: '#30a46c', l: '#99d52a', c: '#00c2d7', b: '#0090ff', n: '#1c2a5e', p: '#8e4ec6', m: '#e93d82', t: '#d2b48c', s: '#8d5a3a', a: '#8b8d98', d: '#4a4b55' };

/**
 * Sprite assets, decoded to {w, h, frames, data: RGBA}. Any of:
 *   {rows: ["..kk..", ...], palette: {k: "#000"}}     pixel art in text
 *   {frames: [[...rows], [...rows]], palette}         animated pixel art
 *   {checker: ["#fff", "#ccc"], cells}                procedural patterns: checker, stripes, noise, bricks
 *   {pattern: "wood", colors: ["#a87", "#532"], cells} seamless material textures; see PATTERN_NAMES
 *   {bumps: "wood", strength: 1}                      a normal map made from another sprite's brightness
 *   {png: "<base64>", frames: 4}                      image strip, frames side by side
 */
export function getSprite(bundle, name) {
  const src = bundle.sprites?.[name];
  if (!src) return null;
  if (src.decoded) return src.decoded;
  if (src.bumps !== undefined) return bumps(bundle, src, name);
  if (!cache.has(src)) cache.set(src, build(src, name));
  return cache.get(src);
}
/** Whether a picture is blended when enlarged. Pixel art stays crisp. */
export function isSmooth(bundle, name) {
  const src = bundle.sprites?.[name], d = src?.decoded;
  return !!src && (src.smooth ?? (!!(src.pattern || src.bumps) || (!!d && !(d.frames > 1) && Math.min(d.w, d.h) > SMOOTH_FROM)));
}
/** A normal map follows the sprite it is made from, so it is rebuilt when that changes. */
function bumps(bundle, src, name) {
  const from = src.bumps !== name && !bundle.sprites[src.bumps]?.bumps && getSprite(bundle, src.bumps);
  if (!from) throw new RunbackError(`bumps names the sprite to make a normal map from; "${src.bumps}" ${bundle.sprites[src.bumps] ? 'is a normal map itself' : "doesn't exist"}`);
  const hit = cache.get(src);
  if (hit?.from === from) return hit;
  const made = { ...bumpMap(from, src.strength ?? 1), from };
  cache.set(src, made);
  return made;
}
export const DEFAULT_PALETTE = PALETTE;

const SIMPLE = ['checker', 'stripes', 'noise', 'bricks'], LETTERS = ['rows', 'frames'], KEYS = [...LETTERS, ...SIMPLE, 'pattern', 'bumps', 'palette', 'colors', 'cells', 'size', 'seed', 'strength', 'smooth', 'png'];
const isRows = (x) => Array.isArray(x) && x.length > 0 && x.every((r) => typeof r === 'string');
/** Say what is wrong with a description that would draw nothing, or something else than was meant. */
function understand(src, name) {
  const odd = Object.keys(src).find((k) => !KEYS.includes(k));
  if (odd) throw new RunbackError(`sprite "${name}" has an unknown "${odd}": ${hint(odd, KEYS)}`);
  const kind = SIMPLE.find((k) => src[k] !== undefined);
  if (kind && !(Array.isArray(src[kind]) && src[kind].length === 2 && src[kind].every(parseColor))) throw new RunbackError(`${kind} needs two colours, such as {"${kind}": ["#ffffff", "#cccccc"], "cells": 4}, not ${JSON.stringify(src[kind])}`);
  if (kind || src.pattern !== undefined) return;
  if (src.frames !== undefined ? !(Array.isArray(src.frames) && src.frames.length && src.frames.every(isRows)) : !isRows(src.rows)) throw new RunbackError(`sprite "${name}" has nothing to draw. It needs rows of letters, {"rows": ["..yy..", ".yyyy."]}, frames of such rows, or a pattern, {"pattern": "wood", "colors": ["#a9744a", "#5b3820"]} (guide assets)`);
}
function build(src, name) {
  if (src.png) throw new RunbackError(`sprite "${name}" is a PNG that hasn't been decoded yet`);
  understand(src, name);
  if (src.pattern !== undefined) return material(src);
  if (SIMPLE.some((k) => src[k])) return pattern(src);
  const frames = Array.isArray(src.frames) ? src.frames : [src.rows], h = Math.max(1, ...frames.map((f) => f.length)), w = Math.max(1, ...frames.flat().map((r) => [...r].length));
  const data = new Uint8Array(w * frames.length * h * 4), pal = { ...PALETTE, ...src.palette }, W = w * frames.length;
  frames.forEach((rows, f) => rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.' || ch === ' ') return;
    const c = parseColor(pal[ch]);
    if (!c) throw new RunbackError(`sprite "${name}" uses "${ch}", which isn't in its palette`);
    const i = (y * W + f * w + x) * 4;
    data[i] = c[0] * 255; data[i + 1] = c[1] * 255; data[i + 2] = c[2] * 255; data[i + 3] = 255;
  })));
  return { w: W, h, frames: frames.length, data };
}
function pattern(src) {
  const n = 64, data = new Uint8Array(n * n * 4), kind = SIMPLE.find((k) => src[k]), [a, b] = src[kind].map(parseColor), cells = src.cells || 4, s = n / cells;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const cx = Math.floor(x / s), cy = Math.floor(y / s);
    let t;
    if (kind === 'checker') t = (cx + cy) % 2;
    else if (kind === 'stripes') t = cy % 2;
    else if (kind === 'bricks') { const off = cy % 2 ? s : 0, m = Math.max(1, s * 0.12); t = y % s < m || (x + off) % (s * 2) < m ? 1 : 0; }
    else { let h = Math.imul(x * 374761393 + y * 668265263, 1274126177); h ^= h >>> 13; t = ((h >>> 0) % 1000) / 1000; }
    const i = (y * n + x) * 4;
    for (let k = 0; k < 3; k++) data[i + k] = (a[k] + (b[k] - a[k]) * t) * 255;
    data[i + 3] = 255;
  }
  return { w: n, h: n, frames: 1, data };
}
function material({ pattern: kind, colors = ['#ffffff', '#888888'], size = 128, cells = 4, seed = 1 }) {
  if (!PATTERN_NAMES.includes(kind)) throw new RunbackError(`no pattern "${kind}": ${hint(String(kind), PATTERN_NAMES)}`);
  const [a, b] = Array.isArray(colors) ? colors.map(parseColor) : [];
  if (!a || !b) throw new RunbackError('colors needs two colours: the main one and the one for grain, gaps or shadows');
  if (!Number.isInteger(size) || size < 8 || size > 512 || !Number.isInteger(cells) || cells < 1 || cells > 64) throw new RunbackError('size is a whole number from 8 to 512, and cells from 1 to 64');
  const data = new Uint8Array(size * size * 4);
  paintPattern(kind, size, cells, seed).forEach((t, i) => { for (let k = 0; k < 3; k++) data[i * 4 + k] = (a[k] + (b[k] - a[k]) * t) * 255; data[i * 4 + 3] = 255; });
  return { w: size, h: size, frames: 1, data };
}
