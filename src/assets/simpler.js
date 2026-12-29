import { meshBounds } from './mesh.js';

/** Cells along the longest side of a model, from coarse to fine. */
const GRIDS = [8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256];
/** Pictures are taken to have this many lines, so that a big screen loses nothing. A cell may be this many pixels wide. */
const LINES = 1440, FINE = 2;
/** Models with fewer triangles stay as they are, and so do those that would hardly get simpler. */
const FEW = 200, WORTH = 0.7;
/** With more cells than this, three of them don't fit into one number. */
const MANY = 200000;

const made = new WeakMap();
/**
 * A model with as much detail as can be seen when it is so many pixels wide:
 * {mesh, groups, name}, or null if the model itself is right. Points that share a
 * cell of a grid become one, which nobody can tell once the cells are as small as pixels.
 */
export function simpler(mesh, pixels) {
  const grid = GRIDS.find((n) => pixels <= n * FINE), count = mesh.indices.length / 3;
  if (!grid || count < Math.max(FEW, grid * grid)) return null;
  if (!made.has(mesh)) made.set(mesh, new Map());
  const known = made.get(mesh);
  if (!known.has(grid)) { const less = merge(mesh, grid); known.set(grid, less.mesh.indices.length / 3 <= count * WORTH ? less : null); }
  return known.get(grid);
}
/** How many pixels wide a ball is in the picture of a frame. */
export function pixelsAcross({ proj, eye, cam }, [x, y, z], r) {
  const away = cam.ortho > 0 ? 1 : Math.sqrt((x - eye[0]) ** 2 + (y - eye[1]) ** 2 + (z - eye[2]) ** 2) - r;
  return away <= 0 ? Infinity : r * proj[5] * LINES / away;
}

/** Points with a different place in the texture or facing another way keep their own looks, but share their cell's position, so no gaps open. */
function kindOf({ normals: N, uvs: U }, i) {
  const u = Math.floor(U[i * 2] * 4) & 31, v = Math.floor(U[i * 2 + 1] * 4) & 31;
  return ((u << 5 | v) << 3) | (N[i * 3] < 0 ? 1 : 0) | (N[i * 3 + 1] < 0 ? 2 : 0) | (N[i * 3 + 2] < 0 ? 4 : 0);
}
/** The bone that moves a point most, or 0 in meshes without a skeleton. Limbs that touch must not become one, or they would tear apart in motion. */
function boneOf({ joints: J, weights: W }, i) {
  if (!J) return 0;
  let most = 0;
  for (let k = 1; k < 4; k++) if (W[i * 4 + k] > W[i * 4 + most]) most = k;
  return J[i * 4 + most];
}
/** Put the points of a mesh into cells, one for each bone in it: which cell and which new point each belongs to, the cells' middles and the first point in each. */
function sort(mesh, grid) {
  const { lo, hi } = meshBounds(mesh), P = mesh.positions, count = P.length / 3, side = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / grid || 1;
  const cells = new Map(), points = new Map(), cellOf = new Int32Array(count), pointOf = new Int32Array(count), first = [], middle = [], lead = [];
  for (let i = 0; i < count; i++) {
    const at = [0, 1, 2].reduce((n, k) => n * 512 + Math.floor((P[i * 3 + k] - lo[k]) / side), boneOf(mesh, i));
    if (!cells.has(at)) { cells.set(at, cells.size); middle.push([0, 0, 0, 0]); lead.push(i); }
    const c = cellOf[i] = cells.get(at), m = middle[c], key = c * 8192 + kindOf(mesh, i);
    for (let k = 0; k < 3; k++) m[k] += P[i * 3 + k];
    m[3]++;
    if (!points.has(key)) { points.set(key, first.length); first.push(i); }
    pointOf[i] = points.get(key);
  }
  return { cellOf, pointOf, first, lead, middle: middle.map(([x, y, z, n]) => [x / n, y / n, z / n]) };
}
/** Whether the same triangle, facing the same way, was there before. */
function twice(seen, a, b, c, n) {
  const [x, y, z] = a < b && a < c ? [a, b, c] : b < c ? [b, c, a] : [c, a, b], key = (x * n + y) * n + z;
  if (n > MANY || !seen.has(key)) { seen.add(key); return false; }
  return true;
}
function merge(mesh, grid) {
  const { cellOf, pointOf, first, lead, middle } = sort(mesh, grid), I = mesh.indices, list = [], groups = [];
  for (const [at, count, k] of mesh.groups || [[0, I.length, -1]]) {
    const from = list.length, seen = new Set();
    for (let i = at; i < at + count; i += 3) {
      const [a, b, c] = [cellOf[I[i]], cellOf[I[i + 1]], cellOf[I[i + 2]]];
      if (a === b || b === c || a === c || twice(seen, a, b, c, middle.length)) continue;
      list.push(pointOf[I[i]], pointOf[I[i + 1]], pointOf[I[i + 2]]);
    }
    groups.push([from, list.length - from, k]);
  }
  const pick = (data, n, from) => Float32Array.from({ length: from.length * n }, (_, i) => data[from[Math.floor(i / n)] * n + i % n]), holds = first.map((i) => lead[cellOf[i]]);
  const positions = Float32Array.from({ length: first.length * 3 }, (_, i) => middle[cellOf[first[Math.floor(i / 3)]]][i % 3]);
  const looks = Object.fromEntries([['normals', 3, first], ['uvs', 2, first], ['colors', 3, first], ['joints', 4, holds], ['weights', 4, holds]].filter(([k]) => mesh[k]).map(([k, n, from]) => [k, pick(mesh[k], n, from)]));
  return { mesh: { positions, ...looks, indices: Uint32Array.from(list) }, groups, name: `~${grid}` };
}
