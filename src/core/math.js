/**
 * Deterministic math. Math.sin and friends are implementation-defined, so two
 * browsers can disagree in the last bit and a replay drifts apart. Everything
 * here is built from + - * / and Math.sqrt, which IEEE 754 pins down exactly.
 * Kernels are ports of fdlibm (Sun Microsystems, freely distributable).
 */
export const PI = Math.PI;
export const DEG = PI / 180;

const PIO2_HI = 1.5707963267341256, PIO2_LO = 6.077100506506192e-11;
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);

const kSin = (x) => {
  const z = x * x;
  return x + x * z * (-1.66666666666666324348e-1 + z * (8.33333333332248946124e-3 + z * (-1.98412698298579493134e-4
    + z * (2.75573137070700676789e-6 + z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10)))));
};
const kCos = (x) => {
  const z = x * x;
  return 1 - z / 2 + z * z * (4.16666666666666019037e-2 + z * (-1.38888888888741095749e-3 + z * (2.48015872894767294178e-5
    + z * (-2.75573143513906633035e-7 + z * (2.08757232129817482790e-9 + z * -1.13596475577881948265e-11)))));
};

export function sin(x) {
  if (!Number.isFinite(x)) return NaN;
  const k = Math.round(x / (PI / 2)), r = x - k * PIO2_HI - k * PIO2_LO;
  switch (((k % 4) + 4) % 4) { case 0: return kSin(r); case 1: return kCos(r); case 2: return -kSin(r); default: return -kCos(r); }
}
export function cos(x) {
  if (!Number.isFinite(x)) return NaN;
  const k = Math.round(x / (PI / 2)), r = x - k * PIO2_HI - k * PIO2_LO;
  switch (((k % 4) + 4) % 4) { case 0: return kCos(r); case 1: return -kSin(r); case 2: return -kCos(r); default: return kSin(r); }
}
export const tan = (x) => sin(x) / cos(x);

const AT = [3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.11111104054623557880e-1,
  9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2,
  4.97687799461593236017e-2, -3.65315727442169155270e-2, 1.62858201153657823623e-2];
const AT_HI = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.57079632679489655800];
const AT_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];

export function atan(v) {
  if (v !== v) return NaN;
  const neg = v < 0 || Object.is(v, -0);
  let x = neg ? -v : v, id = -1;
  if (x >= 1e19) return neg ? -PI / 2 : PI / 2;
  if (x >= 0.4375) {
    if (x < 0.6875) { id = 0; x = (2 * x - 1) / (2 + x); }
    else if (x < 1.1875) { id = 1; x = (x - 1) / (x + 1); }
    else if (x < 2.4375) { id = 2; x = (x - 1.5) / (1 + 1.5 * x); }
    else { id = 3; x = -1 / x; }
  }
  const z = x * x;
  let s = 0;
  for (let i = AT.length - 1; i >= 0; i--) s = AT[i] + z * s;
  s *= z;
  const r = id < 0 ? x - x * s : AT_HI[id] - ((x * s - AT_LO[id]) - x);
  return neg ? -r : r;
}
export function atan2(y, x) {
  if (x > 0) return atan(y / x);
  if (x < 0) return y >= 0 && !Object.is(y, -0) ? atan(y / x) + PI : atan(y / x) - PI;
  return y > 0 ? PI / 2 : y < 0 ? -PI / 2 : (Object.is(x, -0) ? PI : 0);
}
export const asin = (x) => (x > 1 || x < -1 ? NaN : atan2(x, Math.sqrt((1 - x) * (1 + x))));
export const acos = (x) => (x > 1 || x < -1 ? NaN : atan2(Math.sqrt((1 - x) * (1 + x)), x));

const LN2_HI = 6.93147180369123816490e-1, LN2_LO = 1.90821492927058770002e-10;
function pow2(k) {
  if (k > 1023) return Infinity;
  if (k < -1022) return 0;
  u32[0] = 0; u32[1] = (k + 1023) << 20;
  return f64[0];
}
export function exp(x) {
  if (x !== x) return NaN;
  if (x > 709.7) return Infinity;
  if (x < -708) return 0;
  const k = Math.round(x / 0.6931471805599453), hi = x - k * LN2_HI, lo = k * LN2_LO, r = hi - lo, t = r * r;
  const c = r - t * (1.66666666666666019037e-1 + t * (-2.77777777770155933842e-3 + t * (6.61375632143793436117e-5
    + t * (-1.65339022054652515390e-6 + t * 4.13813679705723846039e-8))));
  return (1 - ((lo - (r * c) / (2 - c)) - hi)) * pow2(k);
}
export function log(x) {
  if (x < 0 || x !== x) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let k = 0;
  if (x < 2.2250738585072014e-308) { x *= 18014398509481984; k -= 54; }
  f64[0] = x;
  k += (u32[1] >>> 20) - 1023;
  u32[1] = (u32[1] & 0xfffff) | 0x3ff00000;
  let m = f64[0];
  if (m > 1.4142135623730951) { m /= 2; k++; }
  const f = m - 1, s = f / (2 + f), z = s * s, w = z * z;
  const R = w * (3.999999999940941908e-1 + w * (2.222219843214978396e-1 + w * 1.531383769920937332e-1))
    + z * (6.666666666666735130e-1 + w * (2.857142874366239149e-1 + w * (1.818357216161805012e-1 + w * 1.479819860511658591e-1)));
  const h = 0.5 * f * f;
  return k * LN2_HI - ((h - (s * (h + R) + k * LN2_LO)) - f);
}
export function pow(a, b) {
  if (b === 0) return 1;
  if (Number.isInteger(b) && Math.abs(b) <= 1024) {
    let r = 1, base = a, n = Math.abs(b);
    for (; n; n = Math.floor(n / 2)) { if (n % 2) r *= base; base *= base; }
    return b < 0 ? 1 / r : r;
  }
  if (b === 0.5) return Math.sqrt(a);
  return a === 0 ? (b > 0 ? 0 : Infinity) : exp(b * log(a));
}
export const hypot = (...v) => { let s = 0; for (const x of v) s += x * x; return Math.sqrt(s); };

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
/** Frame-rate independent smoothing factor: how far to move toward a target in dt. */
export const damp = (rate, dt) => 1 - exp(-rate * dt);

/** Vector helpers. Every function returns a new array; nothing is mutated. */
export const v = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], (a[2] || 0) + (b[2] || 0)],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], (a[2] || 0) - (b[2] || 0)],
  scale: (a, s) => [a[0] * s, a[1] * s, (a[2] || 0) * s],
  mul: (a, b) => [a[0] * b[0], a[1] * b[1], (a[2] || 0) * (b[2] || 0)],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + (a[2] || 0) * (b[2] || 0),
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + (a[2] || 0) * (a[2] || 0)),
  dist: (a, b) => v.len(v.sub(a, b)),
  norm: (a) => { const l = v.len(a); return l > 1e-12 ? v.scale(a, 1 / l) : [0, 0, 0]; },
  lerp: (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2] || 0, b[2] || 0, t)],
  /** Horizontal distance, ignoring height (y). */
  flat: (a, b) => hypot(a[0] - b[0], (a[2] || 0) - (b[2] || 0)),
};

/** Quaternions are [x, y, z, w]. */
export const quat = {
  id: () => [0, 0, 0, 1],
  mul: (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
  conj: (q) => [-q[0], -q[1], -q[2], q[3]],
  norm: (q) => { const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; },
  axis: (a, rad) => { const n = v.norm(a), s = sin(rad / 2); return [n[0] * s, n[1] * s, n[2] * s, cos(rad / 2)]; },
  rotate(q, p) {
    const [x, y, z, w] = q, px = p[0], py = p[1], pz = p[2] || 0;
    const tx = 2 * (y * pz - z * py), ty = 2 * (z * px - x * pz), tz = 2 * (x * py - y * px);
    return [px + w * tx + y * tz - z * ty, py + w * ty + z * tx - x * tz, pz + w * tz + x * ty - y * tx];
  },
  /** Euler degrees [pitch x, yaw y, roll z], applied roll, then pitch, then yaw. */
  euler(d) {
    const [x, y, z] = d, cx = cos(x * DEG / 2), sx = sin(x * DEG / 2), cy = cos(y * DEG / 2), sy = sin(y * DEG / 2), cz = cos(z * DEG / 2), sz = sin(z * DEG / 2);
    return [sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
  },
  toEuler(q) {
    const [x, y, z, w] = q, s = 2 * (w * x - y * z);
    if (Math.abs(s) > 0.99999) return [s > 0 ? 90 : -90, 2 * atan2(y, w) / DEG, 0];
    return [asin(s) / DEG, atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) / DEG, atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z)) / DEG];
  },
  /** Rotation whose +Z faces along dir (cameras look down -Z, see lookAt in frame.js). */
  look(dir, up = [0, 1, 0]) {
    const z = v.norm(dir);
    let x = v.cross(up, z);
    if (v.len(x) < 1e-6) x = v.cross([0, 0, 1], z);
    if (v.len(x) < 1e-6) x = [1, 0, 0];
    x = v.norm(x);
    return quat.fromAxes(x, v.cross(z, x), z);
  },
  fromAxes(x, y, z) {
    const t = x[0] + y[1] + z[2];
    let q;
    if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
    else if (x[0] > y[1] && x[0] > z[2]) {
      const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2;
      q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
    }
    else if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
    else { const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]; }
    return quat.norm(q);
  },
  slerp(a, b, t) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    const s = d < 0 ? -1 : 1;
    d = Math.abs(d);
    let ka = 1 - t, kb = t * s;
    if (d < 0.9995) { const th = acos(d), st = sin(th); ka = sin((1 - t) * th) / st; kb = sin(t * th) / st * s; }
    return quat.norm([a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb, a[3] * ka + b[3] * kb]);
  },
};

/** Column-major 4x4 matrices, for rendering only. */
export const mat4 = {
  compose(p, q, s) {
    const [x, y, z, w] = q, [sx, sy, sz] = s;
    return [
      (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
      2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
      2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
      p[0], p[1], p[2], 1];
  },
  mul(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
  /** Inverse of a rotation+translation matrix (a camera or light pose). */
  view(p, q) {
    const m = mat4.compose([0, 0, 0], quat.conj(q), [1, 1, 1]), t = quat.rotate(quat.conj(q), p);
    m[12] = -t[0]; m[13] = -t[1]; m[14] = -t[2];
    return m;
  },
  perspective(fovDeg, aspect, near, far) {
    const f = 1 / tan(fovDeg * DEG / 2), n = 1 / (near - far);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * n, -1, 0, 0, 2 * far * near * n, 0];
  },
  ortho(halfW, halfH, near, far) {
    const n = 1 / (near - far);
    return [1 / halfW, 0, 0, 0, 0, 1 / halfH, 0, 0, 0, 0, 2 * n, 0, 0, 0, (far + near) * n, 1];
  },
  point: (m, p) => {
    const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14], w];
  },
};

export const EASE = {
  linear: (t) => t,
  in: (t) => t * t,
  out: (t) => t * (2 - t),
  inOut: (t) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)),
  back: (t) => 1 + 2.70158 * (t - 1) * (t - 1) * (t - 1) + 1.70158 * (t - 1) * (t - 1),
  bounce(t) {
    if (t < 1 / 2.75) return 7.5625 * t * t;
    if (t < 2 / 2.75) { t -= 1.5 / 2.75; return 7.5625 * t * t + 0.75; }
    if (t < 2.5 / 2.75) { t -= 2.25 / 2.75; return 7.5625 * t * t + 0.9375; }
    t -= 2.625 / 2.75; return 7.5625 * t * t + 0.984375;
  },
  step: (t) => (t < 1 ? 0 : 1),
};

/** One step of mulberry32: returns [next state, value in 0..1). */
export function nextRandom(state) {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return [s, ((t ^ (t >>> 14)) >>> 0) / 4294967296];
}
/** Stateless noise for cosmetic effects: same inputs, same value, no RNG state touched. */
export function hash01(a, b = 0, c = 0) {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul((b | 0) + 0x7f4a7c15, 0x85ebca6b) ^ Math.imul((c | 0) + 0x3c6ef372, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
