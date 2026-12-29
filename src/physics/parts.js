import { v, quat, sin, cos, PI } from '../core/math.js';
import { RING_PIECES } from '../core/components.js';
import { partMesh, sizeOfPart, turnOfPart } from '../assets/mesh.js';
import { boxHull, cylinderHull, coneHull, wedgeHull, cloudHull, makeHull } from './shapes.js';

/** Corners at each end of a piece of a ring; radius of the ring and of what it is bent from, in a unit box. */
const CORNERS = 6, BENT = [0.36, 0.14];
/** Half of what a flat thing measures at least. */
const FLAT = 0.005;
const ROUNDS = 12, EVEN = 1e-6;
const EXACT = { box: boxHull, cylinder: (x, y, z) => cylinderHull(x, y, z), cone: (x, y, z) => coneHull(x, y, z), wedge: wedgeHull };

/** The points of a mesh as a list. */
const pointsOf = ({ positions: P }, [x, y, z]) => Array.from({ length: P.length / 3 }, (_, i) => [P[i * 3] * x, P[i * 3 + 1] * y, P[i * 3 + 2] * z]);
/** A hull around points, also when they all lie in one plane. */
function around(points) {
  const hull = cloudHull(points);
  if (hull) return hull;
  const lo = [0, 1, 2].map((i) => Math.min(...points.map((p) => p[i]))), hi = [0, 1, 2].map((i) => Math.max(...points.map((p) => p[i]))), h = boxHull(...lo.map((a, i) => Math.max(FLAT, (hi[i] - a) / 2)));
  return moved(h, (p) => p.map((x, i) => x + (lo[i] + hi[i]) / 2), 1);
}
/** The same hull with every corner somewhere else. way is -1 if that turns it inside out, as in a mirror. */
const moved = (h, to, way) => makeHull(Array.from({ length: h.V.length / 3 }, (_, i) => to([h.V[i * 3], h.V[i * 3 + 1], h.V[i * 3 + 2]])), way < 0 ? h.F.map((loop) => [...loop].reverse()) : h.F);
/** The pieces of a ring that lies flat in a box of this size. */
function ring([x, y, z]) {
  const end = (i) => Array.from({ length: CORNERS }, (_, k) => { const a = i / RING_PIECES * 2 * PI, b = k / CORNERS * 2 * PI, r = BENT[0] + BENT[1] * cos(b); return [cos(a) * r * x, sin(b) * BENT[1] * y, sin(a) * r * z]; });
  return Array.from({ length: RING_PIECES }, (_, i) => around([...end(i), ...end((i + 1) % RING_PIECES)]));
}
const isEven = (size) => Math.max(...size) - Math.min(...size) < EVEN;
/** The solid pieces of one part of this size, around its own middle: hulls, or {r, hh} for a ball or a capsule. */
function pieces(part, size, k) {
  const { shape = 'box' } = part;
  if (EXACT[shape]) return [EXACT[shape](...size.map((x) => x / 2))];
  if (shape === 'torus') return ring(size);
  const round = (shape === 'sphere' && isEven(size)) || (shape === 'capsule' && isEven([size[0], size[2]])), by = Math.abs(k[0]);
  if (round && isEven(k.map(Math.abs))) return [{ r: size[0] * by / 2, hh: Math.max(0, (size[1] - size[0]) * by / 2) }];
  const whole = partMesh(part, size); // says so if something about the part is wrong
  if (shape === 'tube') return part.path.slice(1).map((p, i) => around(pointsOf(partMesh({ ...part, path: [part.path[i], p] }, size), size)));
  return [around(pointsOf(whole, size))];
}
/** One collider shape for each solid piece of a list of parts, scaled by k, with offset added. */
export function partShapes(parts, k, offset) {
  return parts.flatMap((part) => {
    const given = sizeOfPart(part), flip = given.map((x) => (x < 0 ? -1 : 1)), size = given.map((x) => Math.max(Math.abs(x), FLAT * 2));
    const q = turnOfPart(part), lp = v.add(offset, v.mul(part.pos || [0, 0, 0], k)), way = Math.sign(k[0] * k[1] * k[2] * flip[0] * flip[1] * flip[2]);
    return pieces(part, size, k).map((h) => (h.r ? { t: 'round', ...h, up: v.norm(v.mul(quat.rotate(q, [0, 1, 0]), k)), lp } : { t: 'hull', h: moved(h, (p) => v.mul(quat.rotate(q, v.mul(p, flip)), k), way), lp }));
  });
}

/** Volume of a shape, its volume times where its middle is, and how that is spread: the integral of x_i x_j, as xx yy zz xy xz yz. */
function moments({ t, r, hh, up, h, lp }) {
  if (t === 'round') {
    const ball = 4 / 3 * PI * r ** 3, rod = PI * r * r * 2 * hh, m = ball + rod, across = (ball / 5 + rod / 4) * r * r, along = ball * (hh * hh + 0.75 * hh * r + r * r / 5) + rod * hh * hh / 3;
    return { m, at: v.scale(lp, m), c: PAIRS.map(([x, y]) => (x === y ? across : 0) + (along - across) * up[x] * up[y] + m * lp[x] * lp[y]) };
  }
  const out = { m: 0, at: [0, 0, 0], c: [0, 0, 0, 0, 0, 0] }, corner = (i) => [h.V[i * 3] + lp[0], h.V[i * 3 + 1] + lp[1], h.V[i * 3 + 2] + lp[2]];
  // Every triangle of the surface makes a wedge with the origin; those that face it count negative.
  for (const loop of h.F) for (let i = 2; i < loop.length; i++) {
    const a = corner(loop[0]), b = corner(loop[i - 1]), c = corner(loop[i]), d = v.dot(a, v.cross(b, c)), s = v.add(v.add(a, b), c);
    out.m += d / 6;
    for (let k = 0; k < 3; k++) out.at[k] += d / 24 * s[k];
    PAIRS.forEach(([x, y], k) => { out.c[k] += d / 120 * (s[x] * s[y] + a[x] * a[y] + b[x] * b[y] + c[x] * c[y]); });
  }
  return out;
}
const PAIRS = [[0, 0], [1, 1], [2, 2], [0, 1], [0, 2], [1, 2]];
/**
 * How a body of several shapes balances: com, its centre of mass; axes, a turn to the directions about which it spins evenly;
 * spin, one over its inertia about each of them for a mass of 1; and volume.
 */
export function balance(shapes) {
  const all = shapes.map(moments), m = all.reduce((s, x) => s + x.m, 0), com = v.scale(all.reduce((s, x) => v.add(s, x.at), [0, 0, 0]), 1 / m);
  const c = PAIRS.map(([x, y], k) => all.reduce((s, o) => s + o.c[k], 0) / m - com[x] * com[y]);
  const { axes, value } = principal([[c[1] + c[2], -c[3], -c[4]], [-c[3], c[0] + c[2], -c[5]], [-c[4], -c[5], c[0] + c[1]]]);
  return { com, axes, spin: value.map((x) => 1 / Math.max(x, 1e-9)), volume: m };
}
/** The axes of a symmetric matrix and its value along each: turns it a little at a time until nothing is left beside the diagonal. */
function principal(A) {
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let n = 0; n < ROUNDS; n++) for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
    if (Math.abs(A[p][q]) < 1e-12) continue;
    const th = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = (th < 0 ? -1 : 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
    for (let k = 0; k < 3; k++) { const x = A[k][p], y = A[k][q]; A[k][p] = c * x - s * y; A[k][q] = s * x + c * y; }
    for (let k = 0; k < 3; k++) { const x = A[p][k], y = A[q][k]; A[p][k] = c * x - s * y; A[q][k] = s * x + c * y; }
    for (const row of V) { const x = row[p], y = row[q]; row[p] = c * x - s * y; row[q] = s * x + c * y; }
  }
  const column = (i) => [V[0][i], V[1][i], V[2][i]]; // turning keeps them right-handed
  return { axes: quat.fromAxes(column(0), column(1), column(2)), value: [A[0][0], A[1][1], A[2][2]] };
}
