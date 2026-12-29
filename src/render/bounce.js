import { sin, cos, PI } from '../core/math.js';
import { hash } from '../core/state.js';
import { layGrid, Voxels, FACES } from './voxels.js';

/**
 * Light that surfaces pass on to each other: a red wall tints the floor, a
 * window lights a whole room, a glowing sign lights the street.
 *
 * Space is divided into cells. Surfaces are sorted into them, and each face of
 * a cell takes in light from the sun and the lamps and passes part of it on.
 * The open cells in front of faces gather what comes from all directions, the
 * faces pass that on too, and so on for ROUNDS rounds. At last every open cell
 * gathers. What arrives is kept as its average and the direction most of it
 * comes from, and renderers blend between cells.
 */
const ROUNDS = 3;
/** Directions looked in: while light goes round, at the end close to surfaces, and in the open. A grid that follows the camera makes do with fewer towards its border: [middle, border]. */
const ROUGHLY = [64, 32], CLOSELY = [160, 48], LOOSELY = 24;
/** Numbers kept for each cell: for red, green and blue the average, and the direction as x, y and z. The average has one more, which says whether the cell counts. */
export const BLOCKS = 4;
/** A cell from which this many rays see surfaces from behind lies inside something, and one with a face this closed is no open cell. */
const BURIED = 0.2, SOLID = 0.5;
/** How much of the plain ambient light is left everywhere, so nothing is ever quite black. */
export const LEFT = 0.1;
/** How far from a surface light is looked up, in cells, and over how many cells the grid fades out at its border. */
export const AWAY = 0.7;
export const FADE = 2;
/** How much closed cells count that got their light from open ones. With less than that around it, a place gets less light. */
export const LENT = 0.04;

/** Evenly spread directions. */
function spread(n) {
  return Array.from({ length: n }, (_, i) => { const y = 1 - (2 * i + 1) / n, r = Math.sqrt(1 - y * y), a = (i + 0.5) * PI * (3 - Math.sqrt(5)); return [r * cos(a), y, r * sin(a)]; });
}

/**
 * The cells a ray passes on its way from the middle of any cell, as steps
 * through the grid's arrays. ends[axis][where it starts] is how many of them
 * lie inside the grid.
 */
function path(d, n) {
  const at = [0, 0, 0], sign = d.map((c) => (c > 0 ? 1 : -1)), next = d.map((c) => (c ? 0.5 / Math.abs(c) : Infinity)), step = d.map((c) => (c ? 1 / Math.abs(c) : Infinity)), jump = [1, n[0], n[0] * n[1]], out = [], leave = n.map((c) => new Int32Array(c + 1).fill(1e9));
  for (let o = 0; ;) {
    const k = next[0] <= next[1] && next[0] <= next[2] ? 0 : next[1] <= next[2] ? 1 : 2;
    next[k] += step[k]; at[k]++; o += sign[k] * jump[k];
    leave[k][at[k]] = out.length;
    if (at[k] >= n[k]) break;
    out.push(o);
  }
  const ends = leave.map((l, k) => Int32Array.from({ length: n[k] }, (_, c) => Math.min(out.length, l[sign[k] > 0 ? n[k] - c : c + 1])));
  // Which faces a ray in this direction can hit, which it would leave through, and how much it sees of each.
  return { d, ends, cells: Int32Array.from(out), front: d.map((c, k) => k * 2 + (c > 0 ? 1 : 0)), back: d.map((c, k) => k * 2 + (c > 0 ? 0 : 1)), see: d.map(Math.abs) };
}
const inside = ({ ends }, q) => Math.min(ends[0][q[0]], ends[1][q[1]], ends[2][q[2]]);
/** In cells without a surface, write down how many steps away the nearest one is, as a negative number. Rays take them all at once. */
function clearance(at, [X, Y, Z]) {
  const XY = X * Y, N = XY * Z, far = X + Y + Z, near = (c, o) => (at[o] > 0 ? 1 : 1 - at[o]);
  for (let c = 0; c < N; c++) if (at[c] <= 0) { const x = c % X, y = Math.floor(c / X) % Y; at[c] = -Math.min(far, x ? near(c, c - 1) : far, y ? near(c, c - X) : far, c >= XY ? near(c, c - XY) : far); }
  for (let c = N - 1; c >= 0; c--) if (at[c] <= 0) { const x = c % X, y = Math.floor(c / X) % Y; at[c] = -Math.min(-at[c], x < X - 1 ? near(c, c + 1) : far, y < Y - 1 ? near(c, c + X) : far, c < N - XY ? near(c, c + XY) : far); }
}

/** Sky light from each direction, such that an open field gets the same as from the plain ambient light. */
function skyLight({ sky, ambient }) {
  const a = [0, 1, 2].map((i) => ((sky.bottom[i] * 0.55 + sky.top[i]) / 2 + 0.35) * ambient), b = [0, 1, 2].map((i) => (sky.top[i] - sky.bottom[i] * 0.55) * 0.75 * ambient);
  return (y) => a.map((x, i) => Math.max(0, x + b[i] * y));
}

/** Work out the light in a scene. Stops now and then, so that it can be spread over many pictures. */
function* solve(scene, grid, vox) {
  const { n } = grid, [X, Y, Z] = n, N = X * Y * Z, jump = [1, -1, X, -X, X * Y, -X * Y];
  vox.begin(grid);
  let work = 0;
  for (const d of scene.draws) { vox.add(d, scene.bundle); if ((work += d.count || d.mesh.indices.length) > 3000) { work = 0; yield; } }
  vox.end(scene.power);
  clearance(vox.at, n);
  const S = vox.count, { at, cell, area, force, color, shine } = vox, direct = new Float32Array(S * FACES * 3), out = new Float32Array(S * FACES * 3), place = (c) => [c % X, Math.floor(c / X) % Y, Math.floor(c / (X * Y))];
  const open = (c, k) => { const q = place(c), x = q[k >> 1] + (k & 1 ? -1 : 1); return x >= 0 && x < n[k >> 1]; };
  yield* lightUp(scene, grid, { S, at, cell, area, direct, place, open, jump });
  const data = new Float32Array(N * 4 * BLOCKS), light = skyLight(scene), room = { at, area, out, data, N }, look = (count) => spread(count).map((d) => ({ ...path(d, n), above: light(d[1]) }));
  const [front, close, loose] = sort(vox, n, place, open, jump);
  function* collect(cells, paths) { for (let i = 0; i < cells.length; i++) { gather(cells[i], place(cells[i]), paths, room); if (i % 64 === 63) yield; } }
  // Far from everything, one cell of eight is enough.
  const open8 = new Set(loose), lead = (c) => { const [x, y, z] = place(c), l = (x & ~1) + X * ((y & ~1) + Y * (z & ~1)); return open8.has(l) ? l : c; }, leads = loose.filter((c) => lead(c) === c);
  const inner = (c) => { const [x, , z] = place(c); return !grid.roams || (Math.abs(x + 0.5 - X / 2) < X / 4 && Math.abs(z + 0.5 - Z / 2) < Z / 4); };
  const ring = (cells) => [cells.filter(inner), cells.filter((c) => !inner(c))], fronts = ring(front), closes = ring(close), roughly = ROUGHLY.map(look), closely = CLOSELY.map(look);
  for (let round = 1; ; round++) {
    pass(round > 1);
    if (round === ROUNDS) break;
    for (const i of [0, 1]) yield* collect(fronts[i], roughly[i]);
  }
  for (const i of [0, 1]) yield* collect(closes[i], closely[i]);
  yield* collect(leads, look(LOOSELY));
  for (const c of loose) { const l = lead(c); if (l !== c) for (let b = 0; b < BLOCKS; b++) data.copyWithin((N * b + c) * 4, (N * b + l) * 4, (N * b + l) * 4 + 4); }
  yield* soften(data, n);
  lend(data, n);
  /** Every face passes on the light that falls on it, its glow, and what has arrived in the cell in front of it. */
  function pass(more) {
    for (let s = 0; s < S; s++) for (let f = 0; f < FACES; f++) {
      if (!area[s * FACES + f]) continue;
      const o = (s * FACES + f) * 3, c = more && open(cell[s], f) ? cell[s] + jump[f] : -1, lit = c >= 0 && data[c * 4 + 3] > 0, from = (N * (1 + (f >> 1)) + c) * 4, way = f & 1 ? -2 : 2;
      for (let k = 0; k < 3; k++) out[o + k] = shine[s * 3 + k] * force[s * FACES + f] + color[s * 3 + k] * (direct[o + k] + (lit ? Math.max(0, data[c * 4 + k] + data[from + k] * way) : 0));
    }
  }
  return { ...grid, data };
}
/** Sort the open cells: those in front of a face, all that are close to a surface, and the rest. */
function sort({ count, at, cell, area }, [X, Y, Z], place, open, jump) {
  const N = X * Y * Z, kind = new Uint8Array(N), out = [[], [], []];
  for (let s = 0; s < count; s++) {
    const [x, y, z] = place(cell[s]);
    for (let c = Math.max(0, z - 1); c <= Math.min(Z - 1, z + 1); c++) for (let b = Math.max(0, y - 1); b <= Math.min(Y - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(X - 1, x + 1); a++) kind[a + X * (b + Y * c)] |= 1;
    for (let f = 0; f < FACES; f++) if (area[s * FACES + f] && open(cell[s], f)) kind[cell[s] + jump[f]] |= 2;
  }
  for (let c = 0; c < N; c++) {
    const s = at[c] - 1;
    if (s >= 0 && Math.max(...area.subarray(s * FACES, s * FACES + FACES)) > SOLID) continue;
    if (kind[c] & 2) out[0].push(c);
    out[kind[c] ? 1 : 2].push(c);
  }
  return out;
}
/** Closed cells next to open ones get a trace of their light, for places that have only closed cells around them. */
function lend(data, [X, Y, Z]) {
  const N = X * Y * Z, sum = new Float32Array(BLOCKS * 4);
  for (let c = 0; c < N; c++) {
    if (data[c * 4 + 3]) continue;
    const x = c % X, y = Math.floor(c / X) % Y, z = Math.floor(c / (X * Y));
    let k = 0;
    sum.fill(0);
    for (const o of [x ? c - 1 : -1, x < X - 1 ? c + 1 : -1, y ? c - X : -1, y < Y - 1 ? c + X : -1, z ? c - X * Y : -1, z < Z - 1 ? c + X * Y : -1]) if (o >= 0 && data[o * 4 + 3] === 1) { k++; for (let b = 0; b < BLOCKS; b++) for (let e = 0; e < 3; e++) sum[b * 4 + e] += data[(N * b + o) * 4 + e]; }
    if (k) for (let b = 0; b < BLOCKS; b++) for (let e = 0; e < 4; e++) data[(N * b + c) * 4 + e] = e < 3 ? sum[b * 4 + e] * LENT / k : b ? 0 : LENT;
  }
}
/** Blend every cell a little with its open neighbours, one axis after the other, which hides that only some directions were looked in. Light doesn't get through walls this way, because their cells don't count. */
function* soften(data, [X, Y, Z]) {
  const N = X * Y * Z, was = new Float32Array(BLOCKS * 4), line = new Float32Array(Math.max(X, Y, Z) * BLOCKS * 4), W = BLOCKS * 4;
  for (const [step, len, a, A, b, B] of [[1, X, X, Y, X * Y, Z], [X, Y, 1, X, X * Y, Z], [X * Y, Z, 1, X, X, Y]]) {
    for (let j = 0; j < B; j++) {
      for (let i = 0; i < A; i++) {
        const o = i * a + j * b;
        for (let c = 0; c < len; c++) for (let k = 0; k < BLOCKS; k++) for (let e = 0; e < 4; e++) line[c * W + k * 4 + e] = data[(N * k + o + c * step) * 4 + e];
        for (let c = 0; c < len; c++) {
          if (!line[c * W + 3]) continue;
          const p = c && line[(c - 1) * W + 3] ? 1 : 0, q = c < len - 1 && line[(c + 1) * W + 3] ? 1 : 0, t = 1 / (2 + p + q);
          for (let k = 0; k < W; k++) was[k] = (line[c * W + k] * 2 + (p ? line[(c - 1) * W + k] : 0) + (q ? line[(c + 1) * W + k] : 0)) * t;
          for (let k = 0; k < BLOCKS; k++) for (let e = 0; e < 3; e++) data[(N * k + o + c * step) * 4 + e] = was[k * 4 + e];
        }
      }
      if (j % 8 === 7) yield;
    }
  }
}

/** Collect light from all directions in one cell. */
function gather(c, q, paths, { at, area, out, data, N }) {
  let r0 = 0, g0 = 0, b0 = 0, rx = 0, gx = 0, bx = 0, ry = 0, gy = 0, by = 0, rz = 0, gz = 0, bz = 0, buried = 0;
  for (let i = 0; i < paths.length; i++) {
    const p = paths[i], { cells, d, front, back, see, above } = p, m = inside(p, q);
    let left = 1, r = 0, g = 0, b = 0;
    for (let j = 0; j < m;) {
      const s = at[c + cells[j]] - 1;
      if (s < 0) { j -= s + 1; continue; }
      j++;
      const A = s * FACES, a0 = area[A + front[0]], a1 = area[A + front[1]], a2 = area[A + front[2]], a = Math.max(a0, a1, a2);
      if (a < 0.02) {
        const z = Math.max(area[A + back[0]], area[A + back[1]], area[A + back[2]]);
        if (z > 0.3 && left > 0.5) buried++;
        left *= 1 - z;
      } else {
        const w0 = a0 * see[0], w1 = a1 * see[1], w2 = a2 * see[2], k = left * a / (w0 + w1 + w2), o0 = (A + front[0]) * 3, o1 = (A + front[1]) * 3, o2 = (A + front[2]) * 3;
        r += (out[o0] * w0 + out[o1] * w1 + out[o2] * w2) * k; g += (out[o0 + 1] * w0 + out[o1 + 1] * w1 + out[o2 + 1] * w2) * k; b += (out[o0 + 2] * w0 + out[o1 + 2] * w1 + out[o2 + 2] * w2) * k;
        left *= 1 - a;
      }
      if (left < 0.02) { left = 0; break; }
    }
    if (left > 0) { r += above[0] * left; g += above[1] * left; b += above[2] * left; }
    r0 += r; g0 += g; b0 += b;
    rx += r * d[0]; gx += g * d[0]; bx += b * d[0]; ry += r * d[1]; gy += g * d[1]; by += b * d[1]; rz += r * d[2]; gz += g * d[2]; bz += b * d[2];
  }
  const k = 1 / paths.length, o = c * 4, B = N * 4;
  if (buried * k > BURIED) { for (let j = 0; j < BLOCKS; j++) data.fill(0, o + B * j, o + B * j + 4); return; }
  data[o] = r0 * k; data[o + 1] = g0 * k; data[o + 2] = b0 * k; data[o + 3] = 1;
  data[o + B] = rx * k; data[o + B + 1] = gx * k; data[o + B + 2] = bx * k;
  data[o + B * 2] = ry * k; data[o + B * 2 + 1] = gy * k; data[o + B * 2 + 2] = by * k;
  data[o + B * 3] = rz * k; data[o + B * 3 + 1] = gz * k; data[o + B * 3 + 2] = bz * k;
}

/** How closed a cell with surfaces is, seen from any side. */
const closed = (area, s) => Math.max(area[s * FACES], area[s * FACES + 1], area[s * FACES + 2], area[s * FACES + 3], area[s * FACES + 4], area[s * FACES + 5]);
/** What the sun and lamps give each face directly. */
function* lightUp({ sun, lamps }, { n, side, origin }, { S, at, cell, area, direct, place, open, jump }) {
  const through = (c, p, m) => {
    let left = 1;
    for (let j = -1; j < m && left > 0.02;) { const s = at[j < 0 ? c : c + p.cells[j]] - 1; if (s >= 0) { left *= 1 - closed(area, s); j++; } else j -= s + 1; }
    return left;
  };
  const ray = sun && path(sun.dir.map((x) => -x), n);
  for (let s = 0; s < S; s++) {
    const q = place(cell[s]);
    for (let f = 0; f < FACES; f++) {
      if (!area[s * FACES + f]) continue;
      const k = f >> 1, way = f & 1 ? -1 : 1, o = (s * FACES + f) * 3, inner = open(cell[s], f), c = inner ? cell[s] + jump[f] : cell[s], from = q.map((x, i) => x + (i === k && inner ? way : 0));
      if (sun) { const facing = -sun.dir[k] * way; if (facing > 0) { const g = facing * (inner ? through(c, ray, inside(ray, from)) : 1); for (let i = 0; i < 3; i++) direct[o + i] += sun.color[i] * g; } }
      for (const l of lamps) {
        const to = [0, 1, 2].map((i) => l.p[i] - origin[i] - (q[i] + 0.5 + (i === k ? way * 0.5 : 0)) * side), d2 = to[0] ** 2 + to[1] ** 2 + to[2] ** 2, d = Math.sqrt(d2);
        if (d >= l.range || to[k] * way <= 0) continue;
        let g = (1 - d / l.range) ** 2 / (1 + d2 * 0.08) * to[k] * way / d;
        if (l.dir) { const co = -(to[0] * l.dir[0] + to[1] * l.dir[1] + to[2] * l.dir[2]) / d; if (co < l.cos) continue; g *= Math.min(1, (co - l.cos) / (1 - l.cos) * 4); }
        g *= between(at, area, n, from, l.p.map((x, i) => (x - origin[i]) / side));
        for (let i = 0; i < 3; i++) direct[o + i] += l.color[i] * g;
      }
    }
    if (s % 100 === 99) yield;
  }
}
/** How much light gets from a lamp to a cell. What is right around the lamp is its housing and doesn't count. */
function between(at, area, [X, Y, Z], c, p) {
  const d = p.map((x, i) => x - c[i] - 0.5), len = Math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2), steps = Math.ceil(len * 2);
  let left = 1, last = -1;
  for (let i = 0; i < steps && left > 0.02; i++) {
    const t = i / steps;
    if ((1 - t) * len < 1.2) break;
    const x = Math.floor(c[0] + 0.5 + d[0] * t), y = Math.floor(c[1] + 0.5 + d[1] * t), z = Math.floor(c[2] + 0.5 + d[2] * t);
    if (x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z) break;
    const o = x + X * (y + Y * z), s = at[o] - 1;
    if (o === last || s < 0) continue;
    last = o;
    left *= 1 - closed(area, s);
  }
  return left;
}

/** Everything the light depends on, as one number. */
function mark({ power, sky, ambient, sun, lamps, draws }, grid) {
  let h = hash(hash(hash(hash(0, power), ambient), sky.top), sky.bottom);
  h = hash(hash(h, grid.from), grid.side);
  if (sun) h = hash(hash(h, sun.dir), sun.color);
  for (const l of lamps) for (const x of [l.p, l.color, l.range, l.dir, l.cos]) h = hash(h, x);
  for (const d of draws) { h = hash(hash(hash(hash(h, d.key), d.at || 0), d.color), d.tex); h = hash(hash(h, d.glow), d.glowColor); for (let i = 0; i < 15; i++) if (i % 4 < 3) h = hash(h, d.m[i]); for (let i = 12; i < 15; i++) h = hash(h, d.m[i]); }
  return h;
}

/**
 * The light in a scene, as {side, n, origin, data, version}. Without a budget
 * it is worked out completely. With one, in milliseconds, it goes on a little
 * with every picture, and what is shown glides towards the result. The first
 * picture of a scene takes longer, but where that isn't enough either, there
 * is null until the light is ready.
 */
export function gatherLight(scene, budget) {
  const s = scene.store, grid = layGrid(scene.draws, scene);
  if (!grid) return null;
  const now = mark(scene, grid), begin = () => Object.assign(s, { job: solve(scene, grid, s.vox ??= new Voxels()), next: now });
  if (budget === undefined) {
    if (s.mark !== now || s.live) { begin(); work(s, Infinity); show(s, s.target); s.live = false; }
    return s.shown;
  }
  const first = !s.live;
  s.live = true;
  if (!s.job && s.mark !== now) begin();
  if (s.job && work(s, first ? FIRST : budget)) { if (s.shown) { show(s, carry(s.shown, s.target)); s.gliding = true; } else show(s, s.target); }
  if (s.gliding) glide(s);
  return s.shown ?? null;
}
/** Milliseconds a picture gives to this work: at most, at least, and until when after it began there is time for more than the least. */
const SPARE = { most: 4, least: 1, until: 8 };
/** The time for bounced light in a picture that has taken this long already. A slow device takes longer to follow a lamp, and doesn't stutter. */
export const spareTime = (spent = 0) => Math.max(SPARE.least, Math.min(SPARE.most, SPARE.until - spent));
/** Milliseconds that the first picture of a scene may take. */
const FIRST = 300;
/** Go on for some time. True once there is a result. */
function work(s, budget) {
  const until = budget === Infinity ? Infinity : performance.now() + budget;
  let r;
  do r = s.job.next(); while (!r.done && (until === Infinity || performance.now() < until));
  if (r.done) Object.assign(s, { job: null, mark: s.next, target: r.value });
  return r.done;
}
/** Versions tell a renderer when to look again. */
const show = (s, light) => { s.shown = { ...light, version: (s.shown?.version || 0) + 1 }; };
const GLIDE = 0.12, CLOSE = 0.002;
/** Move what is shown a step towards what has been worked out. */
function glide(s) {
  const a = s.shown.data, b = s.target.data;
  let most = 0;
  for (let i = 0; i < a.length; i++) { const d = b[i] - a[i]; a[i] += d * GLIDE; if (d > most) most = d; else if (-d > most) most = -d; }
  s.shown.version++;
  if (most < CLOSE) { show(s, s.target); s.gliding = false; }
}
/** What was shown so far, in the cells of a new grid. Where there was nothing, start with the new light. */
function carry(old, to) {
  const data = Float32Array.from(to.data), [X, Y, Z] = to.n, [A, B, C] = old.n, off = to.from.map((x, i) => x - old.from[i]), N = X * Y * Z, M = A * B * C;
  if (old.side !== to.side) return { ...to, data };
  for (let z = 0; z < Z; z++) for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) {
    const a = x + off[0], b = y + off[1], c = z + off[2], i = (x + X * (y + Y * z)) * 4, j = (a + A * (b + B * c)) * 4;
    if (a < 0 || b < 0 || c < 0 || a >= A || b >= B || c >= C || !data[i + 3] || !old.data[j + 3]) continue;
    for (let k = 0; k < BLOCKS; k++) for (let e = 0; e < 3; e++) data[i + N * 4 * k + e] = old.data[j + M * 4 * k + e];
  }
  return { ...to, data };
}

/** Read the light at a place, for the software renderer: look(P, G, N, out) gives red, green, blue, and in out[3] how much to trust it. */
export function reader({ side, n: [X, Y, Z], origin: O, data }) {
  const N = X * Y * Z * 4, V = new Float64Array(16), edge = (x, n) => Math.min(1, Math.max(0, Math.min(x + 0.5, n - 0.5 - x) / FADE));
  return (P, G, M, out) => {
    const x = (P[0] + G[0] * side * AWAY - O[0]) / side - 0.5, y = (P[1] + G[1] * side * AWAY - O[1]) / side - 0.5, z = (P[2] + G[2] * side * AWAY - O[2]) / side - 0.5;
    out[3] = edge(x, X) * edge(y, Y) * edge(z, Z);
    if (!out[3]) return;
    const i = Math.max(0, Math.min(X - 2, Math.floor(x))), j = Math.max(0, Math.min(Y - 2, Math.floor(y))), k = Math.max(0, Math.min(Z - 2, Math.floor(z))), u = Math.min(1, Math.max(0, x - i)), w = Math.min(1, Math.max(0, y - j)), t = Math.min(1, Math.max(0, z - k));
    V.fill(0);
    for (let c = 0; c < 8; c++) {
      const f = (c & 1 ? u : 1 - u) * (c & 2 ? w : 1 - w) * (c & 4 ? t : 1 - t), o = (i + (c & 1) + X * (j + (c >> 1 & 1) + Y * (k + (c >> 2)))) * 4;
      if (f && data[o + 3]) for (let b = 0; b < BLOCKS; b++) for (let e = 0; e < 4; e++) V[b * 4 + e] += data[o + b * N + e] * f;
    }
    const s = Math.max(V[3], LENT);
    for (let c = 0; c < 3; c++) {
      const a = Math.max(1e-6, V[c] / s), bx = V[4 + c] / s, by = V[8 + c] / s, bz = V[12 + c] / s, l = Math.sqrt(bx * bx + by * by + bz * bz) + 1e-9, r = Math.min(1, l / a), q = 0.5 + 0.5 * (bx * M[0] + by * M[1] + bz * M[2]) / l, even = (1 - r) / (1 + r);
      out[c] = a * (even + (1 - even) * (2 + 2 * r) * Math.max(0, q) ** (1 + 2 * r));
    }
  };
}
