import { sin, cos, PI } from '../core/math.js';

/**
 * Convex hull: flat world-ready arrays. V vertices, N face normals, D face plane
 * offsets, F vertex loops (counter-clockwise from outside), E edges, U unique edge directions.
 */
export function makeHull(points, faces) {
  const V = Float64Array.from(points.flat()), N = [], D = [], F = [], seen = new Map();
  for (const loop of faces) {
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i] * 3, b = loop[(i + 1) % loop.length] * 3;
      nx += (V[a + 1] - V[b + 1]) * (V[a + 2] + V[b + 2]); ny += (V[a + 2] - V[b + 2]) * (V[a] + V[b]); nz += (V[a] - V[b]) * (V[a + 1] + V[b + 1]);
      const k = loop[i] < loop[(i + 1) % loop.length] ? `${loop[i]},${loop[(i + 1) % loop.length]}` : `${loop[(i + 1) % loop.length]},${loop[i]}`;
      if (!seen.has(k)) seen.set(k, k.split(',').map(Number));
    }
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1, p = loop[0] * 3;
    N.push(nx / l, ny / l, nz / l); D.push((nx * V[p] + ny * V[p + 1] + nz * V[p + 2]) / l); F.push(loop);
  }
  const E = [...seen.values()], U = [], G = [];
  for (const [a, b] of E) {
    let x = V[b * 3] - V[a * 3], y = V[b * 3 + 1] - V[a * 3 + 1], z = V[b * 3 + 2] - V[a * 3 + 2];
    const l = Math.sqrt(x * x + y * y + z * z) || 1; x /= l; y /= l; z /= l;
    let g = -1;
    for (let i = 0; i < U.length; i += 3) if (Math.abs(U[i] * x + U[i + 1] * y + U[i + 2] * z) > 0.99999) { g = i / 3; break; }
    if (g < 0) { g = U.length / 3; U.push(x, y, z); }
    G.push(g);
  }
  return { V, N: Float64Array.from(N), D: Float64Array.from(D), F, E, U: Float64Array.from(U), G };
}

/** A box also says its half sizes, H, by which two of them are compared quickly. */
export const boxHull = (x, y, z) => ({ ...makeHull(
  [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]],
  [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]]), H: [x, y, z] });

const ring = (n, rx, y, rz) => Array.from({ length: n }, (_, i) => [cos(i / n * 2 * PI) * rx, y, sin(i / n * 2 * PI) * rz]);
export function cylinderHull(rx, hy, rz, n = 12) {
  const pts = [...ring(n, rx, -hy, rz), ...ring(n, rx, hy, rz)], idx = [...Array(n).keys()];
  return makeHull(pts, [idx, idx.map((i) => 2 * n - 1 - i), ...idx.map((i) => [i, i + n, (i + 1) % n + n, (i + 1) % n])]);
}
export function coneHull(rx, hy, rz, n = 12) {
  const idx = [...Array(n).keys()];
  return makeHull([...ring(n, rx, -hy, rz), [0, hy, 0]], [idx, ...idx.map((i) => [i, n, (i + 1) % n])]);
}
/** A ramp: full height at -z, zero at +z. */
export const wedgeHull = (x, y, z) => makeHull(
  [[-x, -y, -z], [x, -y, -z], [x, -y, z], [-x, -y, z], [-x, y, -z], [x, y, -z]],
  [[0, 1, 2, 3], [0, 4, 5, 1], [3, 2, 5, 4], [0, 3, 4], [1, 5, 2]]);

/** Convex hull of a point cloud, simplified to its extremes along 26 directions. */
export function cloudHull(points) {
  const keep = new Set();
  for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
    if (!x && !y && !z) continue;
    let best = 0, bd = -Infinity;
    points.forEach((p, i) => { const d = p[0] * x + p[1] * y + p[2] * z; if (d > bd + 1e-9) { bd = d; best = i; } });
    keep.add(best);
  }
  const P = [...keep].map((i) => points[i]).filter((p, i, a) => a.findIndex((o) => Math.abs(o[0] - p[0]) + Math.abs(o[1] - p[1]) + Math.abs(o[2] - p[2]) < 1e-6) === i);
  const planes = [];
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) for (let k = j + 1; k < P.length; k++) {
    const a = P[i], u = P[j].map((c, m) => c - a[m]), w = P[k].map((c, m) => c - a[m]);
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]);
    if (l < 1e-9) continue;
    n = n.map((c) => c / l);
    const ds = P.map((p) => (p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1] + (p[2] - a[2]) * n[2]);
    const hi = Math.max(...ds), lo = Math.min(...ds);
    if (hi > 1e-6 && lo < -1e-6) continue;
    if (hi > 1e-6) n = n.map((c) => -c);
    if (planes.some((q) => q.n[0] * n[0] + q.n[1] * n[1] + q.n[2] * n[2] > 0.99999)) continue;
    planes.push({ n, on: P.map((_, m) => m).filter((m) => Math.abs(ds[m]) < 1e-6) });
  }
  if (planes.length < 4) return null;
  const loops = planes.map(({ n, on }) => {
    const c = [0, 1, 2].map((m) => on.reduce((s, i) => s + P[i][m], 0) / on.length);
    const u = P[on[0]].map((x, m) => x - c[m]), w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const key = (i) => {
      const d = P[i].map((x, m) => x - c[m]), a = d[0] * u[0] + d[1] * u[1] + d[2] * u[2], b = d[0] * w[0] + d[1] * w[1] + d[2] * w[2], r = Math.abs(a) + Math.abs(b) || 1;
      return b >= 0 ? 1 - a / r : 3 + a / r;
    };
    return [...on].sort((a, b) => key(a) - key(b));
  });
  return makeHull(P, loops);
}

/** Merge solid tiles into as few boxes as possible: runs first, then equal runs stacked. */
export function tileBoxes(t) {
  const cols = Math.max(0, ...t.rows.map((r) => r.length)), R = t.rows.length;
  const kind = (c, r) => {
    const ch = t.rows[r]?.[c], d = ch && t.legend[ch];
    return !d || d.prefab || d.solid === false ? null : t.plane === 'xz' ? d.height ?? t.depth : 1;
  };
  const used = new Set(), out = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < cols; c++) {
    const k = kind(c, r);
    if (k === null || used.has(r * cols + c)) continue;
    let w = 1, h = 1;
    while (c + w < cols && kind(c + w, r) === k && !used.has(r * cols + c + w)) w++;
    grow: for (; r + h < R; h++) for (let i = 0; i < w; i++) if (kind(c + i, r + h) !== k || used.has((r + h) * cols + c + i)) break grow;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) used.add((r + y) * cols + c + x);
    const s = t.tile;
    out.push(t.plane === 'xy'
      ? { c: [(c + w / 2) * s, (R - r - h / 2) * s, 0], h: [w * s / 2, h * s / 2, t.depth / 2] }
      : { c: [(c + w / 2) * s, k / 2, (r + h / 2) * s], h: [w * s / 2, k / 2, h * s / 2] });
  }
  return out;
}

/** Triangle soup with an x/z grid, for static level geometry. */
export function triMesh(positions, indices, scale) {
  const P = Float64Array.from(positions, (x, i) => x * scale[i % 3]), n = indices.length / 3, lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) {
    lo[0] = Math.min(lo[0], P[i]);
    hi[0] = Math.max(hi[0], P[i]);
    lo[1] = Math.min(lo[1], P[i + 2]);
    hi[1] = Math.max(hi[1], P[i + 2]);
  }
  const g = Math.max(1, Math.min(64, Math.ceil(Math.sqrt(n / 2)))), cw = (hi[0] - lo[0]) / g || 1, cd = (hi[1] - lo[1]) / g || 1, cells = Array.from({ length: g * g }, () => []);
  const at = (x, m, c) => Math.max(0, Math.min(g - 1, Math.floor((x - m) / c)));
  for (let t = 0; t < n; t++) {
    const xs = [0, 1, 2].map((k) => P[indices[t * 3 + k] * 3]), zs = [0, 1, 2].map((k) => P[indices[t * 3 + k] * 3 + 2]);
    for (let x = at(Math.min(...xs), lo[0], cw); x <= at(Math.max(...xs), lo[0], cw); x++) for (let z = at(Math.min(...zs), lo[1], cd); z <= at(Math.max(...zs), lo[1], cd); z++) cells[z * g + x].push(t);
  }
  return { P, I: indices, n, query(x0, z0, x1, z1) {
    const out = new Set();
    for (let x = at(x0, lo[0], cw); x <= at(x1, lo[0], cw); x++) for (let z = at(z0, lo[1], cd); z <= at(z1, lo[1], cd); z++) for (const t of cells[z * g + x]) out.add(t);
    return [...out].sort((a, b) => a - b);
  } };
}

/** Transform a local hull into world space. */
export function placeHull(h, p, q, out) {
  const [x, y, z, w] = q;
  const m0 = 1 - 2 * (y * y + z * z), m1 = 2 * (x * y + z * w), m2 = 2 * (x * z - y * w), m3 = 2 * (x * y - z * w), m4 = 1 - 2 * (x * x + z * z), m5 = 2 * (y * z + x * w), m6 = 2 * (x * z + y * w), m7 = 2 * (y * z - x * w), m8 = 1 - 2 * (x * x + y * y);
  const o = out || { V: new Float64Array(h.V.length), N: new Float64Array(h.N.length), D: new Float64Array(h.D.length), U: new Float64Array(h.U.length), C: new Float64Array(3), F: h.F, E: h.E, G: h.G, H: h.H || null };
  const rot = (src, dst, tx, ty, tz) => {
    for (let i = 0; i < src.length; i += 3) {
      const a = src[i], b = src[i + 1], c = src[i + 2];
      dst[i] = m0 * a + m3 * b + m6 * c + tx; dst[i + 1] = m1 * a + m4 * b + m7 * c + ty; dst[i + 2] = m2 * a + m5 * b + m8 * c + tz;
    }
  };
  rot(h.V, o.V, p[0], p[1], p[2]); rot(h.N, o.N, 0, 0, 0); rot(h.U, o.U, 0, 0, 0);
  for (let i = 0; i < h.D.length; i++) o.D[i] = h.D[i] + o.N[i * 3] * p[0] + o.N[i * 3 + 1] * p[1] + o.N[i * 3 + 2] * p[2];
  middle(o);
  return o;
}
/** Note where the middle of a hull's corners is. */
export function middle(o) {
  const { V, C } = o, n = V.length / 3;
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < V.length; i += 3) { x += V[i]; y += V[i + 1]; z += V[i + 2]; }
  C[0] = x / n; C[1] = y / n; C[2] = z / n;
}
