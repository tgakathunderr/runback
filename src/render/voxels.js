import { meshBounds } from '../assets/mesh.js';
import { getSprite } from '../assets/sprite.js';
import { boxAround } from './camera.js';
import { lin } from './look.js';

/** The most cells a grid has in each direction, and the sizes a cell can have. In a larger scene, a grid that follows the camera has cells of this size and moves this many at a time. */
const MOST = [48, 24, 48], SIDES = [0.5, 0.75, 1, 1.5], ROAMING = 1, STRIDE = 8, MARGIN = 2;
/** The six ways a surface can face: +x, -x, +y, -y, +z, -z. */
export const FACES = 6;
/** Slanted surfaces are shared out over several faces, so a cell counts as closed a bit before a face is full. */
const FULL = 1.4;

/** Where the grid lies and how fine it is: around everything if that is small enough, otherwise around what the camera looks at. */
export function layGrid(draws, { eye, ahead, far, above }) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const d of draws) {
    const local = meshBounds(d.mesh), b = boxAround(d.m, local.lo, local.hi);
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.lo[k]); hi[k] = Math.max(hi[k], b.hi[k]); }
  }
  if (!draws.length) return null;
  const need = (k, s) => Math.ceil((hi[k] - lo[k]) / s) + 2 * MARGIN, fits = SIDES.find((s) => MOST.every((n, k) => need(k, s) <= n)), side = fits || (above ? SIDES.at(-1) : ROAMING), n = MOST.map((most, k) => Math.min(most, need(k, side)));
  const focus = eye.map((x, k) => x + ahead[k] * reach(eye[1] - (lo[1] + hi[1]) / 2, ahead[1], far));
  const from = n.map((c, k) => (need(k, side) <= MOST[k] ? Math.floor(lo[k] / side) - MARGIN + 1 : Math.round(focus[k] / side / STRIDE) * STRIDE - (c >> 1)));
  return { side, n, from, origin: from.map((c) => c * side), roams: !fits };
}

/** How far away the thing is that a camera at this height above the middle of the scene looks at. */
const reach = (height, down, far) => (height * down < 0 ? Math.min(far, Math.max(CLOSEST, height / -down)) : AHEAD);
const CLOSEST = 6, AHEAD = 14;

/** Which cells hold surfaces, and what those are like. Arrays are kept from one use to the next. */
export class Voxels {
  constructor() { this.room = 0; }
  begin(grid) {
    const N = grid.n[0] * grid.n[1] * grid.n[2];
    this.grid = grid;
    if (N > this.room) { this.room = N; this.at = new Int32Array(N); this.cell = new Int32Array(N); this.area = new Float32Array(N * FACES); this.force = new Float32Array(N * FACES); this.color = new Float32Array(N * 3); this.shine = new Float32Array(N * 3); this.sum = new Float32Array(N); }
    this.at.fill(0); this.count = 0;
  }
  /** Add the triangles of one draw. */
  add(d, bundle) {
    const { positions: P, indices: I, colors: K } = d.mesh, M = d.m, end = d.count ? d.at + d.count : I.length, look = lookOf(d, bundle), p = [0, 0, 0, 0, 0, 0, 0, 0, 0], c = [1, 1, 1];
    for (let i = d.at || 0; i < end; i += 3) {
      for (let j = 0; j < 3; j++) { const a = I[i + j] * 3, x = P[a], y = P[a + 1], z = P[a + 2]; for (let k = 0; k < 3; k++) p[j * 3 + k] = M[k] * x + M[4 + k] * y + M[8 + k] * z + M[12 + k]; }
      if (K) for (let k = 0; k < 3; k++) c[k] = (K[I[i] * 3 + k] ** 2 + K[I[i + 1] * 3 + k] ** 2 + K[I[i + 2] * 3 + k] ** 2) / 3;
      this.triangle(p, c, look, d.two);
    }
  }
  triangle(p, c, look, two) {
    const { origin: O, n, side } = this.grid, ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2], wx = p[6] - p[0], wy = p[7] - p[1], wz = p[8] - p[2];
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(l > 1e-12)) return;
    let inside = true;
    for (let k = 0; k < 3; k++) {
      const lo = Math.min(p[k], p[3 + k], p[6 + k]), hi = Math.max(p[k], p[3 + k], p[6 + k]), top = O[k] + n[k] * side;
      if (hi < O[k] || lo > top) return;
      inside &&= lo >= O[k] && hi <= top;
    }
    const f = { n: [nx / l, ny / l, nz / l], c, look, two };
    if (inside) { this.dots(p, f); return; }
    let poly = [[p[0], p[1], p[2]], [p[3], p[4], p[5]], [p[6], p[7], p[8]]];
    for (let k = 0; k < 3 && poly.length; k++) poly = cut(cut(poly, k, O[k], 1), k, O[k] + n[k] * side, -1);
    for (let i = 2; i < poly.length; i++) this.dots([...poly[0], ...poly[i - 1], ...poly[i]], f);
  }
  /** Spread points over a triangle, close enough together that no cell is missed, and give each its share of the area. */
  dots(p, { n, c, look, two }) {
    const { origin: O, n: [X, Y, Z], side } = this.grid, u = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], w = [p[6] - p[0], p[7] - p[1], p[8] - p[2]], len = (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
    const steps = Math.max(1, Math.ceil(Math.max(len(u), len(w), len([w[0] - u[0], w[1] - u[1], w[2] - u[2]])) / side * 2)), x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], share = len(x) / 2 / (steps * steps) / (side * side);
    // A little below the surface, so a floor that lies exactly between two cells belongs to the lower one.
    const ox = (p[0] - O[0]) / side - n[0] * 0.02, oy = (p[1] - O[1]) / side - n[1] * 0.02, oz = (p[2] - O[2]) / side - n[2] * 0.02, k = 1 / (side * steps);
    for (let i = 0; i < steps; i++) for (let j = 0; j < 2 * (steps - i) - 1; j++) {
      const a = i + (j & 1 ? 2 / 3 : 1 / 3), b = (j >> 1) + (j & 1 ? 2 / 3 : 1 / 3), cx = Math.floor(ox + (u[0] * a + w[0] * b) * k), cy = Math.floor(oy + (u[1] * a + w[1] * b) * k), cz = Math.floor(oz + (u[2] * a + w[2] * b) * k);
      if (cx >= 0 && cy >= 0 && cz >= 0 && cx < X && cy < Y && cz < Z) this.put(cx + X * (cy + Y * cz), n, share, c, look, two);
    }
  }
  put(cell, n, share, c, { color, shine, own }, two) {
    let s = this.at[cell] - 1;
    if (s < 0) { s = this.count++; this.at[cell] = s + 1; this.cell[s] = cell; this.sum[s] = 0; this.area.fill(0, s * FACES, s * FACES + FACES); this.color.fill(0, s * 3, s * 3 + 3); this.shine.fill(0, s * 3, s * 3 + 3); }
    for (let k = 0; k < 3; k++) {
      const a = share * n[k] * n[k];
      this.area[s * FACES + k * 2 + (n[k] > 0 ? 0 : 1)] += a;
      if (two) this.area[s * FACES + k * 2 + (n[k] > 0 ? 1 : 0)] += a;
      this.color[s * 3 + k] += color[k] * c[k] * share; this.shine[s * 3 + k] += shine[k] * (own ? 1 : c[k]) * share;
    }
    this.sum[s] += share;
  }
  /** Turn sums into averages, and areas into how closed each face is. force makes up for what that leaves out of the glow: faces that lie behind each other in one cell, and those that count as closed already. */
  end(power) {
    for (let s = 0; s < this.count; s++) {
      const k = 1 / this.sum[s];
      for (let c = 0; c < 3; c++) { this.color[s * 3 + c] = Math.min(0.95, this.color[s * 3 + c] * k * power); this.shine[s * 3 + c] *= k; }
      for (let i = s * FACES; i < s * FACES + FACES; i++) { const a = this.area[i]; this.area[i] = Math.min(1, a * FULL); this.force[i] = a && a / this.area[i]; }
    }
  }
}
/** The part of a polygon on one side of a plane across axis k. */
function cut(poly, k, at, sign) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], da = (a[k] - at) * sign, db = (b[k] - at) * sign;
    if (da >= 0) out.push(a);
    if (da * db < 0) out.push(a.map((x, j) => x + (b[j] - x) * da / (da - db)));
  }
  return out;
}

const averages = new WeakMap();
/** The average linear colour of a picture. */
function average(bundle, name) {
  const img = name && getSprite(bundle, name);
  if (!img) return [1, 1, 1];
  if (averages.has(img)) return averages.get(img);
  const sum = [0, 0, 0, 0], step = Math.max(1, Math.floor(img.data.length / 4 / 4096)) * 4;
  for (let i = 0; i < img.data.length; i += step) { const a = img.data[i + 3] / 255; for (let c = 0; c < 3; c++) sum[c] += (img.data[i + c] / 255) ** 2 * a; sum[3] += a; }
  const out = sum.slice(0, 3).map((x) => x / (sum[3] || 1));
  averages.set(img, out);
  return out;
}
/** What a surface does to light that falls on it, and what it gives off itself. */
function lookOf(d, bundle) {
  const base = lin(d.color), tex = average(bundle, d.tex), color = base.map((x, i) => x * tex[i]), map = d.glowMap && average(bundle, d.glowMap);
  // own: the glow has a colour of its own, so the colours of the corners don't tint it.
  return { color, own: !!(d.glowColor || map), shine: (d.glowColor ? lin(d.glowColor) : map ? [1, 1, 1] : color).map((x, i) => x * (map ? map[i] : 1) * d.glow) };
}
