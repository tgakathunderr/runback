import { tone, grade, BLOOM_TOP, BLOOM_LEVELS } from './look.js';

/** Finishing touches for the software renderer: corner shading, bloom and tone mapping. glsl.js has the same steps. */
const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const TAPS = 12, GOLDEN = 2.3999632, REACH = 0.7, WIDEST = 0.12;

/** Average the extra samples of each pixel. */
function shrink(t, w, h, ss) {
  if (ss === 1) return { rgb: t.rgb, sky: t.around, z: t.z };
  const rgb = new Float32Array(w * h * 3), sky = new Float32Array(w * h), z = new Float32Array(w * h), n = ss * ss;
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o++) {
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const s = (y * ss + j) * t.W + x * ss + i; for (let k = 0; k < 3; k++) rgb[o * 3 + k] += t.rgb[s * 3 + k] / n; sky[o] += t.around[s] / n; }
    z[o] = t.z[y * ss * t.W + x * ss];
  }
  return { rgb, sky, z };
}
/** How open each point is, at half size: 1 out in the open, less in corners. */
function openness(f, z, w, h) {
  const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), ortho = f.cam.ortho > 0, [px, py, pz, pw] = [f.proj[0], f.proj[5], f.proj[10], f.proj[14]], far = new Float32Array(W * H), out = new Float32Array(W * H).fill(1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = z[Math.min(h - 1, y * 2 + 1) * w + Math.min(w - 1, x * 2 + 1)]; far[y * W + x] = d > 1 ? 1e4 : ortho ? (pw - d) / pz : pw / (d + pz); }
  const at = (x, y, o) => { const i = Math.min(W - 1, Math.max(0, x)), j = Math.min(H - 1, Math.max(0, y)), d = far[j * W + i], k = ortho ? 1 : d; o[0] = ((i + 0.5) / W * 2 - 1) / px * k; o[1] = (1 - (j + 0.5) / H * 2) / py * k; o[2] = -d; };
  const P = [0, 0, 0], a = [0, 0, 0], b = [0, 0, 0], q = [0, 0, 0], shorter = (near, away) => { const far2 = Math.abs(near[2] - P[2]) >= Math.abs(P[2] - away[2]); for (let i = 0; i < 3; i++) near[i] = far2 ? P[i] - away[i] : near[i] - P[i]; return near; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = far[y * W + x], deep = ortho ? 0 : d;
    if (d >= 1e4 || deep > 90) continue;
    at(x, y, P); at(x + 1, y, a); at(x - 1, y, q);
    const side = shorter(a, q);
    at(x, y - 1, b); at(x, y + 1, q);
    const rise = shorter(b, q);
    let nx = side[1] * rise[2] - side[2] * rise[1], ny = side[2] * rise[0] - side[0] * rise[2], nz = side[0] * rise[1] - side[1] * rise[0]; const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1); nx *= l; ny *= l; nz *= l;
    const reach = Math.min(WIDEST, REACH * py * 0.5 / (ortho ? 1 : d)) * H, m = 52.9829189 * ((x * 0.06711056 + y * 0.00583715) % 1), spin = 6.2831853 * (m % 1);
    let sum = 0;
    for (let i = 0; i < TAPS; i++) {
      const t = spin + i * GOLDEN, r = reach * Math.sqrt((i + 0.5) / TAPS);
      at(Math.round(x + Math.cos(t) * r), Math.round(y - Math.sin(t) * r), q);
      const vx = q[0] - P[0], vy = q[1] - P[1], vz = q[2] - P[2], vv = vx * vx + vy * vy + vz * vz, k = 1 - vv / (REACH * REACH);
      if (k > 0) sum += k * k * Math.max(0, vx * nx + vy * ny + vz * nz - 0.02 - deep * 0.0015) / (Math.sqrt(vv) + 0.01);
    }
    out[y * W + x] = 1 - Math.min(0.95, sum / TAPS * 2.6) * (1 - ramp(50, 90, deep));
  }
  return { W, H, open: blur(out, far, W, H) };
}
/** Smooth over 4x4 neighbours that are about as far away. */
function blur(src, far, W, H) {
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = far[y * W + x], wide = Math.abs(d) * 0.04 + 0.05;
    let s = 0, n = 0;
    for (let j = -2; j < 2; j++) for (let i = -2; i < 2; i++) { const o = Math.min(H - 1, Math.max(0, y + j)) * W + Math.min(W - 1, Math.max(0, x + i)), k = Math.max(0, 1 - Math.abs(far[o] - d) / wide) + 1e-3; s += src[o] * k; n += k; }
    out[y * W + x] = s / n;
  }
  return out;
}
/** Light that spills over from everything brighter than white. */
function bloom(rgb, w, h) {
  const levels = [], c = [0, 0, 0];
  let src = { w, h, d: rgb }, first = true;
  while (src.h > 8 && src.w > 8 && levels.length < BLOOM_LEVELS) {
    const W = src.w >> 1, H = src.h >> 1, d = new Float32Array(W * H * 3), kx = src.w / W, ky = src.h / H;
    for (let y = 0, o = 0; y < H; y++) for (let x = 0; x < W; x++, o += 3) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      sample(src, (x + 0.5) * kx + i - 0.5, (y + 0.5) * ky + j - 0.5, c);
      const [r, g, b] = c;
      if (!first) { d[o] += r / 4; d[o + 1] += g / 4; d[o + 2] += b / 4; continue; }
      const p = Math.max(r, g, b);
      if (p > 1) { const k = (p - 1) / p, q = k / (1 + p * k * 0.05) / 4; d[o] += r * q; d[o + 1] += g * q; d[o + 2] += b * q; }
    }
    src = { w: W, h: H, d }; first = false;
    if (H <= BLOOM_TOP) levels.push(src);
  }
  for (let i = levels.length - 2; i >= 0; i--) spread(levels[i], levels[i + 1]);
  return levels[0];
}
/** Add a smaller picture onto a larger one, smoothly enlarged. */
function spread(to, from) {
  const c = [0, 0, 0], reach = from.w / to.w;
  for (let y = 0, o = 0; y < to.h; y++) for (let x = 0; x < to.w; x++, o += 3) {
    const u = (x + 0.5) * reach, w = (y + 0.5) * (from.h / to.h);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { sample(from, u + i, w + j, c); const k = (i ? 1 : 2) * (j ? 1 : 2) / 16; to.d[o] += c[0] * k; to.d[o + 1] += c[1] * k; to.d[o + 2] += c[2] * k; }
  }
}
function sample({ w, h, d }, x, y, out) {
  const fx = Math.min(w - 1, Math.max(0, x - 0.5)), fy = Math.min(h - 1, Math.max(0, y - 0.5)), i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, a = (j * w + i) * 3, b = i + 1 < w ? 3 : 0, c = j + 1 < h ? w * 3 : 0;
  for (let k = 0; k < 3; k++) out[k] = (d[a + k] * (1 - u) + d[a + b + k] * u) * (1 - v) + (d[a + c + k] * (1 - u) + d[a + b + c + k] * u) * v;
}
function sampleOne({ W, H, open }, x, y) {
  const fx = Math.min(W - 1, Math.max(0, x - 0.5)), fy = Math.min(H - 1, Math.max(0, y - 0.5)), i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, a = j * W + i, b = i + 1 < W ? 1 : 0, c = j + 1 < H ? W : 0;
  return (open[a] * (1 - u) + open[a + b] * u) * (1 - v) + (open[a + c] * (1 - u) + open[a + b + c] * u) * v;
}

/** Turn collected light into the finished picture: {w, h, data: RGBA, ids}. reflect works out what smooth surfaces show of it. */
export function finish(t, f, w, h, ss, reflect) {
  const e = f.effects, { rgb, sky, z } = shrink(t, w, h, ss), shown = reflect?.({ rgb, z, w, h }), data = new Uint8Array(w * h * 4), ids = new Int32Array(w * h), ao = e.ao > 0 ? openness(f, z, w, h) : null, glow = e.bloom > 0 ? bloom(rgb, w, h) : null, c = [0, 0, 0], g = [0, 0, 0];
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const k = ao ? Math.max(0, 1 - (1 - sampleOne(ao, (x + 0.5) / w * ao.W, (y + 0.5) / h * ao.H)) * Math.min(1, sky[i]) * e.ao) : 1;
    if (glow) sample(glow, (x + 0.5) / w * glow.w, (y + 0.5) / h * glow.h, g);
    for (let j = 0; j < 3; j++) c[j] = Math.max(0, rgb[i * 3 + j] * k + (shown ? shown[i * 3 + j] : 0)) + g[j] * e.bloom;
    grade(c, e); tone(c, e.tone);
    const d = ((x + 0.5) / w - 0.5) ** 2 + ((y + 0.5) / h - 0.5) ** 2, edge = 1 - e.vignette * ramp(0.15, 0.75, d * 2);
    for (let j = 0; j < 3; j++) data[i * 4 + j] = Math.min(255, Math.sqrt(Math.max(0, c[j])) * edge * 255 + 0.5);
    data[i * 4 + 3] = 255;
    ids[i] = t.ids[y * ss * t.W + x * ss];
  }
  return { w, h, data, ids };
}
