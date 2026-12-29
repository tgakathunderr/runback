import { sin, cos, PI, quat, v } from '../core/math.js';
import { parseColor, hint } from '../core/schema.js';
import { RunbackError } from '../core/world.js';
import { buildRig, autoWeights, rigidWeights } from './rig.js';
import { figure } from './figure.js';
import { DEFAULT_PALETTE } from './sprite.js';
import { PART_LOOK, readGroups } from './material.js';

/** Collects vertices for a mesh: {positions, normals, uvs, indices}. */
class Builder {
  constructor() { this.positions = []; this.normals = []; this.uvs = []; this.indices = []; }
  vert(p, n, uv) { this.positions.push(...p); this.normals.push(...n); this.uvs.push(...uv); return this.positions.length / 3 - 1; }
  tri(a, b, c) { this.indices.push(a, b, c); }
  /** Flat polygon, counter-clockwise from outside. */
  face(pts, uvs) {
    const [a, b, c] = pts, u = b.map((x, i) => x - a[i]), w = c.map((x, i) => x - a[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2) || 1;
    const ids = pts.map((p, i) => this.vert(p, n.map((x) => x / l), uvs?.[i] || [[0, 0], [1, 0], [1, 1], [0, 1]][i % 4]));
    for (let i = 2; i < ids.length; i++) this.tri(ids[0], ids[i - 1], ids[i]);
  }
  /** Surface of revolution from a profile of [radius, y, normalR, normalY]. */
  lathe(profile, seg) {
    const base = this.positions.length / 3, m = profile.length;
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * 2 * PI, c = cos(a), s = sin(a);
      profile.forEach(([r, y, nr, ny], j) => this.vert([r * c, y, r * s], [nr * c, ny, nr * s], [1 - i / seg, j / (m - 1)]));
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < m - 1; j++) {
      const a = base + i * m + j, b = a + m;
      this.tri(a, a + 1, b); this.tri(b, a + 1, b + 1);
    }
  }
  disc(r, y, up, seg) {
    const c = this.vert([0, y, 0], [0, up, 0], [0.5, 0.5]), base = c + 1;
    for (let i = 0; i <= seg; i++) {
      const a = i / seg * 2 * PI;
      this.vert([cos(a) * r, y, sin(a) * r], [0, up, 0], [0.5 + cos(a) / 2, 0.5 + sin(a) / 2]);
    }
    for (let i = 0; i < seg; i++) if (up > 0) this.tri(c, base + i + 1, base + i); else this.tri(c, base + i, base + i + 1);
  }
  /** A round tube through points of [x, y, z, radius] or [x, y, z, radiusX, radiusZ], smoothed and capped. */
  tube(path, sides) {
    const rings = tubeRings(path), base = this.positions.length / 3;
    rings.forEach(({ p, t, side, front, rx, rz, slope }, j) => {
      for (let i = 0; i <= sides; i++) {
        const a = i / sides * 2 * PI, c = cos(a), s = sin(a), flat = v.norm(v.add(v.scale(side, c * rz), v.scale(front, s * rx)));
        this.vert(v.add(p, v.add(v.scale(side, c * rx), v.scale(front, s * rz))), v.norm(v.add(flat, v.scale(t, slope))), [i / sides, j / (rings.length - 1)]);
      }
    });
    for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < sides; i++) {
      const a = base + j * (sides + 1) + i, b = a + sides + 1;
      this.tri(a, b, a + 1); this.tri(a + 1, b, b + 1);
    }
  }
  done() {
    return { positions: Float32Array.from(this.positions), normals: Float32Array.from(this.normals), uvs: Float32Array.from(this.uvs), indices: Uint32Array.from(this.indices) };
  }
}

const TUBE_STEPS = 3, CAP_STEPS = 3;
/** Cross-sections of a tube: a smooth curve through the points, with a rounded end on each side. */
function tubeRings(path) {
  if (!Array.isArray(path) || path.length < 2 || path.some((p) => !Array.isArray(p) || p.length < 4 || !p.every(Number.isFinite))) throw new RunbackError('a tube is a list of at least two [x, y, z, radius] points');
  const pts = path.map(([x, y, z, rx, rz = rx]) => [x, y, z, rx, rz]), get = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))], line = [];
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < TUBE_STEPS; k++) {
    const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)], t = k / TUBE_STEPS;
    line.push(b.map((x, j) => x + t * (c[j] - a[j]) / 2 + t * t * (a[j] - 2.5 * x + 2 * c[j] - d[j] / 2) + t * t * t * (1.5 * (x - c[j]) + (d[j] - a[j]) / 2)));
  }
  line.push(pts.at(-1));
  let side = null;
  const rings = line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], t = v.norm(v.sub(b, a)), long = v.dist(a, b) || 1;
    const ref = side || (Math.abs(t[0]) > 0.9 ? [0, 0, 1] : [1, 0, 0]);
    side = v.norm(v.sub(ref, v.scale(t, v.dot(ref, t))));
    return { p: p.slice(0, 3), t, side, front: v.cross(side, t), rx: Math.max(1e-4, p[3]), rz: Math.max(1e-4, p[4]), slope: (a[3] - b[3]) / long };
  });
  const cap = (r, dir) => Array.from({ length: CAP_STEPS }, (_, i) => {
    const a = (i + 1) / CAP_STEPS * PI / 2, k = Math.max(cos(a), 1e-3);
    return { ...r, p: v.add(r.p, v.scale(r.t, dir * sin(a) * Math.min(r.rx, r.rz))), rx: r.rx * k, rz: r.rz * k, slope: dir * sin(a) / k };
  });
  return [...cap(rings[0], -1).reverse(), ...rings, ...cap(rings.at(-1), 1)];
}

const PRIMS = {
  box(b) {
    const h = 0.5, P = [[-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h], [-h, -h, -h], [h, -h, -h], [h, h, -h], [-h, h, -h]];
    for (const f of [[0, 1, 2, 3], [5, 4, 7, 6], [1, 5, 6, 2], [4, 0, 3, 7], [3, 2, 6, 7], [4, 5, 1, 0]]) b.face(f.map((i) => P[i]));
  },
  sphere(b, sides = 20) {
    const n = Math.max(3, Math.round(sides * 0.6));
    b.lathe(Array.from({ length: n + 1 }, (_, i) => { const a = i / n * PI, y = -cos(a), r = sin(a); return [r / 2, y / 2, r, y]; }), sides);
  },
  cylinder(b, sides = 24) { b.lathe([[0.5, -0.5, 1, 0], [0.5, 0.5, 1, 0]], sides); b.disc(0.5, 0.5, 1, sides); b.disc(0.5, -0.5, -1, sides); },
  cone(b, sides = 24) { const k = 0.894427; b.lathe([[0.5, -0.5, k, k / 2], [0, 0.5, k, k / 2]], sides); b.disc(0.5, -0.5, -1, sides); },
  wedge(b) {
    const h = 0.5;
    b.face([[-h, -h, h], [h, -h, h], [h, h, -h], [-h, h, -h]]); b.face([[h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h]]);
    b.face([[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]]);
    b.face([[h, -h, h], [h, -h, -h], [h, h, -h]]);
    b.face([[-h, -h, -h], [-h, -h, h], [-h, h, -h]]);
  },
  plane(b) { const h = 0.5; b.face([[-h, 0, h], [h, 0, h], [h, 0, -h], [-h, 0, -h]]); },
  torus(b, sides = 28) {
    const R = 0.36, r = 0.14, m = Math.min(12, Math.max(3, Math.round(sides / 2)));
    b.lathe(Array.from({ length: m + 1 }, (_, i) => { const a = i / m * 2 * PI - PI, c = cos(a), s = sin(a); return [R + r * c, r * s, c, s]; }), sides);
  },
};
/** A capsule's caps must stay round, so its shape depends on its proportions. */
function capsule(b, size) {
  const r = Math.min(size[0], size[2]) / 2, half = Math.max(0, size[1] / 2 - r), n = 6, prof = [];
  for (let i = 0; i <= n; i++) { const a = i / n * PI / 2; prof.push([sin(a) * r, -half - cos(a) * r, sin(a), -cos(a)]); }
  for (let i = 0; i <= n; i++) { const a = i / n * PI / 2; prof.push([cos(a) * r, half + sin(a) * r, cos(a), sin(a)]); }
  b.lathe(prof, 20);
  for (let i = 0; i < b.positions.length; i++) b.positions[i] /= size[i % 3] || 1;
}

const primCache = new Map();
const assetCache = new WeakMap();

/** Geometry for a primitive or mesh asset, in a unit box for primitives. */
export function getMesh(bundle, shape, size) {
  const key = shape === 'capsule' ? `capsule:${size}` : shape;
  if (PRIMS[shape] || shape === 'capsule') {
    if (!primCache.has(key)) {
      const b = new Builder();
      if (shape === 'capsule') capsule(b, size);
      else PRIMS[shape](b);
      primCache.set(key, b.done());
    }
    return primCache.get(key);
  }
  const src = bundle.meshes?.[shape];
  if (!src) throw new RunbackError(`no mesh called "${shape}"`);
  if (!assetCache.has(src)) assetCache.set(src, buildMesh(src));
  return assetCache.get(src);
}
const tileBoxCache = new Map();
/** A unit box whose texture repeats once per tile on every face, whatever its proportions. */
export function tileBox(w, h, d) {
  const key = `tiles:${w},${h},${d}`;
  if (!tileBoxCache.has(key)) {
    if (tileBoxCache.size > 500) tileBoxCache.clear();
    const m = getMesh({}, 'box'), uvs = Float32Array.from(m.uvs);
    for (let i = 0; i < uvs.length / 2; i++) {
      const nx = Math.abs(m.normals[i * 3]) > 0.5, ny = Math.abs(m.normals[i * 3 + 1]) > 0.5;
      uvs[i * 2] *= nx ? d : w;
      uvs[i * 2 + 1] *= ny ? d : h;
    }
    tileBoxCache.set(key, { key, mesh: { ...m, uvs, bounds: undefined } });
  }
  return tileBoxCache.get(key);
}
export const meshKey = (shape, size) => (shape === 'capsule' ? `capsule:${size}` : shape);

/**
 * Mesh assets are JSON. Any of:
 *   {positions, indices, normals?, uvs?, colors?, materials?, groups?}  raw triangles
 *   {parts: [{shape, size, pos, rot, color, metal, texture, ...}]}      primitives merged into one mesh
 *   {profile: [[radius, y], ...], segments}        a lathed shape (vase, tree, bullet)
 *   {heights: [[...]], size: [x, y, z], paint: ["ggs", ...], palette}  terrain, painted with letters
 *   {tube: [[x, y, z, radius], ...]}               a bent, tapered tube
 *   {figure: {height, shirt, ...}}                 a person with a skeleton
 * Any of them may have bones, which makes the mesh bend with its animation.
 */
export function buildMesh(src) {
  if (src.figure) return buildMesh(figure(src.figure));
  const rig = src.bones ? buildRig(src.bones, src.unit) : null, mesh = src.parts ? mergeParts(src.parts, rig) : geometry(src);
  if (!rig) return mesh;
  if (src.joints) checkWeights(src, mesh, rig);
  return { ...mesh, ...(mesh.joints ? {} : src.joints ? { joints: Float32Array.from(src.joints), weights: Float32Array.from(src.weights) } : autoWeights(rig, mesh.positions)), rig };
}
function checkWeights({ joints, weights }, mesh, rig) {
  const n = mesh.positions.length / 3 * 4;
  if (joints.length !== n || weights?.length !== n) throw new RunbackError(`joints and weights need four numbers for each vertex: ${n}, not ${joints.length} and ${weights?.length ?? 0}`);
  if (joints.some((j) => !(j >= 0 && j < rig.names.length))) throw new RunbackError(`joints are bone numbers from 0 to ${rig.names.length - 1}`);
}
const table = (x, least) => Array.isArray(x) && x.length >= least && x.every((r) => Array.isArray(r) && r.length >= 2 && r.length === x[0].length && r.every(Number.isFinite));
/** Say what a mesh file lacks, before something fails that nobody can read. */
function understand({ profile, heights, positions, tube }) {
  if (profile !== undefined && !table(profile, 2)) throw new RunbackError('profile is a list of at least two [radius, y] points, such as [[0.5, 0], [0.3, 1], [0, 1.2]]');
  if (heights !== undefined && !table(heights, 2)) throw new RunbackError('heights is a list of at least two rows of numbers, all equally long, such as [[0, 1, 0], [1, 2, 1]]');
  if (!profile && !heights && !tube && !(Array.isArray(positions) && positions.length)) throw new RunbackError('a mesh needs one of parts, profile, heights, tube, figure or positions, such as {"parts": [{"shape": "box", "size": [1, 2, 1], "color": "red"}]} (guide assets)');
}
function geometry(src) {
  understand(src);
  const b = new Builder();
  if (src.tube) { b.tube(src.tube, sidesOf(src)); return b.done(); }
  if (src.profile) {
    const pr = src.profile, prof = [];
    for (let i = 0; i < pr.length - 1; i++) {
      const [r0, y0] = pr[i], [r1, y1] = pr[i + 1], l = Math.sqrt((r1 - r0) ** 2 + (y1 - y0) ** 2) || 1, nr = (y1 - y0) / l, ny = (r0 - r1) / l;
      prof.push([r0, y0, nr, ny], [r1, y1, nr, ny]);
    }
    b.lathe(prof, src.segments || 16);
    return b.done();
  }
  if (src.heights) return terrain(src);
  const positions = Float32Array.from(src.positions.flat()), indices = Uint32Array.from((src.indices || [...Array(positions.length / 3).keys()]).flat());
  return { positions, indices, normals: src.normals ? Float32Array.from(src.normals.flat()) : smoothNormals(positions, indices),
    uvs: src.uvs ? Float32Array.from(src.uvs.flat()) : new Float32Array(positions.length / 3 * 2), ...(src.colors ? { colors: Float32Array.from(src.colors.flat()) } : {}),
    ...(src.materials ? { materials: src.materials, groups: readGroups(src, indices.length) } : {}) };
}
function smoothNormals(P, I) {
  const N = new Float32Array(P.length);
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
    for (const k of [a, b, c]) for (let i = 0; i < 3; i++) N[k + i] += n[i];
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.sqrt(N[i] ** 2 + N[i + 1] ** 2 + N[i + 2] ** 2) || 1;
    N[i] /= l;
    N[i + 1] /= l;
    N[i + 2] /= l;
  }
  return N;
}
/** Colours for a ground plan of R by C points from rows of letters, which may have more or fewer squares. */
function painted({ paint, palette }, R, C) {
  if (!Array.isArray(paint) || !paint.length || paint.some((x) => typeof x !== 'string' || !x)) throw new RunbackError('paint is a list of rows such as ["ggs", "gss"], with what each letter means in "palette": {"g": "green", "s": "#d9c38a"}');
  if (paint.some((x) => x.length !== paint[0].length)) throw new RunbackError(`every row of paint has to be as long as the first, ${paint[0].length} letters`);
  const pal = { ...DEFAULT_PALETTE, ...palette }, own = Object.keys(palette || pal), colours = new Map(), K = [];
  paint.forEach((row, r) => { for (const ch of row) if (!colours.has(ch)) {
    if (!Object.hasOwn(pal, ch)) throw new RunbackError(`row ${r + 1} of paint uses "${ch}", which isn't in its palette: ${own.join(', ')}`);
    const c = parseColor(pal[ch]);
    if (!c) throw new RunbackError(`"${ch}" in the palette is not a colour: ${JSON.stringify(pal[ch])}`);
    colours.set(ch, c);
  } });
  const along = (i, n, to) => { const x = n > 1 ? i / (n - 1) * (to - 1) : 0, a = Math.min(Math.floor(x), Math.max(0, to - 2)); return [a, Math.min(a + 1, to - 1), x - a]; };
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const [r0, r1, y] = along(r, R, paint.length), [c0, c1, x] = along(c, C, paint[0].length), at = (i, j) => colours.get(paint[i][j]);
    for (let k = 0; k < 3; k++) K.push((at(r0, c0)[k] * (1 - x) + at(r0, c1)[k] * x) * (1 - y) + (at(r1, c0)[k] * (1 - x) + at(r1, c1)[k] * x) * y);
  }
  return Float32Array.from(K);
}
function terrain({ heights, size = [20, 1, 20], ...look }) {
  const R = heights.length, C = heights[0].length, P = [], U = [], I = [];
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    P.push((c / (C - 1) - 0.5) * size[0], heights[r][c] * size[1], (r / (R - 1) - 0.5) * size[2]);
    U.push(c / (C - 1), 1 - r / (R - 1));
  }
  for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) { const a = r * C + c, b = a + C; I.push(a, b, a + 1, a + 1, b, b + 1); }
  const positions = Float32Array.from(P), indices = Uint32Array.from(I);
  return { positions, indices, normals: smoothNormals(positions, indices), uvs: Float32Array.from(U), ...(look.paint ? { colors: painted(look, R, C) } : {}) };
}
const PART_KEYS = ['shape', 'size', 'pos', 'rot', 'color', 'tile', 'bone', 'path', 'sides', ...PART_LOOK];
/** Parts that can be made with fewer corners or more, by saying how many sides go round. */
const ROUND = ['sphere', 'cylinder', 'cone', 'torus', 'tube'];
const sidesOf = ({ sides = 12 }) => Math.max(3, Math.min(64, Math.round(sides) || 12));
/** Full extents of a part, and how it is turned. */
export const sizeOfPart = ({ size = [1, 1, 1] }) => (typeof size === 'number' ? [size, size, size] : size);
export const turnOfPart = ({ rot = [0, 0, 0] }) => quat.euler(typeof rot === 'number' ? [0, 0, rot] : rot);
export function partMesh(p, size) {
  const odd = Object.keys(p).find((k) => !PART_KEYS.includes(k));
  if (odd) throw new RunbackError(`a part has no "${odd}": ${hint(odd, PART_KEYS)}`);
  if (p.tile !== undefined && !(Array.isArray(p.tile) && p.tile.length === 2 && p.tile.every(Number.isFinite))) throw new RunbackError(`the tile of a part says how often its texture repeats across and up, such as [2, 2], not ${JSON.stringify(p.tile)}`);
  if (p.sides !== undefined && !ROUND.includes(p.shape)) throw new RunbackError(`sides says how many go round a ${ROUND.slice(0, -1).join(', ')} or ${ROUND.at(-1)}; a ${p.shape || 'box'} has none to choose`);
  const b = new Builder(), round = p.shape !== 'tube' && p.sides;
  if (p.shape !== 'tube' && !round) return getMesh({}, p.shape || 'box', size);
  if (round) PRIMS[p.shape](b, sidesOf(p)); else b.tube(p.path, sidesOf(p));
  return b.done();
}
/** Bones for one part: a named one, the nearest of a list, or the nearest of all. */
const bind = (rig, p, positions) => (typeof p.bone === 'string' ? rigidWeights(rig, positions.length / 3, p.bone) : autoWeights(rig, positions, p.bone));
function mergeParts(parts, rig) {
  if (!Array.isArray(parts) || !parts.length) throw new RunbackError('parts is a list with at least one part, such as [{"shape": "box", "size": [1, 2, 1], "pos": [0, 1, 0]}]');
  const P = [], N = [], U = [], K = [], J = [], W = [], looks = new Map();
  for (const p of parts) {
    const size = sizeOfPart(p), m = partMesh(p, size), q = turnOfPart(p), at = p.pos || [0, 0, 0], col = parseColor(p.color || '#ffffff') || [1, 1, 1], base = P.length / 3;
    for (let i = 0; i < m.positions.length; i += 3) {
      const w = quat.rotate(q, [m.positions[i] * size[0], m.positions[i + 1] * size[1], m.positions[i + 2] * size[2]]);
      const n = quat.rotate(q, [m.normals[i] / (size[0] || 1), m.normals[i + 1] / (size[1] || 1), m.normals[i + 2] / (size[2] || 1)]), l = Math.sqrt(n[0] ** 2 + n[1] ** 2 + n[2] ** 2) || 1;
      P.push(w[0] + at[0], w[1] + at[1], w[2] + at[2]); N.push(n[0] / l, n[1] / l, n[2] / l); K.push(...col);
    }
    const [across, up] = p.tile || [1, 1];
    for (let i = 0; i < m.uvs.length; i += 2) U.push(m.uvs[i] * across, m.uvs[i + 1] * up);
    const look = Object.fromEntries(PART_LOOK.filter((k) => p[k] !== undefined).map((k) => [k, p[k]])), key = JSON.stringify(look);
    if (!looks.has(key)) looks.set(key, { look, list: [] });
    const { list } = looks.get(key);
    for (const i of m.indices) list.push(i + base);
    if (rig) { const b = bind(rig, p, P.slice(base * 3)); for (const x of b.joints) J.push(x); for (const x of b.weights) W.push(x); }
  }
  const all = [...looks.values()], I = all.flatMap((l) => l.list), plain = all.every((l) => !Object.keys(l.look).length);
  let at = 0;
  const groups = all.map((l, i) => { const g = [at, l.list.length, i]; at += l.list.length; return g; });
  return { positions: Float32Array.from(P), normals: Float32Array.from(N), uvs: Float32Array.from(U), indices: Uint32Array.from(I), colors: Float32Array.from(K), ...(plain ? {} : { materials: all.map((l) => l.look), groups }), ...(rig ? { joints: Float32Array.from(J), weights: Float32Array.from(W) } : {}) };
}
/** Axis-aligned extents of a mesh: {lo, hi}. */
export function meshBounds(m) {
  if (m.bounds) return m.bounds;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i++) { const k = i % 3, x = m.positions[i]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  return (m.bounds = { lo, hi });
}
