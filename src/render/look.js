import { v, quat, tan, DEG } from '../core/math.js';
import { parseColor } from '../core/schema.js';

/** Colours are written as they appear on screen. Light adds up in linear values, which are their squares. */
export const lin = (c) => [c[0] * c[0], c[1] * c[1], c[2] * c[2]];
export const rgb = (c, d = [1, 1, 1]) => parseColor(c) || d;

/** Bloom is gathered at these heights in pixels: 270, 135, 67, ... */
export const BLOOM_TOP = 270;
export const BLOOM_LEVELS = 5;
export const TONES = ['natural', 'film', 'none'];
const DAY = { top: '#5b8def', bottom: '#cfe0f5', clouds: 0.3 };

/** Background of a scene: {top, bottom, sun, clouds, stars}, colours as displayed. */
export function readSky(s, flat) {
  const c = s.sky ?? (flat ? '#1a1d2b' : DAY), many = c && typeof c === 'object' && !Array.isArray(c), top = rgb(many ? c.top ?? c.bottom : c), bottom = rgb(many ? c.bottom ?? c.top : c);
  return { top, bottom, sun: many ? c.sun !== false : false, clouds: (many && c.clouds) || 0, stars: (many && c.stars) || 0 };
}
/** What happens to a finished picture. on says whether it needs more than plain drawing. */
export function readEffects(s, flat) {
  const e = s.effects === false ? { bloom: 0, ao: 0, reflections: 0 } : s.effects || {}, asked = !!s.effects;
  const bloom = e.bloom ?? (flat && !asked ? 0 : 0.5), ao = flat ? 0 : e.ao ?? 1, reflections = flat ? 0 : e.reflections ?? 1;
  return { bloom, ao, reflections, on: bloom > 0 || ao > 0, exposure: e.exposure ?? 1, tone: e.tone ?? (flat ? 'none' : 'natural'), vignette: e.vignette ?? 0, saturation: e.saturation ?? 1, contrast: e.contrast ?? 1 };
}

/** Bring light of any strength onto the screen: linear in, linear 0..1 out. "natural" leaves ordinary colours exactly as they were written. */
export function tone(c, kind) {
  if (kind === 'none') return;
  if (kind === 'film') { for (let i = 0; i < 3; i++) { const x = c[i] * 0.6; c[i] = Math.min(1, x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14)); } return; }
  const peak = Math.max(c[0], c[1], c[2]);
  if (peak <= 0.76) return;
  const top = 1 - 0.0576 / (peak - 0.52), k = top / peak, wash = 1 - 1 / (0.15 * (peak - top) + 1);
  for (let i = 0; i < 3; i++) { const x = c[i] * k; c[i] = x + (top - x) * wash; }
}
/** Exposure, contrast and saturation, before tone mapping. */
export function grade(c, e) {
  for (let i = 0; i < 3; i++) { c[i] *= e.exposure; if (e.contrast !== 1) c[i] = 0.18 * Math.pow(Math.max(0, c[i]) / 0.18, e.contrast); }
  if (e.saturation === 1) return;
  const y = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  for (let i = 0; i < 3; i++) c[i] = Math.max(0, y + (c[i] - y) * e.saturation);
}

const cell = (x, y) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), w = b * b * (3 - 2 * b), p = cell(i, j), q = cell(i + 1, j), r = cell(i, j + 1), s = cell(i + 1, j + 1);
  return p + (q - p) * u + (r - p) * w + (p - q - r + s) * u * w;
}
const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Light arriving from a direction in the sky, for drawing it. The browser's shader does the same sums. */
export function makeSky(f) {
  const T = lin(f.sky.top), B = lin(f.sky.bottom), sun = f.sun, S = f.sky, fog = f.fog?.color, white = sun ? sun.color.map((c, i) => c * Math.max(0.25, -sun.dir[1]) * 0.9 + T[i] * 0.2) : [0.9, 0.9, 0.9], drift = f.time * 0.02;
  return (x, y, z, out) => {
    const k = y > 0 ? Math.sqrt(y) : 0, dim = y < 0 ? 1 - 0.45 * ramp(0, 0.3, -y) : 1;
    for (let i = 0; i < 3; i++) out[i] = (B[i] + (T[i] - B[i]) * k) * dim;
    if (S.stars > 0 && y > 0) {
      const px = x / (1 + y) * 60, pz = z / (1 + y) * 60, i = Math.floor(px), j = Math.floor(pz);
      if (cell(i, j) < S.stars * 0.25) { const d = Math.hypot(px - i - 0.2 - 0.6 * cell(i + 71, j), pz - j - 0.2 - 0.6 * cell(i, j + 37)), g = (1 - ramp(0.03, 0.1, d)) * cell(i + 13, j + 5) * ramp(0, 0.2, y); for (let c = 0; c < 3; c++) out[c] += g; }
    }
    if (sun && S.sun) {
      const d = -(x * sun.dir[0] + y * sun.dir[1] + z * sun.dir[2]);
      if (d > 0) { const g = Math.min(12, ramp(0.9994, 0.9997, d) * 12 + Math.pow(d, 400) * 0.6 + Math.pow(d, 16) * 0.1) * ramp(-0.05, 0.02, y); for (let c = 0; c < 3; c++) out[c] += sun.color[c] * g; }
    }
    if (S.clouds > 0 && y > 0.01) {
      let px = x / (y + 0.12) * 1.4 + drift, pz = z / (y + 0.12) * 1.4, n = 0, a = 0.5;
      for (let o = 0; o < 4; o++) { n += a * noise(px, pz); px = px * 2.03 + 17; pz = pz * 2.03 + 31; a *= 0.5; }
      const d = ramp(0.75 - S.clouds * 0.55, 1.05 - S.clouds * 0.55, n) * ramp(0.01, 0.25, y);
      for (let c = 0; c < 3; c++) out[c] += (white[c] * (1 - 0.35 * d * d) - out[c]) * d * 0.9;
    }
    if (fog) { const h = 1 - ramp(0, 0.22, y); for (let c = 0; c < 3; c++) out[c] += (fog[c] - out[c]) * h; }
  };
}
/** How a pixel of the screen becomes a direction: [right, up, back] scaled to the picture's edges. */
export function skyRays(f) {
  const t = tan(f.cam.fov / 2 * DEG), q = f.cam.q;
  return [v.scale(quat.rotate(q, [1, 0, 0]), t * f.aspect), v.scale(quat.rotate(q, [0, 1, 0]), t), quat.rotate(q, [0, 0, -1])];
}
