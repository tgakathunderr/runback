/**
 * How two boxes part. Any two hulls can be compared corner by corner, but most things in a game are boxes, and for those
 * three axes and half a size say the same in a fraction of the time. The faces and edges found are numbered as in boxHull.
 */
const AXIS = [2, 1, 0], EDGE_AXIS = [1, 0, 2]; // the axis of a pair of faces, and of a group of edges
/** What the last call of boxFaces found: the best face of A and of B with how far it parts them, then the best that points along up. */
export const faces = { as: 0, af: 0, aus: 0, auf: 0, bs: 0, bf: 0, bus: 0, buf: 0 };
/** Turn of B as seen from A, the way from A to B along the axes of A, half the sizes. Both functions work on them. */
const R = new Float64Array(9), Q = new Float64Array(9), t = new Float64Array(3);
let ha = null, hb = null, A = null, B = null;
/** Where the direction of an axis starts in a box's list of normals. */
const normalOf = (axis) => (5 - axis * 2) * 3;

/** Find the faces of each that part them best. False if one parts them by more than the margin. */
export function boxFaces(a, b, up, margin) {
  A = a; B = b; ha = a.H; hb = b.H;
  const dx = b.C[0] - a.C[0], dy = b.C[1] - a.C[1], dz = b.C[2] - a.C[2], N = a.N, M = b.N;
  for (let i = 0; i < 3; i++) {
    const n = normalOf(i), x = N[n], y = N[n + 1], z = N[n + 2];
    t[i] = dx * x + dy * y + dz * z;
    for (let j = 0; j < 3; j++) { const m = normalOf(j), r = x * M[m] + y * M[m + 1] + z * M[m + 2]; R[i * 3 + j] = r; Q[i * 3 + j] = r < 0 ? -r : r; }
  }
  let s = -Infinity, f = -1, us = -Infinity, uf = -1;
  for (let k = 0; k < 3; k++) {
    const i = AXIS[k], r = i * 3, off = t[i], d = (off < 0 ? -off : off) - ha[i] - hb[0] * Q[r] - hb[1] * Q[r + 1] - hb[2] * Q[r + 2];
    if (d > margin) return false;
    const face = k * 2 + (off > 0 ? 1 : 0), n = normalOf(i);
    if (d > s) { s = d; f = face; }
    if (up !== null && d > us && Math.abs(N[n] * up[0] + N[n + 1] * up[1] + N[n + 2] * up[2]) > 0.9) { us = d; uf = face; }
  }
  faces.as = s; faces.af = f; faces.aus = us; faces.auf = uf;
  s = us = -Infinity; f = uf = -1;
  for (let k = 0; k < 3; k++) {
    const j = AXIS[k], n = normalOf(j), off = dx * M[n] + dy * M[n + 1] + dz * M[n + 2], d = (off < 0 ? -off : off) - hb[j] - ha[0] * Q[j] - ha[1] * Q[3 + j] - ha[2] * Q[6 + j];
    if (d > margin) return false;
    const face = k * 2 + (off < 0 ? 1 : 0);
    if (d > s) { s = d; f = face; }
    if (up !== null && d > us && Math.abs(M[n] * up[0] + M[n + 1] * up[1] + M[n + 2] * up[2]) > 0.9) { us = d; uf = face; }
  }
  faces.bs = s; faces.bf = f; faces.bus = us; faces.buf = uf;
  return true;
}

/** After boxFaces, find the direction across an edge of each that parts them better than best, for cross. False if one parts them by more than the margin. */
export function boxEdges(cross, best, margin) {
  let least = Math.min(margin, best), bi = -1, bj = -1, turn = 1;
  for (let gi = 0; gi < 3; gi++) for (let gj = 0; gj < 3; gj++) {
    const i = EDGE_AXIS[gi], j = EDGE_AXIS[gj], i1 = (i + 1) % 3, i2 = (i + 2) % 3, j1 = (j + 1) % 3, j2 = (j + 2) % 3, p = i1 * 3 + j, q = i2 * 3 + j;
    const way = t[i2] * R[p] - t[i1] * R[q], gap = (way < 0 ? -way : way) - ha[i1] * Q[q] - ha[i2] * Q[p] - hb[j1] * Q[i * 3 + j2] - hb[j2] * Q[i * 3 + j1];
    if (gap <= (least < 0 ? least : 0)) continue; // the direction is no longer than 1 yet, which would only make it worse
    const l = Math.sqrt(R[p] * R[p] + R[q] * R[q]);
    if (l < 1e-3) continue;
    const s = gap / l;
    if (!(s > least)) continue;
    if (s > margin) return false;
    least = s; bi = gi; bj = gj; turn = (way < 0 ? -1 : 1) / l;
  }
  cross.s = bi < 0 ? -Infinity : least;
  if (bi < 0) return true;
  const n = normalOf(EDGE_AXIS[bi]), m = normalOf(EDGE_AXIS[bj]), N = A.N, M = B.N;
  cross.i = bi; cross.j = bj;
  cross.x = (N[n + 1] * M[m + 2] - N[n + 2] * M[m + 1]) * turn; cross.y = (N[n + 2] * M[m] - N[n] * M[m + 2]) * turn; cross.z = (N[n] * M[m + 1] - N[n + 1] * M[m]) * turn;
  return true;
}
