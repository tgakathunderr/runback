/**
 * Narrow phase. Every test reports contacts as {x, y, z, nx, ny, nz, s, id}:
 * a point, a normal from A to B, the separation (negative when overlapping), and
 * a feature id that stays the same between ticks so the solver can warm start.
 */
import { faces, boxFaces, boxEdges } from './boxes.js';

const LIP = 0.015; // seams and lips up to this size count as flat floor

const contact = (x, y, z, nx, ny, nz, s, id) => ({ x, y, z, nx, ny, nz, s, id });

/**
 * Best separating face of A against B; also the best face that points along `up`.
 * A face is given up as soon as one corner of B shows that it can't be the best.
 */
function faceQuery(A, B, up, margin) {
  let s = -Infinity, f = -1, us = -Infinity, uf = -1, near = 0;
  const { N, D } = A, { V } = B;
  for (let i = 0, k = 0; i < D.length; i++, k += 3) {
    const x = N[k], y = N[k + 1], z = N[k + 2], off = D[i], lifts = up !== null && Math.abs(x * up[0] + y * up[1] + z * up[2]) > 0.9, least = lifts && us < s ? us : s;
    let m = V[near] * x + V[near + 1] * y + V[near + 2] * z, at = near;
    for (let j = 0; j < V.length && m - off > least; j += 3) { const d = V[j] * x + V[j + 1] * y + V[j + 2] * z; if (d < m) { m = d; at = j; } }
    const d = m - off;
    if (!(d > least)) continue;
    if (d > margin) return null;
    if (d > s) { s = d; f = i; near = at; }
    if (lifts && d > us) { us = d; uf = i; }
  }
  return { s, f, us, uf };
}

/** Index of the corner that lies furthest along a direction. */
function furthest(V, x, y, z) {
  let m = -Infinity, at = 0;
  for (let i = 0; i < V.length; i += 3) { const d = V[i] * x + V[i + 1] * y + V[i + 2] * z; if (d > m) { m = d; at = i; } }
  return at;
}
/** How a pair of hulls parts across two of their edges; only the last answer is kept. */
const cross = { s: 0, i: 0, j: 0, x: 0, y: 0, z: 0 };
/**
 * Find the best separating direction across an edge of each, better than `best` by a little. False if one parts them by more than the margin.
 * The two corners that face each other rule out most directions at once: hulls are never further apart than two of their corners.
 */
function edgeQuery(A, B, best, margin) {
  const UA = A.U, UB = B.U, VA = A.V, VB = B.V, mx = -A.C[0] + B.C[0], my = -A.C[1] + B.C[1], mz = -A.C[2] + B.C[2];
  let a = furthest(VA, mx, my, mz), b = furthest(VB, -mx, -my, -mz), es = -Infinity, least = Math.min(margin, best);
  for (let i = 0; i < UA.length; i += 3) for (let j = 0; j < UB.length; j += 3) {
    let x = UA[i + 1] * UB[j + 2] - UA[i + 2] * UB[j + 1], y = UA[i + 2] * UB[j] - UA[i] * UB[j + 2], z = UA[i] * UB[j + 1] - UA[i + 1] * UB[j];
    const l = Math.sqrt(x * x + y * y + z * z);
    if (l < 1e-3) continue;
    const g = (x * mx + y * my + z * mz < 0 ? -1 : 1) / l;
    x *= g; y *= g; z *= g;
    let ma = -VA[a] * x - VA[a + 1] * y - VA[a + 2] * z, mb = VB[b] * x + VB[b + 1] * y + VB[b + 2] * z, na = a, nb = b;
    for (let k = 0; k < VB.length && mb + ma > least; k += 3) { const d = VB[k] * x + VB[k + 1] * y + VB[k + 2] * z; if (d < mb) { mb = d; nb = k; } }
    for (let k = 0; k < VA.length && mb + ma > least; k += 3) { const d = -VA[k] * x - VA[k + 1] * y - VA[k + 2] * z; if (d < ma) { ma = d; na = k; } }
    const s = mb + ma;
    if (!(s > least)) continue;
    if (s > margin) return false;
    a = na; b = nb; es = s; least = Math.min(margin, s);
    cross.s = s; cross.i = i / 3; cross.j = j / 3; cross.x = x; cross.y = y; cross.z = z;
  }
  if (es === -Infinity) cross.s = es;
  return true;
}

/** The first id of a contact across two edges; below it are those on a face, odd ones on a face of the second hull. */
const EDGES = 1e6;
/** How much better an edge must part two hulls than a face to be chosen, and how much better anything must when they touched along a face a tick ago. */
const STAY = 0.01, EDGE = 0.005;
/**
 * How two hulls touch. last is the id of a contact that they had a tick ago, or -1: they stay with a face while it is nearly the best.
 * Otherwise a box that lies on another flips between several points on the face and a single one across the edges, loses its balance each time, and never comes to rest.
 */
export function hullHull(A, B, margin, up, last = -1) {
  const boxes = !!A.H && !!B.H;
  if (!(boxes ? boxFaces(A, B, up, margin) : hullFaces(A, B, up, margin))) return [];
  const { as, af, aus, auf, bs, bf, bus, buf } = faces, best = Math.max(as, bs);
  // Sliding across the seam between two flush floors must not catch on the hidden side face.
  if (up && best > -LIP) {
    const lift = Math.max(aus, bus);
    if (lift > -LIP && lift < best) return aus >= bus ? clip(A, B, auf, margin, false) : clip(B, A, buf, margin, true);
  }
  const edge = best + (last < 0 ? EDGE : last < EDGES ? STAY : EDGE), second = last < 0 || last >= EDGES ? 0.0005 : last % 2 ? -STAY : STAY;
  if (!(boxes ? boxEdges(cross, edge, margin) : edgeQuery(A, B, edge, margin))) return [];
  if (cross.s > edge) return edgeContact(A, B, cross.i, cross.j, cross.x, cross.y, cross.z, cross.s);
  return as >= bs - second ? clip(A, B, af, margin, false) : clip(B, A, bf, margin, true);
}
/** What boxFaces finds, for hulls of any kind. */
function hullFaces(A, B, up, margin) {
  const a = faceQuery(A, B, up, margin), b = a && faceQuery(B, A, up, margin);
  if (!b) return false;
  faces.as = a.s; faces.af = a.f; faces.aus = a.us; faces.auf = a.uf; faces.bs = b.s; faces.bf = b.f; faces.bus = b.us; faces.buf = b.uf;
  return true;
}

function supportEdge(H, g, x, y, z, sign) {
  let best = -Infinity, e = 0;
  for (let i = 0; i < H.E.length; i++) {
    if (H.G[i] !== g) continue;
    const a = H.E[i][0] * 3, b = H.E[i][1] * 3, d = sign * ((H.V[a] + H.V[b]) * x + (H.V[a + 1] + H.V[b + 1]) * y + (H.V[a + 2] + H.V[b + 2]) * z);
    if (d > best) { best = d; e = i; }
  }
  return e;
}
function edgeContact(A, B, gi, gj, x, y, z, s) {
  const i = supportEdge(A, gi, x, y, z, 1), j = supportEdge(B, gj, x, y, z, -1);
  const [a, b] = A.E[i], [c, d] = B.E[j];
  const r = segSeg(A.V, a * 3, b * 3, B.V, c * 3, d * 3);
  return [contact((r[0] + r[3]) / 2, (r[1] + r[4]) / 2, (r[2] + r[5]) / 2, x, y, z, s, EDGES + i * 256 + j)];
}
/** Closest points of two segments: [ax, ay, az, bx, by, bz]. */
export function segSeg(P, p, p2, Q, q, q2) {
  const ux = P[p2] - P[p], uy = P[p2 + 1] - P[p + 1], uz = P[p2 + 2] - P[p + 2], wx = Q[q2] - Q[q], wy = Q[q2 + 1] - Q[q + 1], wz = Q[q2 + 2] - Q[q + 2];
  const rx = P[p] - Q[q], ry = P[p + 1] - Q[q + 1], rz = P[p + 2] - Q[q + 2];
  const a = ux * ux + uy * uy + uz * uz, e = wx * wx + wy * wy + wz * wz, f = wx * rx + wy * ry + wz * rz, c = ux * rx + uy * ry + uz * rz, b = ux * wx + uy * wy + uz * wz;
  const den = a * e - b * b, c01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
  if (e <= 1e-12) { const k = a > 1e-12 ? c01(-c / a) : 0; return [P[p] + ux * k, P[p + 1] + uy * k, P[p + 2] + uz * k, Q[q], Q[q + 1], Q[q + 2]]; }
  let s = a > 1e-12 && den > 1e-12 * a * e ? c01((b * f - c * e) / den) : 0, t = (b * s + f) / e;
  if (t < 0) { t = 0; s = a > 1e-12 ? c01(-c / a) : 0; } else if (t > 1) { t = 1; s = a > 1e-12 ? c01((b - c) / a) : 0; }
  return [P[p] + ux * s, P[p + 1] + uy * s, P[p + 2] + uz * s, Q[q] + wx * t, Q[q + 1] + wy * t, Q[q + 2] + wz * t];
}

/** Corners of a face while it is cut to size, four numbers each: where it is and which it is. Cutting adds at most one per side. */
const POLY = new Float64Array(4 * 512), CUT = new Float64Array(4 * 512);
/** Clip B's most opposed face against the sides of A's face f. */
function clip(A, B, f, margin, flip) {
  const nx = A.N[f * 3], ny = A.N[f * 3 + 1], nz = A.N[f * 3 + 2];
  let g = 0, gd = Infinity;
  for (let i = 0, k = 0; i < B.D.length; i++, k += 3) {
    const d = B.N[k] * nx + B.N[k + 1] * ny + B.N[k + 2] * nz;
    if (d < gd - 1e-9) { gd = d; g = i; }
  }
  let from = POLY, to = CUT, n = 0;
  for (const i of B.F[g]) { from[n] = B.V[i * 3]; from[n + 1] = B.V[i * 3 + 1]; from[n + 2] = B.V[i * 3 + 2]; from[n + 3] = i; n += 4; }
  const loop = A.F[f];
  for (let e = 0; e < loop.length && n; e++) {
    const a = loop[e] * 3, b = loop[(e + 1) % loop.length] * 3;
    const ex = A.V[b] - A.V[a], ey = A.V[b + 1] - A.V[a + 1], ez = A.V[b + 2] - A.V[a + 2];
    const sx = ey * nz - ez * ny, sy = ez * nx - ex * nz, sz = ex * ny - ey * nx, off = sx * A.V[a] + sy * A.V[a + 1] + sz * A.V[a + 2], first = from[0] * sx + from[1] * sy + from[2] * sz - off;
    let m = 0, dp = first;
    for (let p = 0; p < n; p += 4) {
      const q = p + 4 < n ? p + 4 : 0, dq = q ? from[q] * sx + from[q + 1] * sy + from[q + 2] * sz - off : first;
      if (dp <= 0) { to[m] = from[p]; to[m + 1] = from[p + 1]; to[m + 2] = from[p + 2]; to[m + 3] = from[p + 3]; m += 4; }
      if (dp * dq < 0) {
        const t = dp / (dp - dq);
        to[m] = from[p] + (from[q] - from[p]) * t; to[m + 1] = from[p + 1] + (from[q + 1] - from[p + 1]) * t; to[m + 2] = from[p + 2] + (from[q + 2] - from[p + 2]) * t; to[m + 3] = 64 + e * 64 + (from[p + 3] % 64);
        m += 4;
      }
      dp = dq;
    }
    const cut = to; to = from; from = cut; n = m;
  }
  let pts = [];
  for (let p = 0; p < n; p += 4) {
    const x = from[p], y = from[p + 1], z = from[p + 2], s = x * nx + y * ny + z * nz - A.D[f];
    if (s <= margin) pts.push(contact(x - nx * s / 2, y - ny * s / 2, z - nz * s / 2, flip ? -nx : nx, flip ? -ny : ny, flip ? -nz : nz, s, from[p + 3] * 2 + (flip ? 1 : 0)));
  }
  if (pts.length > 4) pts = reduce(pts, nx, ny, nz);
  return pts;
}
/** Keep the four points that support the widest area. */
function reduce(pts, nx, ny, nz) {
  const pick = (score) => {
    let b = 0, bs = -Infinity;
    pts.forEach((p, i) => { const s = score(p); if (s > bs + 1e-12) { bs = s; b = i; } });
    return pts[b];
  };
  const a = pick((p) => -p.s), b = pick((p) => (p.x - a.x) ** 2 + (p.y - a.y) ** 2 + (p.z - a.z) ** 2);
  const area = (p) => {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, wx = p.x - a.x, wy = p.y - a.y, wz = p.z - a.z;
    return (uy * wz - uz * wy) * nx + (uz * wx - ux * wz) * ny + (ux * wy - uy * wx) * nz;
  };
  return [...new Set([a, b, pick(area), pick((p) => -area(p))])];
}

/** Closest point on a hull's surface to an outside point. */
function closestOnHull(H, x, y, z) {
  let best = Infinity, bx = 0, by = 0, bz = 0;
  for (let i = 0, k = 0; i < H.D.length; i++, k += 3) {
    const nx = H.N[k], ny = H.N[k + 1], nz = H.N[k + 2], s = x * nx + y * ny + z * nz - H.D[i];
    if (s <= 0) continue;
    const loop = H.F[i], px = x - nx * s, py = y - ny * s, pz = z - nz * s;
    let inside = true;
    for (let e = 0; e < loop.length; e++) {
      const a = loop[e] * 3, b = loop[(e + 1) % loop.length] * 3, ex = H.V[b] - H.V[a], ey = H.V[b + 1] - H.V[a + 1], ez = H.V[b + 2] - H.V[a + 2], wx = px - H.V[a], wy = py - H.V[a + 1], wz = pz - H.V[a + 2];
      if ((ey * nz - ez * ny) * wx + (ez * nx - ex * nz) * wy + (ex * ny - ey * nx) * wz <= 0) continue;
      inside = false;
      const l = ex * ex + ey * ey + ez * ez, t = Math.max(0, Math.min(1, (wx * ex + wy * ey + wz * ez) / l));
      const qx = H.V[a] + ex * t, qy = H.V[a + 1] + ey * t, qz = H.V[a + 2] + ez * t, d = (x - qx) ** 2 + (y - qy) ** 2 + (z - qz) ** 2;
      if (d < best) { best = d; bx = qx; by = qy; bz = qz; }
    }
    if (inside) return [px, py, pz, s];
  }
  return [bx, by, bz, Math.sqrt(best)];
}
function deepestFace(H, x, y, z) {
  let s = -Infinity, f = 0;
  for (let i = 0, k = 0; i < H.D.length; i++, k += 3) {
    const d = x * H.N[k] + y * H.N[k + 1] + z * H.N[k + 2] - H.D[i];
    if (d > s) { s = d; f = i; }
  }
  return [s, f];
}

/** Hull A against sphere B. */
export function hullSphere(H, x, y, z, r, margin) {
  const [s, f] = deepestFace(H, x, y, z);
  if (s > r + margin) return [];
  if (s <= 1e-9) {
    const nx = H.N[f * 3], ny = H.N[f * 3 + 1], nz = H.N[f * 3 + 2];
    return [contact(x - nx * s, y - ny * s, z - nz * s, nx, ny, nz, s - r, 0)];
  }
  const c = closestOnHull(H, x, y, z), d = c[3];
  if (d > r + margin || d < 1e-12) return [];
  return [contact(c[0], c[1], c[2], (x - c[0]) / d, (y - c[1]) / d, (z - c[2]) / d, d - r, 0)];
}

/** Hull A against capsule B (segment P[0..2]..P[3..5], radius r). */
export function hullCapsule(H, P, r, margin) {
  let fs = -Infinity, ff = 0;
  for (let i = 0, k = 0; i < H.D.length; i++, k += 3) {
    const a = P[0] * H.N[k] + P[1] * H.N[k + 1] + P[2] * H.N[k + 2], b = P[3] * H.N[k] + P[4] * H.N[k + 1] + P[5] * H.N[k + 2], d = Math.min(a, b) - H.D[i];
    if (d > r + margin) return [];
    if (d > fs) { fs = d; ff = i; }
  }
  // Closest approach between the segment and the hull surface.
  let best = Infinity, B = null, inside = false;
  for (let e = 0; e < 6; e += 3) {
    if (deepestFace(H, P[e], P[e + 1], P[e + 2])[0] <= 1e-9) { inside = true; continue; }
    const c = closestOnHull(H, P[e], P[e + 1], P[e + 2]);
    if (c[3] < best) { best = c[3]; B = [c[0], c[1], c[2], P[e], P[e + 1], P[e + 2]]; }
  }
  for (const [a, b] of H.E) {
    const c = segSeg(H.V, a * 3, b * 3, P, 0, 3), d = Math.sqrt((c[0] - c[3]) ** 2 + (c[1] - c[4]) ** 2 + (c[2] - c[5]) ** 2);
    if (d < best - 1e-9) { best = d; B = c; }
  }
  let nx = H.N[ff * 3], ny = H.N[ff * 3 + 1], nz = H.N[ff * 3 + 2];
  const pierced = inside || best < 1e-6 || (fs <= 0 && segmentEnters(H, P));
  if (!pierced) {
    if (best > r + margin) return [];
    const mx = (B[3] - B[0]) / best, my = (B[4] - B[1]) / best, mz = (B[5] - B[2]) / best;
    if (mx * nx + my * ny + mz * nz < 0.995) return [contact(B[0], B[1], B[2], mx, my, mz, best - r, 0)];
  }
  // Lying along (or pushed through) a face: clip the segment to it for two stable points.
  let t0 = 0, t1 = 1;
  const loop = H.F[ff], dx = P[3] - P[0], dy = P[4] - P[1], dz = P[5] - P[2];
  for (let e = 0; e < loop.length; e++) {
    const a = loop[e] * 3, b = loop[(e + 1) % loop.length] * 3, ex = H.V[b] - H.V[a], ey = H.V[b + 1] - H.V[a + 1], ez = H.V[b + 2] - H.V[a + 2];
    const sx = ey * nz - ez * ny, sy = ez * nx - ex * nz, sz = ex * ny - ey * nx;
    const p = (P[0] - H.V[a]) * sx + (P[1] - H.V[a + 1]) * sy + (P[2] - H.V[a + 2]) * sz, d = dx * sx + dy * sy + dz * sz;
    if (Math.abs(d) < 1e-12) { if (p > 1e-9 && !pierced) return B ? [contact(B[0], B[1], B[2], nx, ny, nz, best - r, 0)] : []; continue; }
    if (d > 0) t1 = Math.min(t1, -p / d); else t0 = Math.max(t0, -p / d);
  }
  if (t0 > t1) { if (pierced) { t0 = 0; t1 = 1; } else return [contact(B[0], B[1], B[2], nx, ny, nz, best - r, 0)]; }
  const out = [];
  for (const [t, id] of t1 - t0 < 1e-4 ? [[t0, 1]] : [[t0, 1], [t1, 2]]) {
    const x = P[0] + dx * t, y = P[1] + dy * t, z = P[2] + dz * t, s = x * nx + y * ny + z * nz - H.D[ff];
    if (s - r <= margin) out.push(contact(x - nx * s, y - ny * s, z - nz * s, nx, ny, nz, s - r, id));
  }
  return out;
}
function segmentEnters(H, P) {
  let t0 = 0, t1 = 1;
  for (let i = 0, k = 0; i < H.D.length; i++, k += 3) {
    const a = P[0] * H.N[k] + P[1] * H.N[k + 1] + P[2] * H.N[k + 2] - H.D[i], b = P[3] * H.N[k] + P[4] * H.N[k + 1] + P[5] * H.N[k + 2] - H.D[i];
    if (a > 0 && b > 0) return false;
    if (a > 0) t0 = Math.max(t0, a / (a - b)); else if (b > 0) t1 = Math.min(t1, a / (a - b));
  }
  return t0 < t1 - 1e-9;
}

/** Two rounded segments (spheres have zero-length ones). */
export function capsuleCapsule(P, r1, Q, r2, margin) {
  const c = segSeg(P, 0, 3, Q, 0, 3), r = r1 + r2;
  const make = (a, id) => {
    let x = a[3] - a[0], y = a[4] - a[1], z = a[5] - a[2];
    const d = Math.sqrt(x * x + y * y + z * z);
    if (d > r + margin) return null;
    if (d < 1e-9) { x = 0; y = 1; z = 0; } else { x /= d; y /= d; z /= d; }
    const k = r1 + (d - r) / 2;
    return contact(a[0] + x * k, a[1] + y * k, a[2] + z * k, x, y, z, d - r, id);
  };
  const u = [P[3] - P[0], P[4] - P[1], P[5] - P[2]], w = [Q[3] - Q[0], Q[4] - Q[1], Q[5] - Q[2]];
  const lu = Math.sqrt(u[0] ** 2 + u[1] ** 2 + u[2] ** 2), lw = Math.sqrt(w[0] ** 2 + w[1] ** 2 + w[2] ** 2);
  if (lu > 1e-6 && lw > 1e-6 && Math.abs(u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) > 0.998 * lu * lw) {
    // Parallel: one contact at each end of the overlap keeps a log from teetering on another.
    const proj = (x, y, z) => ((x - P[0]) * u[0] + (y - P[1]) * u[1] + (z - P[2]) * u[2]) / (lu * lu);
    const a = proj(Q[0], Q[1], Q[2]), b = proj(Q[3], Q[4], Q[5]), t0 = Math.max(0, Math.min(a, b)), t1 = Math.min(1, Math.max(a, b));
    if (t1 - t0 > 0.01) return [t0, t1].map((t, i) => {
      const p = [P[0] + u[0] * t, P[1] + u[1] * t, P[2] + u[2] * t], g = segSeg([...p, ...p], 0, 3, Q, 0, 3);
      return make(g, i + 1);
    }).filter(Boolean);
  }
  const m = make(c, 0);
  return m ? [m] : [];
}

/** Closest point on a triangle (world positions in T[0..8]). */
function closestOnTri(T, x, y, z) {
  const H = T;
  let best = Infinity, bx = 0, by = 0, bz = 0, inside = true;
  const nx = H.N[0], ny = H.N[1], nz = H.N[2], s = x * nx + y * ny + z * nz - H.D[0], px = x - nx * s, py = y - ny * s, pz = z - nz * s;
  for (let e = 0; e < 3; e++) {
    const a = e * 3, b = ((e + 1) % 3) * 3, ex = H.V[b] - H.V[a], ey = H.V[b + 1] - H.V[a + 1], ez = H.V[b + 2] - H.V[a + 2], wx = px - H.V[a], wy = py - H.V[a + 1], wz = pz - H.V[a + 2];
    if ((ey * nz - ez * ny) * wx + (ez * nx - ex * nz) * wy + (ex * ny - ey * nx) * wz <= 0) continue;
    inside = false;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey + wz * ez) / (ex * ex + ey * ey + ez * ez || 1)));
    const qx = H.V[a] + ex * t, qy = H.V[a + 1] + ey * t, qz = H.V[a + 2] + ez * t, d = (x - qx) ** 2 + (y - qy) ** 2 + (z - qz) ** 2;
    if (d < best) { best = d; bx = qx; by = qy; bz = qz; }
  }
  return inside ? [px, py, pz, s, true] : [bx, by, bz, s, false];
}
/** Triangle A against sphere B. One-sided; edge normals snap to the face so terrain feels smooth. */
export function triSphere(T, x, y, z, r, margin, id) {
  const c = closestOnTri(T, x, y, z), s = c[3], nx = T.N[0], ny = T.N[1], nz = T.N[2];
  if (s > r + margin || s < -r) return [];
  if (c[4]) return [contact(c[0], c[1], c[2], nx, ny, nz, s - r, id)];
  const dx = x - c[0], dy = y - c[1], dz = z - c[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d > r + margin || d < 1e-9 || s < 0) return [];
  const g = (dx * nx + dy * ny + dz * nz) / d;
  if (g > 0.5) return s - r <= margin ? [contact(c[0], c[1], c[2], nx, ny, nz, d - r, id)] : [];
  return [contact(c[0], c[1], c[2], dx / d, dy / d, dz / d, d - r, id)];
}
export function triHull(T, H, margin, id) {
  return hullHull(T, H, margin, null).filter((c) => c.nx * T.N[0] + c.ny * T.N[1] + c.nz * T.N[2] > 0.3).map((c) => ({ ...c, id: c.id + id * 4096 }));
}
