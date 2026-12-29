import { mat4 } from '../core/math.js';
import { getSprite } from '../assets/sprite.js';
import { skinMesh } from '../assets/rig.js';
import { lin, makeSky, skyRays } from './look.js';
import { planes, touches } from './lights.js';
import { makeLight } from './shade.js';
import { gatherLight, reader } from './bounce.js';
import { finish } from './post.js';
import { reflector } from './soft-mirror.js';
import { drawUi } from './soft-ui.js';
import { LOOK, lump, paintPoint, placeInside, shifted } from './soft-paint.js';

const SUN_MAP = 768, SPOT_MAP = 384;

/**
 * Software renderer: draws a frame to RGBA with no GPU, plus an id buffer that
 * says which entity owns each pixel. Shading matches the WebGL renderer.
 */
export function renderSoft(bundle, f, { width = f.size[0], height = f.size[1], ss = 1, idsOnly = false } = {}) {
  const W = width * ss, H = height * ss, t = { W, H, rgb: new Float32Array(idsOnly ? 0 : W * H * 3), around: new Float32Array(idsOnly ? 0 : W * H), z: new Float32Array(W * H).fill(Infinity), ids: new Int32Array(W * H), idsOnly };
  const bent = new Map(), pose = (d) => { const p = d.skin ? { ...d, mesh: bend(bent, d), rest: d.mesh.positions } : d; return d.paint?.js.move ? shifted(p, f.time) : p; }, draws = f.draws.filter((d) => d.seen || d.shadow).map(pose), solid = [], glass = [];
  const light = idsOnly || f.flat ? null : makeLight(f, shadowMaps(f, draws), received(f));
  for (const d of draws) if (d.seen) (d.opacity < 1 || d.soft ? glass : solid).push(d);
  const depth = (d) => (d.m[12] - f.eye[0]) ** 2 + (d.m[13] - f.eye[1]) ** 2 + (d.m[14] - f.eye[2]) ** 2, order = (a, b) => a.layer - b.layer || a.z - b.z;
  if (f.flat) solid.sort(order); else solid.sort((a, b) => depth(a) - depth(b));
  glass.sort(f.flat ? order : (a, b) => depth(b) - depth(a));
  const draw = (list) => { for (const d of list) drawMesh(t, f, d, light, d.opacity < 1 || d.soft, bundle); };
  if (f.flat) { paintSky(t, f); draw([...solid, ...glass].sort(order)); } else { draw(solid); paintSky(t, f); draw(glass); }
  if (idsOnly) return { w: W, h: H, ids: t.ids };
  const out = finish(t, f, width, height, ss, f.mirrors.length ? (picture) => reflections(f, f.mirrors.map(pose), light, picture, bundle) : null);
  drawUi(out, f, bundle);
  return out;
}
/** What smooth surfaces show of the rest of the picture, as light to add to it. They are drawn once more for this. */
function reflections(f, draws, light, picture, bundle) {
  const { w, h } = picture, out = new Float32Array(w * h * 3), t = { W: w, H: h, z: new Float32Array(w * h).fill(Infinity), mirror: reflector(f, picture, out) };
  for (const d of draws) drawMesh(t, f, { ...d, id: 0 }, light, d.opacity < 1, bundle);
  return out;
}
/** Light passed on between surfaces, if the scene wants it. */
function received({ bounce }) {
  const grid = bounce && gatherLight(bounce);
  return grid ? reader(grid) : null;
}
/** Several materials of one character share its bent shape. */
function bend(done, d) {
  if (!done.has(d.id)) done.set(d.id, skinMesh(d.mesh, d.skin));
  return done.get(d.id);
}

/** The sky goes behind whatever has been drawn already. */
function paintSky(t, f) {
  if (t.idsOnly) return;
  if (f.flat || f.cam.ortho > 0) {
    const a = lin(f.sky.top), b = lin(f.sky.bottom);
    for (let y = 0; y < t.H; y++) { const k = Math.min(1, (y + 0.5) / t.H * 1.15); for (let x = 0, i = y * t.W * 3; x < t.W; x++, i += 3) if (t.z[i / 3] > 1) for (let c = 0; c < 3; c++) t.rgb[i + c] = a[c] + (b[c] - a[c]) * k; }
    return;
  }
  const sky = makeSky(f), [R, U, A] = skyRays(f), c = [0, 0, 0];
  for (let y = 0, i = 0; y < t.H; y++) for (let x = 0; x < t.W; x++, i += 3) {
    if (t.z[i / 3] <= 1) continue;
    const u = (x + 0.5) / t.W * 2 - 1, w = 1 - (y + 0.5) / t.H * 2, dx = A[0] + R[0] * u + U[0] * w, dy = A[1] + R[1] * u + U[1] * w, dz = A[2] + R[2] * u + U[2] * w, l = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
    sky(dx * l, dy * l, dz * l, c);
    t.rgb[i] = c[0]; t.rgb[i + 1] = c[1]; t.rgb[i + 2] = c[2];
  }
}

function shadowMaps(f, draws) {
  const casters = draws.filter((d) => d.shadow && !d.soft && !(d.opacity < 0.5)), spots = f.lights.filter((l) => l.map).map((l) => l.map);
  return { sun: (f.sun?.maps || []).map((m) => ({ ...shadowMap(m.vp, casters, SUN_MAP), texel: 2 * m.r / SUN_MAP })), spots: spots.map((m) => ({ ...shadowMap(m.vp, casters, SPOT_MAP), texel: m.spread / SPOT_MAP })) };
}
function shadowMap(vp, draws, N) {
  const z = new Float32Array(N * N).fill(1), sides = planes(vp).filter((_, i) => i !== 4);
  for (const d of draws) {
    if (!touches(sides, d.ball)) continue;
    const m = mat4.mul(vp, d.m), P = d.mesh.positions, I = d.mesh.indices, n = P.length / 3, S = new Float32Array(n * 4), end = d.count ? d.at + d.count : I.length;
    for (let i = 0; i < n; i++) {
      const x = P[i * 3], y = P[i * 3 + 1], q = P[i * 3 + 2], w = m[3] * x + m[7] * y + m[11] * q + m[15];
      S[i * 4] = ((m[0] * x + m[4] * y + m[8] * q + m[12]) / w + 1) / 2 * N;
      S[i * 4 + 1] = (1 - (m[1] * x + m[5] * y + m[9] * q + m[13]) / w) / 2 * N;
      S[i * 4 + 2] = Math.max(0, ((m[2] * x + m[6] * y + m[10] * q + m[14]) / w + 1) / 2);
      S[i * 4 + 3] = w;
    }
    for (let i = d.at || 0; i < end; i += 3) shadowTriangle(z, N, S, I[i] * 4, I[i + 1] * 4, I[i + 2] * 4);
  }
  return { z, vp, N };
}
function shadowTriangle(z, N, S, a, b, c) {
  if (S[a + 3] <= 0.01 || S[b + 3] <= 0.01 || S[c + 3] <= 0.01) return;
  const area = (S[b] - S[a]) * (S[c + 1] - S[a + 1]) - (S[c] - S[a]) * (S[b + 1] - S[a + 1]);
  if (Math.abs(area) < 1e-9) return;
  const x0 = Math.max(0, Math.floor(Math.min(S[a], S[b], S[c]))), x1 = Math.min(N - 1, Math.ceil(Math.max(S[a], S[b], S[c]))), y0 = Math.max(0, Math.floor(Math.min(S[a + 1], S[b + 1], S[c + 1]))), y1 = Math.min(N - 1, Math.ceil(Math.max(S[a + 1], S[b + 1], S[c + 1])));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + 0.5, py = y + 0.5, u = ((S[c] - S[b]) * (py - S[b + 1]) - (S[c + 1] - S[b + 1]) * (px - S[b])) / area, w = ((S[a] - S[c]) * (py - S[c + 1]) - (S[a + 1] - S[c + 1]) * (px - S[c])) / area, q = 1 - u - w;
    if (u < 0 || w < 0 || q < 0) continue;
    const d = u * S[a + 2] + w * S[b + 2] + q * S[c + 2];
    if (d < z[y * N + x]) z[y * N + x] = d;
  }
}

/** Vertex layout after transform: clip xyzw, world xyz, normal xyz, uv, colour rgb, place in the thing itself xyz (only with a paint). */
const STRIDE = 18;
function drawMesh(t, f, d, light, blend, bundle) {
  const { positions: P, normals: N, uvs: U, indices: I, colors: K } = d.mesh, M = d.m, V = mat4.mul(f.vp, M), n = P.length / 3, B = new Float64Array(n * STRIDE);
  const sx = 1 / (M[0] ** 2 + M[1] ** 2 + M[2] ** 2 || 1), sy = 1 / (M[4] ** 2 + M[5] ** 2 + M[6] ** 2 || 1), sz = 1 / (M[8] ** 2 + M[9] ** 2 + M[10] ** 2 || 1);
  let out = 63;
  for (let i = 0, o = 0; i < n; i++, o += STRIDE) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], a = N[i * 3] * sx, b = N[i * 3 + 1] * sy, c = N[i * 3 + 2] * sz;
    const cx = V[0] * x + V[4] * y + V[8] * z + V[12], cy = V[1] * x + V[5] * y + V[9] * z + V[13], cz = V[2] * x + V[6] * y + V[10] * z + V[14], cw = V[3] * x + V[7] * y + V[11] * z + V[15];
    B[o] = cx; B[o + 1] = cy; B[o + 2] = cz; B[o + 3] = cw;
    B[o + 4] = M[0] * x + M[4] * y + M[8] * z + M[12];
    B[o + 5] = M[1] * x + M[5] * y + M[9] * z + M[13];
    B[o + 6] = M[2] * x + M[6] * y + M[10] * z + M[14];
    B[o + 7] = M[0] * a + M[4] * b + M[8] * c; B[o + 8] = M[1] * a + M[5] * b + M[9] * c; B[o + 9] = M[2] * a + M[6] * b + M[10] * c;
    B[o + 10] = U[i * 2];
    B[o + 11] = U[i * 2 + 1];
    B[o + 12] = K ? K[i * 3] ** 2 : 1;
    B[o + 13] = K ? K[i * 3 + 1] ** 2 : 1;
    B[o + 14] = K ? K[i * 3 + 2] ** 2 : 1;
    out &= (cx < -cw ? 1 : 0) | (cx > cw ? 2 : 0) | (cy < -cw ? 4 : 0) | (cy > cw ? 8 : 0) | (cz < -cw ? 16 : 0) | (cz > cw ? 32 : 0);
  }
  if (out) return;
  if (d.paint && !t.idsOnly) placeInside(B, STRIDE, 15, d);
  const map = (name) => (name && !t.idsOnly ? getSprite(bundle, name) : null);
  const mat = { ...d, c: lin(d.color), g: d.glowColor && lin(d.glowColor), img: d.tex && getSprite(bundle, d.tex), bumps: map(d.normal), skinMap: map(d.surface), shine: map(d.glowMap), light: d.lit ? light : null, blend, f }, get = (i) => B.subarray(i * STRIDE, i * STRIDE + STRIDE), end = d.count ? d.at + d.count : I.length;
  for (let i = d.at || 0; i < end; i += 3) {
    const a = get(I[i]), b = get(I[i + 1]), c = get(I[i + 2]);
    if (a[2] >= -a[3] && b[2] >= -b[3] && c[2] >= -c[3]) raster(t, a, b, c, mat);
    else { const poly = clipNear([a, b, c]); for (let k = 2; k < poly.length; k++) raster(t, poly[0], poly[k - 1], poly[k], mat); }
  }
}
function clipNear(p) {
  const out = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], da = a[2] + a[3], db = b[2] + b[3];
    if (da >= 0) out.push(a);
    if (da * db < 0) { const t = da / (da - db); out.push(a.map((x, k) => x + (b[k] - x) * t)); }
  }
  return out;
}

function raster(t, a, b, c, m) {
  const { W, H } = t, wa = 1 / a[3], wb = 1 / b[3], wc = 1 / c[3];
  const ax = (a[0] * wa + 1) * W / 2, ay = (1 - a[1] * wa) * H / 2, bx = (b[0] * wb + 1) * W / 2, by = (1 - b[1] * wb) * H / 2, cx = (c[0] * wc + 1) * W / 2, cy = (1 - c[1] * wc) * H / 2;
  const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (area === 0 || (area > 0 && !m.two) || area !== area) return;
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))), y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)));
  const az = a[2] * wa, bz = b[2] * wb, cz = c[2] * wc, inv = 1 / area, flat = m.f.flat, side = area > 0 ? -1 : 1;
  const dux = -(cy - by) * inv, dvx = -(ay - cy) * inv, tri = t.idsOnly ? null : { side, near: m.paint?.js.bump ? { w: [wa, wb, wc], dux, dvx, duy: (cx - bx) * inv, dvy: (ax - cx) * inv } : null, lod: 0.5 * Math.log2(detail(a, b, c, area) * m.tile[0] * m.tile[1] || 1e-20), axes: m.bumps ? slopes(a, b, c, side) : null, curve: t.mirror ? turning([a, b, c], [[ax, ay], [bx, by], [cx, cy]]) : 0 };
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    let u = ((cx - bx) * (py - by) - (cy - by) * (x0 + 0.5 - bx)) * inv, w = ((ax - cx) * (py - cy) - (ay - cy) * (x0 + 0.5 - cx)) * inv;
    for (let x = x0, i = y * W + x0; x <= x1; x++, i++, u += dux, w += dvx) {
      const q = 1 - u - w;
      if (u < -1e-9 || w < -1e-9 || q < -1e-9) continue;
      const z = u * az + w * bz + q * cz;
      if (!flat && z >= t.z[i]) continue;
      if (z > 1) continue;
      if (t.idsOnly) { if (m.id > 0) { t.z[i] = z; t.ids[i] = m.id; } continue; }
      const pa = u * wa, pb = w * wb, pc = q * wc, k = 1 / (pa + pb + pc);
      if (shade(t, i, a, b, c, pa * k, pb * k, pc * k, m, tri) && !m.blend) { t.z[i] = z; t.ids[i] = m.id; } else if (m.blend && m.id > 0) t.ids[i] = m.id;
    }
  }
}
/** How much of the texture one pixel covers: area in texture units over area in pixels. */
const detail = (a, b, c, area) => Math.abs((b[10] - a[10]) * (c[11] - a[11]) - (c[10] - a[10]) * (b[11] - a[11])) / (Math.abs(area) || 1);
/** How much a rounded surface turns from one pixel to the next: the greatest change along the triangle's sides. */
function turning(corners, at) {
  const N = corners.map((p) => { const l = Math.hypot(p[7], p[8], p[9]) || 1; return [p[7] / l, p[8] / l, p[9] / l]; });
  return Math.max(...[[0, 1], [1, 2], [2, 0]].map(([i, j]) => Math.hypot(N[i][0] - N[j][0], N[i][1] - N[j][1], N[i][2] - N[j][2]) / Math.max(1, Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]))));
}
/** Directions in the world along which the texture runs, for normal maps. */
function slopes(a, b, c, side) {
  const e = [4, 5, 6].map((k) => b[k] - a[k]), g = [4, 5, 6].map((k) => c[k] - a[k]);
  return { e, g, u: [(b[10] - a[10]) * side, (c[10] - a[10]) * side], w: [(b[11] - a[11]) * side, (c[11] - a[11]) * side] };
}

const halves = new WeakMap();
/** Smaller copies of a picture, so that distant surfaces don't flicker. */
function sizes(img) {
  if (halves.has(img)) return halves.get(img);
  const out = [img];
  for (let s = img; img.frames <= 1 && s.w > 1 && s.h > 1;) {
    const w = s.w >> 1, h = s.h >> 1, d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) { const i = ((y * 2) * s.w + x * 2) * 4 + k; d[(y * w + x) * 4 + k] = (s.data[i] + s.data[i + 4] + s.data[i + s.w * 4] + s.data[i + s.w * 4 + 4]) / 4; }
    out.push(s = { w, h, data: d, frames: 1 });
  }
  out.top = 0.5 * Math.log2(img.w * img.h);
  halves.set(img, out);
  return out;
}
const TEXEL = [0, 0, 0, 0];
/** Read a texture into TEXEL, 0..1. x and y run from its top left corner. */
function read(img, x, y, smooth, lod, repeat) {
  const all = sizes(img), k = lod + all.top, { w, h, data } = all[k > 0.5 ? Math.min(all.length - 1, Math.round(k)) : 0];
  if (!smooth) { const o = (Math.min(h - 1, Math.max(0, Math.floor(y * h))) * w + Math.min(w - 1, Math.max(0, Math.floor(x * w)))) * 4; for (let c = 0; c < 4; c++) TEXEL[c] = data[o + c] / 255; return; }
  const fx = x * w - 0.5, fy = y * h - 0.5, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j, at = (n, max) => (repeat ? ((n % max) + max) % max : Math.min(max - 1, Math.max(0, n)));
  const a = at(j, h) * w, b = at(j + 1, h) * w, p = at(i, w), q = at(i + 1, w);
  for (let c = 0; c < 4; c++) TEXEL[c] = ((data[(a + p) * 4 + c] * (1 - u) + data[(a + q) * 4 + c] * u) * (1 - v) + (data[(b + p) * 4 + c] * (1 - u) + data[(b + q) * 4 + c] * u) * v) / 255;
}

const STILL = [0, 0], C = [0, 0, 0], P3 = [0, 0, 0], G3 = [0, 0, 0], N3 = [0, 0, 0], OUT = [0, 0, 0, 0, 0];
/** Turn the resting normal by what the normal map says. Same construction as in the browser's shader. */
function bend3({ e, g, u, w }, n) {
  const x = [g[1] * n[2] - g[2] * n[1], g[2] * n[0] - g[0] * n[2], g[0] * n[1] - g[1] * n[0]], y = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
  const T = x.map((c, i) => c * u[0] + y[i] * u[1]), B = x.map((c, i) => c * w[0] + y[i] * w[1]), k = 1 / Math.sqrt(Math.max(T[0] ** 2 + T[1] ** 2 + T[2] ** 2, B[0] ** 2 + B[1] ** 2 + B[2] ** 2, 1e-20));
  const [a, b, c] = [TEXEL[0] * 2 - 1, TEXEL[1] * 2 - 1, TEXEL[2] * 2 - 1];
  for (let i = 0; i < 3; i++) N3[i] = T[i] * k * a + B[i] * k * b + n[i] * c;
  const l = 1 / (Math.sqrt(N3[0] ** 2 + N3[1] ** 2 + N3[2] ** 2) || 1);
  for (let i = 0; i < 3; i++) N3[i] *= l;
}
function shade(t, i, a, b, c, pa, pb, pc, m, tri) {
  const at = (k) => a[k] * pa + b[k] * pb + c[k] * pc, [du, dw] = m.slide || STILL, u = at(10) * m.tile[0] + du, w = at(11) * m.tile[1] + dw, { lod } = tri;
  C[0] = m.c[0] * at(12); C[1] = m.c[1] * at(13); C[2] = m.c[2] * at(14);
  let alpha = m.opacity;
  if (m.img) {
    const x = u - Math.floor(u === m.tile[0] ? u - 1e-6 : u), y = w - Math.floor(w === m.tile[1] ? w - 1e-6 : w);
    read(m.img, m.uv[0] + (m.uv[2] - m.uv[0]) * x, 1 - y, m.smooth, lod, m.uv[2] - m.uv[0] === 1);
    if (TEXEL[3] < 0.5 && !m.blend) return false;
    alpha *= TEXEL[3];
    for (let k = 0; k < 3; k++) C[k] *= TEXEL[k] * TEXEL[k];
  }
  if (m.soft) {
    const dx = at(10) - 0.5, dy = at(11) - 0.5, k = 1 - Math.sqrt(dx * dx + dy * dy) * 2;
    if (k <= 0) return false;
    alpha *= Math.min(1, k * 2.5);
  }
  LOOK.metal = m.metal; LOOK.rough = m.rough; LOOK.glow = m.glow; LOOK.glowing = m.g;
  if (m.paint) { alpha = paintPoint(at, m, tri.side, C, alpha); if (alpha < 0.5 && !m.blend) return false; tri.at = m.paint.js.bump ? [[a, b, c], [pa, pb, pc]] : null; }
  if (t.mirror) {
    const [metal, rough] = aim(at, u, w, lod, m, tri);
    m.light.mirror(P3, G3, N3, C, metal, rough, SHOWN);
    t.mirror(i, alpha, SHOWN, P3, G3, Math.max(0.08, rough), tri.curve);
    return false;
  }
  let around = 0;
  if (m.light) around = lit(at, u, w, lod, m, tri); else for (let k = 0; k < 3; k++) OUT[k] = C[k] * Math.max(1, LOOK.glow);
  const o = i * 3, T = t.rgb;
  for (let k = 0; k < 3; k++) T[o + k] = m.blend ? T[o + k] + (OUT[k] - T[o + k]) * alpha : OUT[k];
  t.around[i] = m.blend ? t.around[i] * (1 - alpha) : around;
  return true;
}
const SHOWN = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
/** Where a point is and which way it faces, into P3, G3 and N3. Returns how metallic and rough it is. */
function aim(at, u, w, lod, m, tri) {
  for (let k = 0; k < 3; k++) { P3[k] = at(4 + k); G3[k] = at(7 + k) * tri.side; }
  const l = 1 / (Math.sqrt(G3[0] ** 2 + G3[1] ** 2 + G3[2] ** 2) || 1);
  for (let k = 0; k < 3; k++) N3[k] = G3[k] *= l;
  if (m.bumps) { read(m.bumps, u, 1 - w, true, lod, true); bend3(tri.axes, G3); }
  if (tri.near) lump(...tri.at, tri, m, N3);
  let { metal, rough } = LOOK;
  if (m.skinMap) { read(m.skinMap, u, 1 - w, true, lod, true); rough *= TEXEL[1]; metal *= TEXEL[2]; }
  return [metal, rough];
}
/** Light one point into OUT. Returns which part of it came from all around. */
function lit(at, u, w, lod, m, tri) {
  const { fog } = m.f, [metal, rough] = aim(at, u, w, lod, m, tri);
  m.light(P3, G3, N3, C, metal, rough, OUT);
  const { glow, glowing } = LOOK;
  if (glow > 0) {
    if (m.shine) { read(m.shine, u, 1 - w, true, lod, true); for (let k = 0; k < 3; k++) OUT[k] += TEXEL[k] * TEXEL[k] * (glowing ? glowing[k] : 1) * glow; } else for (let k = 0; k < 3; k++) OUT[k] += (glowing ? glowing[k] : C[k]) * glow;
  }
  let around = OUT[3] / Math.max(1e-4, OUT[0], OUT[1], OUT[2]);
  if (fog) { const k = Math.min(1, Math.max(0, (OUT[4] - fog.near) / (fog.far - fog.near))); for (let c = 0; c < 3; c++) OUT[c] += (fog.color[c] - OUT[c]) * k; around *= 1 - k; }
  return around;
}
