import { STEPS, REFINE, LONG, DULL, SMOOTH, THICK, EDGE, SLACK, CURVED } from './mirror.js';

const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/**
 * Reflections for the software renderer. picture is {rgb, z, w, h}: linear light and
 * depth of what has been drawn. Returns add(i, alpha, M, P, G, rough, curve), which
 * adds to pixel i of out what a point there reflects. M comes from the light function,
 * curve is how much the surface turns from one pixel to the next.
 */
export function reflector(f, { rgb, z, w, h }, out) {
  const { vp, eye, proj, view, fog } = f, ortho = f.cam.ortho > 0, power = f.effects.reflections, fwd = [-view[2], -view[6], -view[10]], S = [0, 0, 0], hit = [0, 0, 0, 0];
  const far = (d) => (d > 1 ? 1e9 : ortho ? (proj[14] - d) / proj[10] : proj[14] / (d + proj[10]));
  const depth = (p) => (p[0] - eye[0]) * fwd[0] + (p[1] - eye[1]) * fwd[1] + (p[2] - eye[2]) * fwd[2];
  const dot = (a, i) => a[0] * view[i] + a[1] * view[i + 4] + a[2] * view[i + 8];
  /** How much the distance of a surface changes from one pixel to the next. */
  const slope = (P, G, own) => {
    const steep = Math.abs(dot(G, 0)) * 2 / (w * proj[0]) + Math.abs(dot(G, 1)) * 2 / (h * proj[5]);
    return ortho ? steep / Math.max(1e-4, Math.abs(dot(G, 2))) : own * own * steep / Math.max(1e-4, Math.abs(G[0] * (P[0] - eye[0]) + G[1] * (P[1] - eye[1]) + G[2] * (P[2] - eye[2])));
  };
  let u = 0, v = 0;
  /** How far behind the picture's surface the ray is after t metres. Leaves its place in the picture in u and v. */
  const behind = (P, R, t) => {
    for (let k = 0; k < 3; k++) S[k] = P[k] + R[k] * t;
    const c = vp[3] * S[0] + vp[7] * S[1] + vp[11] * S[2] + vp[15];
    if (c <= 0) return NaN;
    u = ((vp[0] * S[0] + vp[4] * S[1] + vp[8] * S[2] + vp[12]) / c + 1) / 2; v = (1 - (vp[1] * S[0] + vp[5] * S[1] + vp[9] * S[2] + vp[13]) / c) / 2;
    if (!(u > 0 && v > 0 && u < 1 && v < 1)) return NaN;
    const own = depth(S);
    return own - far(z[Math.floor(v * h) * w + Math.floor(u * w)]) - 0.02 - 0.015 * Math.abs(ortho ? 0 : own);
  };
  /** Follow a ray. Returns how surely it met something, and where in t, u and v. */
  const trace = (P, R) => {
    for (let i = 1, last = 0, open = true; i <= STEPS; i++) {
      const t = LONG * (i / STEPS) ** 2, b = behind(P, R, t), step = t - last;
      if (b !== b) return 0;
      if (b > 0 && (open || b < THICK + step)) {
        let lo = last, hi = t;
        for (let j = 0; j < REFINE; j++) { const m = (lo + hi) / 2; if (behind(P, R, m) > 0) hi = m; else lo = m; }
        if (behind(P, R, hi) < THICK) { hit[3] = hi; return Math.min(1, Math.min(u, 1 - u, v, 1 - v) * EDGE) * (1 - ramp(0.7, 1, hi / LONG)); }
      }
      last = t; open = b <= 0;
    }
    return 0;
  };
  const at = (x, y, o, k) => {
    const X = Math.min(w - 1, Math.max(0, x * w - 0.5)), Y = Math.min(h - 1, Math.max(0, y * h - 0.5)), i = Math.floor(X), j = Math.floor(Y), a = X - i, b = Y - j, p = (j * w + i) * 3, q = i + 1 < w ? 3 : 0, r = j + 1 < h ? w * 3 : 0;
    for (let c = 0; c < 3; c++) o[c] += k * ((rgb[p + c] * (1 - a) + rgb[p + q + c] * a) * (1 - b) + (rgb[p + r + c] * (1 - a) + rgb[p + q + r + c] * a) * b);
  };
  return (i, alpha, M, P, G, rough, curve) => {
    const polish = Math.min(1, (DULL - rough) / (DULL - SMOOTH)), own = depth(P), R = [M[6], M[7], M[8]], from = [0, 0, 0];
    if (polish <= 0 || own > far(z[i]) + SLACK * slope(P, G, own) + 0.004 + 0.0005 * Math.abs(own)) return; // something else is in front of it
    for (let k = 0; k < 3; k++) from[k] = P[k] + G[k] * 0.02;
    const sure = trace(from, R) * polish * (1 - ramp(0.3, 0.8, -(R[0] * fwd[0] + R[1] * fwd[1] + R[2] * fwd[2]))) * (1 - ramp(...CURVED, curve)) * alpha * power * (fog ? 1 - Math.min(1, Math.max(0, (M[9] - fog.near) / (fog.far - fog.near))) : 1);
    if (sure <= 0) return;
    const x = u, y = v, spread = Math.min(0.05, rough * rough * hit[3] * proj[5] * 0.35 / (ortho ? 1 : Math.max(0.1, depth(S)))), e = spread * h / w;
    hit[0] = hit[1] = hit[2] = 0;
    at(x, y, hit, 0.2); at(x - e, y - spread, hit, 0.2); at(x + e, y - spread, hit, 0.2); at(x - e, y + spread, hit, 0.2); at(x + e, y + spread, hit, 0.2);
    for (let k = 0; k < 3; k++) out[i * 3 + k] += M[k] * (hit[k] - M[3 + k]) * sure;
  };
}
