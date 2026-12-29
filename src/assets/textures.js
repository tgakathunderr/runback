import { hash01, sin, cos, PI } from '../core/math.js';

const TURN = 2 * PI, soft = (t) => t * t * (3 - 2 * t), clamp = (x) => Math.min(1, Math.max(0, x)), step = (a, b, x) => soft(clamp((x - a) / (b - a)));
const wrap = (i, n) => ((i % n) + n) % n;
/** Smooth noise that repeats after n cells, so textures have no seams. */
function noise(x, y, n, seed, m = n) {
  const i = Math.floor(x), j = Math.floor(y), u = soft(x - i), w = soft(y - j), h = (a, b) => hash01(seed, wrap(a, n), wrap(b, m));
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - w) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * w;
}
/** Several sizes of noise on top of each other. */
function rough(x, y, n, seed, layers = 4) {
  let sum = 0, a = 0.5, k = 1;
  for (let i = 0; i < layers; i++) { sum += a * noise(x * n * k, y * n * k, n * k, seed + i); a *= 0.5; k *= 2; }
  return sum / (1 - a * 2);
}
/** Distances to the nearest and second nearest of scattered points, and the nearest one's number. */
function stones(x, y, n, seed) {
  const px = x * n, py = y * n, i = Math.floor(px), j = Math.floor(py);
  let a = 9, b = 9, id = 0;
  for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) {
    const ci = wrap(i + p, n), cj = wrap(j + q, n), d = Math.sqrt((i + p + 0.15 + 0.7 * hash01(seed, ci, cj) - px) ** 2 + (j + q + 0.15 + 0.7 * hash01(seed + 1, ci, cj) - py) ** 2);
    if (d < a) { b = a; a = d; id = hash01(seed + 2, ci, cj); } else if (d < b) b = d;
  }
  return [a, b, id];
}
/** Each returns how far from the first colour to the second a point is. x and y run from 0 to 1, n is the number of cells. */
const PATTERNS = {
  wood: (x, y, n, s) => { const w = y * n + rough(x, y, 2, s) * 2.2; return clamp(0.5 + 0.5 * sin(w * TURN) * 0.6 + (noise(x * 4, y * 64, 4, s + 9, 64) - 0.5) * 0.7); },
  planks: (x, y, n, s) => { const row = Math.floor(y * n), fy = y * n - row, off = hash01(s, row, 3), u = wrap(x + off, 1), edge = Math.min(fy, 1 - fy) * 6, end = Math.min(u, 1 - u) * n * 6; return Math.min(edge, end) < 0.25 ? 1 : clamp(hash01(s, row, 7) * 0.35 + 0.45 * noise(x * 5, y * 48 + row, 5, s + row, 48)); },
  marble: (x, y, n, s) => { const t = rough(x, y, 4, s, 5); return 1 - step(0, 0.55, Math.abs(sin((x + y) * TURN * Math.max(1, Math.round(n / 4)) + (t - 0.5) * 9))); },
  stone: (x, y, n, s) => { const [a, b] = stones(x, y, n, s); return clamp(rough(x, y, 4, s, 5) * 0.9 + (b - a < 0.05 ? 0.35 : 0)); },
  cobble: (x, y, n, s) => { const [a, b, id] = stones(x, y, n, s); return b - a < 0.12 ? 1 : clamp(id * 0.4 + a * 0.35 + (rough(x, y, 16, s, 2) - 0.5) * 0.25); },
  grass: (x, y, n, s) => clamp(noise(x * 64, y * 20, 64, s, 20) * 0.55 + rough(x, y, n, s + 3, 3) * 0.6 - 0.1),
  sand: (x, y, n, s) => clamp(0.35 + 0.18 * sin((y * n * 2 + rough(x, y, 3, s) * 2) * TURN) + (hash01(s, Math.floor(x * 128), Math.floor(y * 128)) - 0.5) * 0.35),
  dirt: (x, y, n, s) => { const [a] = stones(x, y, n * 2, s); return clamp(rough(x, y, n, s, 5) * 1.1 - (a < 0.18 ? 0.35 : 0)); },
  metal: (x, y, n, s) => clamp(0.3 + 0.4 * noise(x * 2, y * 128, 2, s, 128) + 0.2 * noise(x * n, y * n, n, s + 5)),
  cloth: (x, y, n) => { const k = n * 4, u = Math.floor(x * k), w = Math.floor(y * k), over = (u + w) % 2; return clamp(0.2 + 0.6 * (over ? 1 - Math.abs(2 * (x * k - u) - 1) : 1 - Math.abs(2 * (y * k - w) - 1)) * (over ? 1 : 0.7)); },
  tiles: (x, y, n, s) => { const i = Math.floor(x * n), j = Math.floor(y * n), u = x * n - i, w = y * n - j; return Math.min(u, w, 1 - u, 1 - w) < 0.04 ? 1 : clamp(hash01(s, i, j) * 0.25 + rough(x, y, 8, s, 2) * 0.15); },
  scales: (x, y, n, s) => { const j = Math.floor(y * n), u = x * n + (j % 2) / 2, i = Math.floor(u), fx = u - i - 0.5, fy = y * n - j; return clamp(fy * 0.55 + (fy > 0.55 + 0.45 * Math.sqrt(Math.max(0, 1 - 4 * fx * fx)) ? 0.45 : 0) + hash01(s, wrap(i, n), j) * 0.2); },
  bark: (x, y, n, s) => clamp(1.25 * Math.abs(noise(x * n * 3, y * n / 2, n * 3, s, Math.max(1, Math.round(n / 2))) * 2 - 1) * 0.8 + rough(x, y, 8, s + 4, 2) * 0.25),
  water: (x, y, n, s) => { const ridge = (k, t) => 1 - Math.abs(noise(x * k, y * k, k, t) * 2 - 1); return clamp(ridge(n, s) * 0.5 + ridge(n * 2, s + 1) * 0.3 + ridge(n * 5, s + 2) * 0.15); },
  lava: (x, y, n, s) => { const [a, b] = stones(x + 0.04 * sin(y * TURN * 3), y + 0.04 * cos(x * TURN * 2), n, s); return 1 - step(0.02, 0.22, b - a + (rough(x, y, 8, s, 3) - 0.5) * 0.12); },
};
export const PATTERN_NAMES = Object.keys(PATTERNS);

/** A seamless picture from a pattern: brightness 0..1 for each pixel. */
export function paintPattern(kind, size, cells, seed) {
  const out = new Float32Array(size * size), draw = PATTERNS[kind];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out[y * size + x] = draw((x + 0.5) / size, (y + 0.5) / size, cells, seed);
  return out;
}
/** Bumps from brightness: bright is high. Returns a normal map that repeats without seams. */
export function bumpMap({ w, h, data }, strength) {
  const out = new Uint8Array(w * h * 4), at = (x, y) => { const i = (wrap(y, h) * w + wrap(x, w)) * 4; return (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) / 255; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength * 2, dy = (at(x, y - 1) - at(x, y + 1)) * strength * 2, l = 1 / Math.sqrt(dx * dx + dy * dy + 1), i = (y * w + x) * 4;
    out[i] = (0.5 - dx * l / 2) * 255; out[i + 1] = (0.5 - dy * l / 2) * 255; out[i + 2] = (0.5 + l / 2) * 255; out[i + 3] = 255;
  }
  return { w, h, frames: 1, data: out };
}
