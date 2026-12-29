/** Formulas (paint) for the software renderer. The twin of what glsl.js puts into the shaders of painted surfaces. */

const lengths = (M) => [0, 4, 8].map((k) => Math.sqrt(Math.max(1e-12, M[k] ** 2 + M[k + 1] ** 2 + M[k + 2] ** 2)));

/** A draw whose corners have been moved by its formula. rest: where they are without it and without a skeleton. */
export function shifted(d, time) {
  const { positions: P, normals: N, uvs: U } = d.mesh, M = d.m, R = d.rest || P, L = lengths(M), out = new Float32Array(P.length), s = { t: time, k: d.k };
  for (let i = 0, j = 0; i < P.length; i += 3, j += 2) {
    const [x, y, z] = [P[i], P[i + 1], P[i + 2]], n = [0, 1, 2].map((r) => M[r] * N[i] / L[0] ** 2 + M[r + 4] * N[i + 1] / L[1] ** 2 + M[r + 8] * N[i + 2] / L[2] ** 2), l = 1 / (Math.hypot(...n) || 1);
    s.x = R[i] * L[0]; s.y = R[i + 1] * L[1]; s.z = R[i + 2] * L[2]; s.u = U[j] * d.tile[0]; s.v = U[j + 1] * d.tile[1];
    s.wx = M[0] * x + M[4] * y + M[8] * z + M[12]; s.wy = M[1] * x + M[5] * y + M[9] * z + M[13]; s.wz = M[2] * x + M[6] * y + M[10] * z + M[14];
    s.nx = n[0] * l; s.ny = n[1] * l; s.nz = n[2] * l;
    const by = d.paint.js.move(s);
    for (let k = 0; k < 3; k++) out[i + k] = P[i + k] + by[k] / L[k];
  }
  return { ...d, mesh: { ...d.mesh, positions: out }, rest: R };
}
/** Adds to each corner in B where it is in the thing itself, in metres. */
export function placeInside(B, stride, at, { mesh, rest, m }) {
  const R = rest || mesh.positions, L = lengths(m);
  for (let i = 0, o = at; i < R.length; i += 3, o += stride) for (let k = 0; k < 3; k++) B[o + k] = R[i + k] * L[k];
}

/** What formulas read at the point being drawn, and what they made of it. */
const S = { c: [1, 1, 1] };
export const LOOK = { metal: 0, rough: 1, glow: 0, glowing: null };
const within = (x) => Math.min(1, Math.max(0, x));
function place(at, tile) {
  S.x = at(15); S.y = at(16); S.z = at(17); S.wx = at(4); S.wy = at(5); S.wz = at(6); S.u = at(10) * tile[0]; S.v = at(11) * tile[1];
}
/** Work out the surface at one point: changes the linear colour C and LOOK. Returns the opacity. */
export function paintPoint(at, m, side, C, alpha) {
  const { js } = m.paint, { eye, cam, view } = m.f, n = [at(7), at(8), at(9)], l = side / (Math.hypot(...n) || 1);
  place(at, m.tile); S.t = m.f.time; S.k = m.k;
  S.nx = n[0] * l; S.ny = n[1] * l; S.nz = n[2] * l;
  const d = [eye[0] - S.wx, eye[1] - S.wy, eye[2] - S.wz], e = cam.ortho > 0 ? [-view[2], -view[6], -view[10]] : d; S.away = Math.hypot(...d);
  S.edge = 1 - Math.abs(S.nx * e[0] + S.ny * e[1] + S.nz * e[2]) / (cam.ortho > 0 ? 1 : Math.max(S.away, 1e-9));
  for (let k = 0; k < 3; k++) S.c[k] = Math.sqrt(Math.max(0, C[k]));
  if (js.color) { const x = js.color(S); for (let k = 0; k < 3; k++) C[k] = Math.max(0, x[k]) ** 2; }
  if (js.metal) LOOK.metal = within(js.metal(S));
  if (js.rough) LOOK.rough = within(js.rough(S));
  if (js.glow) LOOK.glow = Math.max(0, js.glow(S));
  if (js.glowColor) LOOK.glowing = js.glowColor(S).map((x) => Math.max(0, x) ** 2);
  return js.opacity ? alpha * within(js.opacity(S)) : alpha;
}
/** Tilt the normal N by how the height changes from this pixel to the next ones. corners: [a, b, c] with their attributes, share: how much of each is in this point. */
export function lump(corners, share, tri, m, N) {
  const { bump } = m.paint.js, W = tri.near, raw = share.map((p, i) => p / W.w[i]), sum = raw[0] + raw[1] + raw[2], u = raw[0] / sum, w = raw[1] / sum;
  const look = (du, dw) => {
    const p = [(u + du) * W.w[0], (w + dw) * W.w[1], (1 - u - w - du - dw) * W.w[2]], k = 1 / (p[0] + p[1] + p[2]);
    place((i) => (corners[0][i] * p[0] + corners[1][i] * p[1] + corners[2][i] * p[2]) * k, m.tile);
    return [S.wx, S.wy, S.wz, bump(S)];
  };
  [S.nx, S.ny, S.nz] = N;
  const h = look(0, 0), x = look(W.dux, W.dvx), y = look(-W.duy, -W.dvy), a = [x[0] - h[0], x[1] - h[1], x[2] - h[2]], b = [y[0] - h[0], y[1] - h[1], y[2] - h[2]];
  const q = [b[1] * N[2] - b[2] * N[1], b[2] * N[0] - b[0] * N[2], b[0] * N[1] - b[1] * N[0]], s = [N[1] * a[2] - N[2] * a[1], N[2] * a[0] - N[0] * a[2], N[0] * a[1] - N[1] * a[0]];
  const D = a[0] * q[0] + a[1] * q[1] + a[2] * q[2], sign = D < 0 ? -1 : 1, out = [0, 1, 2].map((k) => (Math.abs(D) + 1e-12) * N[k] - sign * ((x[3] - h[3]) * q[k] + (y[3] - h[3]) * s[k])), l = 1 / (Math.hypot(...out) || 1);
  for (let k = 0; k < 3; k++) N[k] = out[k] * l;
}
