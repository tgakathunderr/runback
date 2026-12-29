import { quat, PI, sin, cos, atan2, DEG } from '../core/math.js';

/**
 * Soft-step rigid body solver (substepped sequential impulses with soft
 * constraints and a relax pass, after Erin Catto's Box2D v3 "Soft Step").
 * Bodies here are temporary; the engine copies results back onto entities.
 */
const SUBSTEPS = 4, MAX_PUSHOUT = 4, BOUNCE_MIN = 1, MAX_SPIN = 60;
/**
 * The inner loops run over plain numbers in two long arrays, which is several
 * times faster than objects. Contacts are in single precision: those of a large heap
 * then still fit the memory that is close to the processor. One body: velocity 0, spin 3, move and turn since
 * the step began (6 and, as a matrix, 18), inverse masses 9, inverse inertia 12.
 */
const SPIN = 3, MOVE = 6, MASS = 9, INERTIA = 12, TURN = 18, TURNED = 27, BODY = 28;
/** One contact: three rows (along the normal and two directions across), then what they share. A row: n 0, a 3, b 6, ia 9, ib 12, m 15, j 16. */
const T = 17, S = 34, RA = 51, RB = 54, FRICTION = 57, LIMIT = 58, GAP = 59, HARD = 60, PEAK = 61, SPEED = 62, BOUNCE = 63, NOW = 64, CONTACT = 65;

const soft = (hz, zeta, h) => {
  if (!hz) return { bias: 0, mass: 1, impulse: 0 };
  const w = 2 * PI * hz, a1 = 2 * zeta + h * w, a2 = h * w * a1, a3 = 1 / (1 + a2);
  return { bias: w / a1, mass: a2 * a3, impulse: a3 };
};

export function makeSolverBody(id) {
  return { id, at: -1, run: -1, mx: 0, my: 0, mz: 0, I: [0, 0, 0, 0, 0, 0], vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, px: 0, py: 0, pz: 0, dx: 0, dy: 0, dz: 0,
    q: [0, 0, 0, 1], q0: [0, 0, 0, 1], g: 0, drag: 0, spinDrag: 0, still: true, asleep: false, glide: false, held: false, pushed: false, ax: 0, ay: 0, az: 0, tx: 0, ty: 0, tz: 0 };
}
/** World inverse inertia (xx, yy, zz, xy, xz, yz) from local diagonal terms, with frozen axes removed. */
export function worldInertia(q, i, lock) {
  const ax = quat.rotate(q, [1, 0, 0]), ay = quat.rotate(q, [0, 1, 0]), az = quat.rotate(q, [0, 0, 1]);
  const i0 = i[0], i1 = i[1], i2 = i[2], out = [
    ax[0] * ax[0] * i0 + ay[0] * ay[0] * i1 + az[0] * az[0] * i2, ax[1] * ax[1] * i0 + ay[1] * ay[1] * i1 + az[1] * az[1] * i2, ax[2] * ax[2] * i0 + ay[2] * ay[2] * i1 + az[2] * az[2] * i2,
    ax[0] * ax[1] * i0 + ay[0] * ay[1] * i1 + az[0] * az[1] * i2, ax[0] * ax[2] * i0 + ay[0] * ay[2] * i1 + az[0] * az[2] * i2, ax[1] * ax[2] * i0 + ay[1] * ay[2] * i1 + az[1] * az[2] * i2];
  if (lock[0]) out[0] = out[3] = out[4] = 0;
  if (lock[1]) out[1] = out[3] = out[5] = 0;
  if (lock[2]) out[2] = out[4] = out[5] = 0;
  return out;
}

/** One direction in which two bodies push on each other. */
function prepRow(A, B, r) {
  const { n, a, b } = r, I = A.I, J = B.I;
  r.iax = I[0] * a[0] + I[3] * a[1] + I[4] * a[2]; r.iay = I[3] * a[0] + I[1] * a[1] + I[5] * a[2]; r.iaz = I[4] * a[0] + I[5] * a[1] + I[2] * a[2];
  r.ibx = J[0] * b[0] + J[3] * b[1] + J[4] * b[2]; r.iby = J[3] * b[0] + J[1] * b[1] + J[5] * b[2]; r.ibz = J[4] * b[0] + J[5] * b[1] + J[2] * b[2];
  const k = n[0] * n[0] * (A.mx + B.mx) + n[1] * n[1] * (A.my + B.my) + n[2] * n[2] * (A.mz + B.mz) + a[0] * r.iax + a[1] * r.iay + a[2] * r.iaz + b[0] * r.ibx + b[1] * r.iby + b[2] * r.ibz;
  r.m = k > 1e-12 ? 1 / k : 0;
  return r;
}
const row = (A, B, n, ra, rb) => prepRow(A, B, { n, a: [ra[1] * n[2] - ra[2] * n[1], ra[2] * n[0] - ra[0] * n[2], ra[0] * n[1] - ra[1] * n[0]], b: [rb[1] * n[2] - rb[2] * n[1], rb[2] * n[0] - rb[0] * n[2], rb[0] * n[1] - rb[1] * n[0]], j: 0 });
/** The same for a contact's row at c, whose normal is there already. a and b are where the bodies are. */
function fillRow(C, c, at, V, a, b, j) {
  const nx = C[c], ny = C[c + 1], nz = C[c + 2], rx = C[at + RA], ry = C[at + RA + 1], rz = C[at + RA + 2], sx = C[at + RB], sy = C[at + RB + 1], sz = C[at + RB + 2];
  const ax = ry * nz - rz * ny, ay = rz * nx - rx * nz, az = rx * ny - ry * nx, bx = sy * nz - sz * ny, by = sz * nx - sx * nz, bz = sx * ny - sy * nx, I = a + INERTIA, J = b + INERTIA;
  const iax = V[I] * ax + V[I + 3] * ay + V[I + 4] * az, iay = V[I + 3] * ax + V[I + 1] * ay + V[I + 5] * az, iaz = V[I + 4] * ax + V[I + 5] * ay + V[I + 2] * az;
  const ibx = V[J] * bx + V[J + 3] * by + V[J + 4] * bz, iby = V[J + 3] * bx + V[J + 1] * by + V[J + 5] * bz, ibz = V[J + 4] * bx + V[J + 5] * by + V[J + 2] * bz;
  const k = nx * nx * (V[a + MASS] + V[b + MASS]) + ny * ny * (V[a + MASS + 1] + V[b + MASS + 1]) + nz * nz * (V[a + MASS + 2] + V[b + MASS + 2]) + ax * iax + ay * iay + az * iaz + bx * ibx + by * iby + bz * ibz;
  C[c + 3] = ax; C[c + 4] = ay; C[c + 5] = az; C[c + 6] = bx; C[c + 7] = by; C[c + 8] = bz;
  C[c + 9] = iax; C[c + 10] = iay; C[c + 11] = iaz; C[c + 12] = ibx; C[c + 13] = iby; C[c + 14] = ibz;
  C[c + 15] = k > 1e-12 ? 1 / k : 0; C[c + 16] = j;
}
/** How fast two bodies part along a contact's row. */
const speed = (V, a, b, C, c) => C[c] * (V[b] - V[a]) + C[c + 1] * (V[b + 1] - V[a + 1]) + C[c + 2] * (V[b + 2] - V[a + 2]) + C[c + 6] * V[b + 3] + C[c + 7] * V[b + 4] + C[c + 8] * V[b + 5] - C[c + 3] * V[a + 3] - C[c + 4] * V[a + 4] - C[c + 5] * V[a + 5];
/** Push every pair of touching bodies apart as hard as at the end of the last step, which is nearly right already. */
function warmStart(V, C, list) {
  for (let k = 0; k < list.length; k += 3) {
    const at = list[k], a = list[k + 1], b = list[k + 2];
    for (let c = at; c <= at + S; c += T) {
      const j = C[c + 16], nx = C[c] * j, ny = C[c + 1] * j, nz = C[c + 2] * j;
      V[a] -= nx * V[a + 9]; V[a + 1] -= ny * V[a + 10]; V[a + 2] -= nz * V[a + 11]; V[a + 3] -= C[c + 9] * j; V[a + 4] -= C[c + 10] * j; V[a + 5] -= C[c + 11] * j;
      V[b] += nx * V[b + 9]; V[b + 1] += ny * V[b + 10]; V[b + 2] += nz * V[b + 11]; V[b + 3] += C[c + 12] * j; V[b + 4] += C[c + 13] * j; V[b + 5] += C[c + 14] * j;
    }
  }
}
/** How far apart two bodies are now at every contact. It only changes when they move, so it is worked out once for both passes after a move. */
function measure(V, C, list) {
  for (let k = 0; k < list.length; k += 3) {
    const c = list[k], a = list[k + 1], b = list[k + 2], nx = C[c], ny = C[c + 1], nz = C[c + 2];
    let s = C[c + GAP] + (V[b + MOVE] - V[a + MOVE]) * nx + (V[b + MOVE + 1] - V[a + MOVE + 1]) * ny + (V[b + MOVE + 2] - V[a + MOVE + 2]) * nz;
    let x = C[c + RB], y = C[c + RB + 1], z = C[c + RB + 2], R = b + TURN, far = 0, near = 0;
    if (V[b + TURNED]) far = (V[R] * x + V[R + 1] * y + V[R + 2] * z) * nx + (V[R + 3] * x + V[R + 4] * y + V[R + 5] * z) * ny + (V[R + 6] * x + V[R + 7] * y + V[R + 8] * z) * nz;
    else far = x * nx + y * ny + z * nz;
    x = C[c + RA]; y = C[c + RA + 1]; z = C[c + RA + 2]; R = a + TURN;
    if (V[a + TURNED]) near = (V[R] * x + V[R + 1] * y + V[R + 2] * z) * nx + (V[R + 3] * x + V[R + 4] * y + V[R + 5] * z) * ny + (V[R + 6] * x + V[R + 7] * y + V[R + 8] * z) * nz;
    else near = x * nx + y * ny + z * nz;
    s += far - near;
    C[c + NOW] = s;
  }
}
/**
 * One pass over all contacts: stop bodies from closing in, then rub them against each other.
 * Written out in one piece on purpose. As calls to small functions it takes three times as long,
 * because every fraction handed over becomes an object.
 */
function solveContacts(V, C, list, h, bias, sm, st) {
  const softB = sm.bias, softM = sm.mass, softI = sm.impulse, hardB = st.bias, hardM = st.mass, hardI = st.impulse;
  for (let k = 0; k < list.length; k += 3) {
    const c = list[k], a = list[k + 1], b = list[k + 2], t = c + T, u = c + S, s = C[c + NOW], hard = C[c + HARD] === 1;
    const amx = V[a + 9], amy = V[a + 10], amz = V[a + 11], bmx = V[b + 9], bmy = V[b + 10], bmz = V[b + 11];
    let ax = V[a], ay = V[a + 1], az = V[a + 2], aw = V[a + 3], ap = V[a + 4], ar = V[a + 5], bx = V[b], by = V[b + 1], bz = V[b + 2], bw = V[b + 3], bp = V[b + 4], br = V[b + 5];
    let off = 0, ms = 1, is = 0;
    if (s > 0) off = s / h;
    else if (bias) { off = (hard ? hardB : softB) * s; if (off < -MAX_PUSHOUT) off = -MAX_PUSHOUT; ms = hard ? hardM : softM; is = hard ? hardI : softI; }
    const was = C[c + 16], limit = C[c + LIMIT];
    let rate = C[c] * (bx - ax) + C[c + 1] * (by - ay) + C[c + 2] * (bz - az) + C[c + 6] * bw + C[c + 7] * bp + C[c + 8] * br - C[c + 3] * aw - C[c + 4] * ap - C[c + 5] * ar;
    let j = was - C[c + 15] * ms * (rate + off) - is * was;
    if (!(j > 0)) j = 0;
    if (limit && j > limit) j = limit;
    C[c + 16] = j; if (j > C[c + PEAK]) C[c + PEAK] = j;
    let d = j - was, nx = C[c] * d, ny = C[c + 1] * d, nz = C[c + 2] * d;
    ax -= nx * amx; ay -= ny * amy; az -= nz * amz; aw -= C[c + 9] * d; ap -= C[c + 10] * d; ar -= C[c + 11] * d;
    bx += nx * bmx; by += ny * bmy; bz += nz * bmz; bw += C[c + 12] * d; bp += C[c + 13] * d; br += C[c + 14] * d;
    rate = C[t] * (bx - ax) + C[t + 1] * (by - ay) + C[t + 2] * (bz - az) + C[t + 6] * bw + C[t + 7] * bp + C[t + 8] * br - C[t + 3] * aw - C[t + 4] * ap - C[t + 5] * ar;
    let x = C[t + 16] - C[t + 15] * rate;
    rate = C[u] * (bx - ax) + C[u + 1] * (by - ay) + C[u + 2] * (bz - az) + C[u + 6] * bw + C[u + 7] * bp + C[u + 8] * br - C[u + 3] * aw - C[u + 4] * ap - C[u + 5] * ar;
    let y = C[u + 16] - C[u + 15] * rate;
    const max = C[c + FRICTION] * j, len = Math.sqrt(x * x + y * y);
    if (len > max) { const f = len > 0 ? max / len : 0; x *= f; y *= f; }
    d = x - C[t + 16]; C[t + 16] = x; nx = C[t] * d; ny = C[t + 1] * d; nz = C[t + 2] * d;
    ax -= nx * amx; ay -= ny * amy; az -= nz * amz; aw -= C[t + 9] * d; ap -= C[t + 10] * d; ar -= C[t + 11] * d;
    bx += nx * bmx; by += ny * bmy; bz += nz * bmz; bw += C[t + 12] * d; bp += C[t + 13] * d; br += C[t + 14] * d;
    d = y - C[u + 16]; C[u + 16] = y; nx = C[u] * d; ny = C[u + 1] * d; nz = C[u + 2] * d;
    ax -= nx * amx; ay -= ny * amy; az -= nz * amz; aw -= C[u + 9] * d; ap -= C[u + 10] * d; ar -= C[u + 11] * d;
    bx += nx * bmx; by += ny * bmy; bz += nz * bmz; bw += C[u + 12] * d; bp += C[u + 13] * d; br += C[u + 14] * d;
    V[a] = ax; V[a + 1] = ay; V[a + 2] = az; V[a + 3] = aw; V[a + 4] = ap; V[a + 5] = ar;
    V[b] = bx; V[b + 1] = by; V[b + 2] = bz; V[b + 3] = bw; V[b + 4] = bp; V[b + 5] = br;
  }
}
/** Give bodies that met fast enough their bounce. */
function bounceBack(V, C, list) {
  for (let k = 0; k < list.length; k += 3) {
    const c = list[k], a = list[k + 1], b = list[k + 2];
    if (!(C[c + BOUNCE] > 0 && C[c + SPEED] < -BOUNCE_MIN && C[c + PEAK] > 0)) continue;
    const j = Math.max(C[c + 16] - C[c + 15] * (speed(V, a, b, C, c) + C[c + BOUNCE] * C[c + SPEED]), 0), d = j - C[c + 16], nx = C[c] * d, ny = C[c + 1] * d, nz = C[c + 2] * d;
    V[a] -= nx * V[a + 9]; V[a + 1] -= ny * V[a + 10]; V[a + 2] -= nz * V[a + 11]; V[a + 3] -= C[c + 9] * d; V[a + 4] -= C[c + 10] * d; V[a + 5] -= C[c + 11] * d;
    V[b] += nx * V[b + 9]; V[b + 1] += ny * V[b + 10]; V[b + 2] += nz * V[b + 11]; V[b + 3] += C[c + 12] * d; V[b + 4] += C[c + 13] * d; V[b + 5] += C[c + 14] * d;
    C[c + 16] = j;
  }
}

// --- joints ---------------------------------------------------------------
const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], Z3 = [0, 0, 0];
/**
 * Build a joint's rows for the current pose. J holds the frozen reference frame:
 * la/lb anchors local to each body, axis (local to B), rel (rest rotation), len.
 */
function jointRows(V, J, h) {
  const { A, B, spec, la, lb } = J, a = A.at + MOVE, b = B.at + MOVE, ra = quat.rotate(A.q, la), rb = quat.rotate(B.q, lb), rows = [];
  const d = [B.px + V[b] + rb[0] - A.px - V[a] - ra[0], B.py + V[b + 1] + rb[1] - A.py - V[a + 1] - ra[1], B.pz + V[b + 2] + rb[2] - A.pz - V[a + 2] - ra[2]];
  const add = (r, C, lo = -Infinity, hi = Infinity, s = J.soft, target = 0) => {
    r.C = C;
    r.lo = lo;
    r.hi = hi;
    r.s = s;
    r.target = target;
    rows.push(r);
  };
  const ang = (n) => prepRow(A, B, { n: Z3, a: n, b: n, j: 0 });
  if (spec.kind === 'rope' || spec.kind === 'spring') {
    const l = Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2);
    const n = l > 1e-9 ? [d[0] / l, d[1] / l, d[2] / l] : [0, 1, 0];
    if (spec.kind === 'spring') add(row(A, B, n, ra, rb), l - J.len, -Infinity, Infinity, soft(spec.stiff, spec.damp, h));
    else if (l > J.len - 0.05) add(row(A, B, n, ra, rb), l - J.len, -Infinity, 0);
    return rows;
  }
  for (let i = 0; i < 3; i++) add(row(A, B, AX[i], ra, rb), d[i]);
  if (spec.kind === 'fixed') {
    const e = quat.mul(B.q, quat.conj(quat.mul(A.q, J.rel))), s = e[3] < 0 ? -2 : 2;
    for (let i = 0; i < 3; i++) add(ang(AX[i]), e[i] * s);
  } else if (spec.kind === 'hinge') {
    const ax = quat.rotate(B.q, J.axis), aa = quat.rotate(quat.mul(A.q, J.rel), J.axis);
    const u = Math.abs(ax[0]) > 0.7 ? [ax[1], -ax[0], 0] : [0, ax[2], -ax[1]], l = Math.sqrt(u[0] ** 2 + u[1] ** 2 + u[2] ** 2), p = u.map((x) => x / l);
    const w = [ax[1] * p[2] - ax[2] * p[1], ax[2] * p[0] - ax[0] * p[2], ax[0] * p[1] - ax[1] * p[0]];
    const err = [aa[1] * ax[2] - aa[2] * ax[1], aa[2] * ax[0] - aa[0] * ax[2], aa[0] * ax[1] - aa[1] * ax[0]];
    for (const k of [p, w]) add(ang(k), err[0] * k[0] + err[1] * k[1] + err[2] * k[2]);
    if (spec.torque > 0) { const m = spec.torque * h; add(ang(ax), 0, -m, m, null, spec.motor * DEG); }
    if (spec.limits?.length === 2) {
      const r = quat.mul(quat.conj(quat.mul(A.q, J.rel)), B.q), at = 2 * atan2(r[0] * J.axis[0] + r[1] * J.axis[1] + r[2] * J.axis[2], r[3]), th = at > PI ? at - 2 * PI : at < -PI ? at + 2 * PI : at;
      add(ang(ax), th - spec.limits[0] * DEG, 0, Infinity); add(ang(ax), th - spec.limits[1] * DEG, -Infinity, 0);
    }
  }
  return rows;
}
function pull(V, a, b, r, j) {
  const n = r.n;
  V[a] -= n[0] * j * V[a + 9]; V[a + 1] -= n[1] * j * V[a + 10]; V[a + 2] -= n[2] * j * V[a + 11]; V[a + 3] -= r.iax * j; V[a + 4] -= r.iay * j; V[a + 5] -= r.iaz * j;
  V[b] += n[0] * j * V[b + 9]; V[b + 1] += n[1] * j * V[b + 10]; V[b + 2] += n[2] * j * V[b + 11]; V[b + 3] += r.ibx * j; V[b + 4] += r.iby * j; V[b + 5] += r.ibz * j;
}
const parting = (V, p, q, { n, a, b }) => n[0] * (V[q] - V[p]) + n[1] * (V[q + 1] - V[p + 1]) + n[2] * (V[q + 2] - V[p + 2]) + b[0] * V[q + 3] + b[1] * V[q + 4] + b[2] * V[q + 5] - a[0] * V[p + 3] - a[1] * V[p + 4] - a[2] * V[p + 5];
function solveRows(V, J, bias) {
  const a = J.A.at, b = J.B.at;
  for (const r of J.rows) {
    const s = r.s, oneSided = r.lo === 0 || r.hi === 0, open = r.lo === 0 ? r.C > 0 : r.hi === 0 && r.C < 0;
    let off = 0, ms = 1, is = 0;
    if (oneSided && open) off = r.C / J.h;
    else if (s && (bias || J.springy)) {
      off = s.bias * r.C;
      if (!J.springy) off = Math.max(-MAX_PUSHOUT * 4, Math.min(MAX_PUSHOUT * 4, off));
      ms = s.mass;
      is = s.impulse;
    }
    const j = Math.max(r.lo, Math.min(r.hi, r.j - r.m * ms * (parting(V, a, b, r) - r.target + off) - is * r.j));
    pull(V, a, b, r, j - r.j); r.j = j;
  }
}

function integrate(V, b, h) {
  const a = b.at, w = a + SPIN;
  V[a + MOVE] += V[a] * h; V[a + MOVE + 1] += V[a + 1] * h; V[a + MOVE + 2] += V[a + 2] * h;
  const w2 = V[w] * V[w] + V[w + 1] * V[w + 1] + V[w + 2] * V[w + 2];
  if (w2 === 0) return;
  if (w2 > MAX_SPIN * MAX_SPIN) { const k = MAX_SPIN / Math.sqrt(w2); V[w] *= k; V[w + 1] *= k; V[w + 2] *= k; }
  const x = V[w], y = V[w + 1], z = V[w + 2], half = Math.min(MAX_SPIN, Math.sqrt(w2)) * h / 2, l = Math.sqrt(x * x + y * y + z * z), s = sin(half) / l;
  const dx = x * s, dy = y * s, dz = z * s, dw = cos(half), q = b.q, q0 = q[0], q1 = q[1], q2 = q[2], q3 = q[3];
  const nx = dw * q0 + dx * q3 + dy * q2 - dz * q1, ny = dw * q1 - dx * q2 + dy * q3 + dz * q0, nz = dw * q2 + dx * q1 - dy * q0 + dz * q3, nw = dw * q3 - dx * q0 - dy * q1 - dz * q2;
  const n = Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw) || 1;
  b.q = [nx / n, ny / n, nz / n, nw / n];
  turned(V, a + TURN, quat.mul(b.q, quat.conj(b.q0))); V[a + TURNED] = 1;
}
/** Rotation matrix (row-major) of a turn. */
function turned(V, at, [x, y, z, w]) {
  V[at] = 1 - 2 * (y * y + z * z); V[at + 1] = 2 * (x * y - z * w); V[at + 2] = 2 * (x * z + y * w);
  V[at + 3] = 2 * (x * y + z * w); V[at + 4] = 1 - 2 * (x * x + z * z); V[at + 5] = 2 * (y * z - x * w);
  V[at + 6] = 2 * (x * z - y * w); V[at + 7] = 2 * (y * z + x * w); V[at + 8] = 1 - 2 * (x * x + y * y);
}
const grown = (x, n) => { const out = new x.constructor(n); out.set(x); return out; };

/** Solves one step at a time: begin, add contacts, solve, read the impulses. It keeps nothing from one step to the next but memory. */
export class Solver {
  constructor() { this.V = new Float64Array(BODY * 64); this.C = new Float32Array(CONTACT * 64); this.run = 0; this.begin(); }
  begin() { this.run++; this.bodies = []; this.contacts = 0; }
  /** Where a body's numbers are, copied there the first time it is needed in this step. */
  slot(b) {
    if (b.run === this.run) return b.at;
    const at = b.at = this.bodies.length * BODY;
    b.run = this.run; this.bodies.push(b);
    if (at + BODY > this.V.length) this.V = grown(this.V, this.V.length * 2);
    const { V } = this, I = b.I;
    V[at] = b.vx; V[at + 1] = b.vy; V[at + 2] = b.vz; V[at + 3] = b.wx; V[at + 4] = b.wy; V[at + 5] = b.wz; V[at + 6] = V[at + 7] = V[at + 8] = 0;
    V[at + 9] = b.mx; V[at + 10] = b.my; V[at + 11] = b.mz; for (let i = 0; i < 6; i++) V[at + INERTIA + i] = I[i];
    V[at + TURNED] = 0;
    return at;
  }
  /** Add a contact point. warm holds last tick's impulses along the normal and across it, starting at w; w is -1 without any. Returns where the contact is kept. */
  contact(A, B, k, friction, bounce, warm, w, limit) {
    const a = this.slot(A), b = this.slot(B), c = this.contacts++ * CONTACT;
    if (c + CONTACT > this.C.length) this.C = grown(this.C, this.C.length * 2);
    const { V, C } = this, { nx, ny, nz } = k, rx = k.x - A.px, ry = k.y - A.py, rz = k.z - A.pz, sx = k.x - B.px, sy = k.y - B.py, sz = k.z - B.pz;
    let tx = 0, ty = nz, tz = -ny;
    if (Math.abs(nx) > 0.7) { tx = ny; ty = -nx; tz = 0; }
    const l = Math.sqrt(tx ** 2 + ty ** 2 + tz ** 2);
    tx /= l; ty /= l; tz /= l;
    C[c] = nx; C[c + 1] = ny; C[c + 2] = nz; C[c + T] = tx; C[c + T + 1] = ty; C[c + T + 2] = tz;
    C[c + S] = ny * tz - nz * ty; C[c + S + 1] = nz * tx - nx * tz; C[c + S + 2] = nx * ty - ny * tx;
    C[c + RA] = rx; C[c + RA + 1] = ry; C[c + RA + 2] = rz; C[c + RB] = sx; C[c + RB + 1] = sy; C[c + RB + 2] = sz;
    fillRow(C, c, c, V, a, b, w < 0 ? 0 : warm[w]); fillRow(C, c + T, c, V, a, b, w < 0 ? 0 : warm[w + 1]); fillRow(C, c + S, c, V, a, b, w < 0 ? 0 : warm[w + 2]);
    C[c + FRICTION] = friction; C[c + LIMIT] = limit; C[c + BOUNCE] = bounce; C[c + PEAK] = 0; C[c + SPEED] = speed(V, a, b, C, c);
    C[c + GAP] = k.s - ((sx - rx) * nx + (sy - ry) * ny + (sz - rz) * nz);
    C[c + HARD] = !(A.mx + A.my + A.mz) || !(B.mx + B.my + B.mz) ? 1 : 0;
    return c;
  }
  /** The impulses of a contact, for next tick's warm start. */
  normal(c) { return this.C[c + 16]; }
  across(c) { return this.C[c + T + 16]; }
  aside(c) { return this.C[c + S + 16]; }
  /** Whether a contact ever pushed, and how fast the bodies parted when they met. */
  peak(c) { return this.C[c + PEAK]; }
  met(c) { return this.C[c + SPEED]; }

  /** Advance bodies by dt. contacts are {A, B, at} with at from contact(), joints are {A, B, spec, la, lb, axis, rel, len, warm}. */
  solve(bodies, contacts, joints, gravity, dt) {
    const h = dt / SUBSTEPS, sm = soft(Math.min(30, 0.25 / h), 10, h), st = soft(Math.min(60, 0.5 / h), 10, h), js = soft(60, 2, h);
    const moving = bodies.filter((b) => !b.still && !b.asleep), gliding = bodies.filter((b) => b.glide); // immovable, but advancing: a character leaning on a crate
    for (const b of moving) this.slot(b);
    for (const b of gliding) this.slot(b);
    for (const J of joints) { J.soft = js; J.h = h; J.springy = J.spec.kind === 'spring'; this.slot(J.A); this.slot(J.B); }
    const { V, C } = this, n = contacts.length, list = new Int32Array(n * 3);
    contacts.forEach((k, i) => { list[i * 3] = k.at; list[i * 3 + 1] = k.A.at; list[i * 3 + 2] = k.B.at; });
    for (let i = 0; i < SUBSTEPS; i++) {
      for (const b of moving) fall(V, b, gravity, h);
      for (const J of joints) {
        J.rows = jointRows(V, J, h);
        J.rows.forEach((r, k) => { r.j = Math.max(r.lo, Math.min(r.hi, J.warm[k] || 0)); pull(V, J.A.at, J.B.at, r, r.j); });
      }
      warmStart(V, C, list);
      for (const J of joints) solveRows(V, J, true);
      if (!i) measure(V, C, list);
      solveContacts(V, C, list, h, true, sm, st);
      for (const b of moving) integrate(V, b, h);
      for (const { at } of gliding) { V[at + MOVE] += V[at] * h; V[at + MOVE + 1] += V[at + 1] * h; V[at + MOVE + 2] += V[at + 2] * h; }
      for (const J of joints) solveRows(V, J, false);
      measure(V, C, list);
      solveContacts(V, C, list, h, false, sm, st);
      for (const J of joints) J.warm = J.rows.map((r) => r.j);
    }
    bounceBack(V, C, list);
    for (const b of moving) {
      const { at } = b;
      b.vx = V[at]; b.vy = V[at + 1]; b.vz = V[at + 2]; b.wx = V[at + 3]; b.wy = V[at + 4]; b.wz = V[at + 5]; b.dx = V[at + 6]; b.dy = V[at + 7]; b.dz = V[at + 8];
    }
  }
}
/** Gravity, drag and what zones do, for part of a step. */
function fall(V, b, gravity, h) {
  if (b.pushed) nudge(V, b, h);
  const a = b.at, k = 1 / (1 + h * b.drag), w = 1 / (1 + h * b.spinDrag);
  V[a] = (V[a] + (b.mx ? gravity[0] * b.g * h : 0)) * k;
  V[a + 1] = (V[a + 1] + (b.my ? gravity[1] * b.g * h : 0)) * k;
  V[a + 2] = (V[a + 2] + (b.mz ? gravity[2] * b.g * h : 0)) * k;
  V[a + 3] *= w; V[a + 4] *= w; V[a + 5] *= w;
}
/** Let a force and a torque act on a body during the coming step, besides gravity and contacts. */
export function shove(b, mass, f, t) {
  if (!b.pushed) { b.pushed = true; b.ax = b.ay = b.az = b.tx = b.ty = b.tz = 0; }
  const { I } = b;
  b.ax += f[0] / mass; b.ay += f[1] / mass; b.az += f[2] / mass;
  b.tx += I[0] * t[0] + I[3] * t[1] + I[4] * t[2]; b.ty += I[3] * t[0] + I[1] * t[1] + I[5] * t[2]; b.tz += I[4] * t[0] + I[5] * t[1] + I[2] * t[2];
}
function nudge(V, b, h) {
  const a = b.at;
  if (b.mx) V[a] += b.ax * h; if (b.my) V[a + 1] += b.ay * h; if (b.mz) V[a + 2] += b.az * h;
  V[a + 3] += b.tx * h; V[a + 4] += b.ty * h; V[a + 5] += b.tz * h;
}
