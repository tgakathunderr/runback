import { lin } from './look.js';
import { LEFT } from './bounce.js';

/** Light and shadow for the software renderer. The browser's shader in glsl.js does the same sums. */
const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** How much of nine nearby points of a shadow map are lit. p is 0..1 across the map. */
function look9(map, px, py, pz) {
  const { N, z } = map, x = Math.floor(px * N), y = Math.floor((1 - py) * N);
  let k = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const a = x + i, b = y + j; if (a < 0 || b < 0 || a >= N || b >= N || pz <= z[b * N + a]) k++; }
  return k / 9;
}
function sunShade(maps, P, G, n) {
  for (const s of maps) {
    const m = s.vp, off = s.texel * (1.2 + 1.5 * (1 - n)), x = P[0] + G[0] * off, y = P[1] + G[1] * off, z = P[2] + G[2] * off;
    const u = (m[0] * x + m[4] * y + m[8] * z + m[12]) / 2 + 0.5, w = (m[1] * x + m[5] * y + m[9] * z + m[13]) / 2 + 0.5;
    if (u > 0.004 && w > 0.004 && u < 0.996 && w < 0.996) return look9(s, u, w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / 2 + 0.5 - 0.0002);
  }
  return 1;
}
function spotShade(s, P, G, n, D) {
  const m = s.vp, off = s.texel * D * (1.2 + 1.5 * (1 - n)), x = P[0] + G[0] * off, y = P[1] + G[1] * off, z = P[2] + G[2] * off, w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (w <= 0) return 1;
  return look9(s, (m[0] * x + m[4] * y + m[8] * z + m[12]) / w / 2 + 0.5, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w / 2 + 0.5, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w / 2 + 0.5 - 0.0001);
}

/**
 * A function that lights one point: light(P, G, N, c, metal, rough, out), where P is
 * the place, G the shape's normal, N the bumpy one and c the linear colour. out
 * gets red, green, blue and which part of it came from all around. receive(P, G, N, R)
 * reads the light that other surfaces pass on, for scenes that have it.
 * light.mirror(P, G, N, c, metal, rough, M) says what the point reflects: how
 * much of each colour, what is in the picture already, in which direction, and how far away it is.
 */
export function makeLight(f, maps, receive) {
  const { top, bottom } = f.sky, T = lin(top), B = lin(bottom), amb = f.ambient, mirror = Math.min(1, amb * 2), ortho = f.cam.ortho > 0, away = [f.view[2], f.view[6], f.view[10]], E = [0, 0, 0], F = [0, 0, 0], D = [0, 0, 0], R = [0, 0, 0, 0];
  let A = 0, NV = 0;
  const add = (N, lx, ly, lz, c, k, out) => {
    const n = N[0] * lx + N[1] * ly + N[2] * lz;
    if (n <= 0) return;
    let hx = lx + E[0], hy = ly + E[1], hz = lz + E[2]; const hl = 1 / (Math.sqrt(hx * hx + hy * hy + hz * hz) || 1); hx *= hl; hy *= hl; hz *= hl;
    const nh = Math.max(0, N[0] * hx + N[1] * hy + N[2] * hz), eh = Math.max(0, E[0] * hx + E[1] * hy + E[2] * hz), a2 = A * A, d = nh * nh * (a2 - 1) + 1, f5 = (1 - eh) ** 5, m = 2 * n * NV;
    const s = Math.min(40, a2 / (d * d) * 0.5 / (m + (n + NV - m) * A + 1e-4));
    for (let i = 0; i < 3; i++) out[i] += c[i] * k * n * (D[i] + (F[i] + (1 - F[i]) * f5) * s);
  };
  /** Everything that comes from all around. Leaves the shares of the mirrored part in M, if given. */
  const surround = (P, G, N, c, metal, rough, out, M) => {
    const dx = f.eye[0] - P[0], dy = f.eye[1] - P[1], dz = f.eye[2] - P[2], dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    if (ortho) { E[0] = away[0]; E[1] = away[1]; E[2] = away[2]; } else { E[0] = dx / dist; E[1] = dy / dist; E[2] = dz / dist; }
    const ne = N[0] * E[0] + N[1] * E[1] + N[2] * E[2], r = Math.max(0.08, rough), up = N[1] * 0.5 + 0.5, qx = 1 - r, qy = 0.0425 - 0.0275 * r, qz = 1.04 - 0.572 * r, qw = 0.022 * r - 0.04;
    NV = Math.max(1e-3, ne); A = r * r;
    const z = Math.min(qx * qx, 2 ** (-9.28 * NV)) * qx + qy, ax = qz - 1.04 * z, ay = qw + 1.04 * z, ry = 2 * ne * N[1] - E[1], w = 0.05 + r * 0.6, high = Math.sqrt(Math.max(ry, 0)), open = ramp(-w, w, ry);
    for (let i = 0; i < 3; i++) out[i] = (bottom[i] * 0.55 * (1 - up) + top[i] * up + 0.35) * amb;
    let clear = 1;
    if (receive) {
      receive(P, G, N, R);
      const k = R[3] * (1 - LEFT);
      if (k > 0) { clear = 1 - k + k * Math.min(1, (R[0] + R[1] + R[2]) / (out[0] + out[1] + out[2] + 1e-6)); for (let i = 0; i < 3; i++) out[i] += (R[i] - out[i]) * k; }
    }
    for (let i = 0; i < 3; i++) {
      F[i] = 0.04 + (c[i] - 0.04) * metal; D[i] = c[i] * (1 - metal);
      const low = B[i] * 0.35, sky = low + (B[i] + (T[i] - B[i]) * high - low) * open;
      out[i] = D[i] * out[i] + sky * (F[i] * ax + ay) * mirror * clear;
      if (M) { M[i] = F[i] * ax + ay; M[3 + i] = sky * mirror * clear; M[6 + i] = 2 * ne * N[i] - E[i]; }
    }
    return dist;
  };
  const light = (P, G, N, c, metal, rough, out) => {
    const dist = surround(P, G, N, c, metal, rough, out);
    const around = Math.max(out[0], out[1], out[2]), S = f.sun;
    if (S) {
      const [x, y, z2] = S.dir, n = -(N[0] * x + N[1] * y + N[2] * z2), g = -(G[0] * x + G[1] * y + G[2] * z2);
      if (n > 0 && g > 0) { const k = sunShade(maps.sun, P, G, g); if (k > 0) add(N, -x, -y, -z2, S.color, k, out); }
    }
    for (const s of f.lights) {
      let x = s.p[0] - P[0], y = s.p[1] - P[1], z2 = s.p[2] - P[2]; const d2 = x * x + y * y + z2 * z2, d = Math.sqrt(d2) || 1;
      if (d > s.range) continue;
      x /= d; y /= d; z2 /= d;
      let k = (1 - d / s.range) ** 2 / (1 + d2 * 0.08);
      if (s.dir) {
        const co = -(x * s.dir[0] + y * s.dir[1] + z2 * s.dir[2]);
        if (co < s.cos) continue;
        k *= Math.min(1, (co - s.cos) / (1 - s.cos) * 4);
      }
      if (s.map) { const g = G[0] * x + G[1] * y + G[2] * z2; if (g <= 0) continue; k *= spotShade(maps.spots[s.map.n], P, G, g, d); }
      if (k > 0) add(N, x, y, z2, s.color, k, out);
    }
    out[3] = around; out[4] = dist;
  };
  const spare = [0, 0, 0];
  light.mirror = (P, G, N, c, metal, rough, M) => { M[9] = surround(P, G, N, c, metal, rough, spare, M); };
  return light;
}
