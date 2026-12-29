import { v } from '../core/math.js';

const CELL = 0.5, MAX_SIDE = 256, REPATH = 30, DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/**
 * Grid pathfinding built on demand from static colliders. Works on the ground
 * plane (x/z) in 3D and on x/y in top-down 2D. The grid is derived data, so it
 * lives outside the world state; the chosen path is state.
 */
export class NavGrid {
  constructor(world, phys) { this.world = world; this.phys = phys; this.grids = new Map(); }

  /** Up is z for top-down 2D, y otherwise. */
  get axes() { return this.world.flat ? [0, 1, 2] : [0, 2, 1]; }

  /** The grid for a walker's size and floor height. Reused only while every wall is exactly where it was. */
  grid(radius, floor) {
    const solid = this.phys.recs.filter((r) => r.kind === 'static' && !r.trigger), level = this.world.flat ? 0 : Math.round(floor * 4) / 4;
    const key = `${radius}|${level}`, hit = this.grids.get(key);
    // Physics makes a new cols list whenever a collider's shape or pose changes, so identity is enough.
    if (hit && hit.from.length === solid.length && hit.from.every((c, i) => c === solid[i].cols)) return hit;
    const g = { ...this.build(solid, radius, level), from: solid.map((r) => r.cols) };
    if (this.grids.size > 8) this.grids.clear();
    this.grids.set(key, g);
    return g;
  }
  build(solid, radius, floor) {
    const [X, Y, U] = this.axes, flat = this.world.flat;
    if (!solid.length) return null_grid();
    let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (const r of solid) { lo = [Math.min(lo[0], r.lo[X]), Math.min(lo[1], r.lo[Y])]; hi = [Math.max(hi[0], r.hi[X]), Math.max(hi[1], r.hi[Y])]; }
    lo = lo.map((x) => x - 2); hi = hi.map((x) => x + 2);
    const cell = Math.max(CELL, (hi[0] - lo[0]) / MAX_SIDE, (hi[1] - lo[1]) / MAX_SIDE), W = Math.ceil((hi[0] - lo[0]) / cell), H = Math.ceil((hi[1] - lo[1]) / cell);
    const open = new Uint8Array(W * H), hasFloor = new Uint8Array(W * H);
    if (flat) hasFloor.fill(1);
    open.fill(1);
    const probe = { t: 'round', r: radius, P: new Float64Array(6), lo: [0, 0, 0], hi: [0, 0, 0] }, base = flat ? 0 : floor + 0.45 + radius, top = flat ? 0 : Math.max(base, floor + 1.4);
    const each = (box, grow, fn) => {
      const x0 = Math.max(0, Math.floor((box.lo[X] - grow - lo[0]) / cell)), x1 = Math.min(W - 1, Math.ceil((box.hi[X] + grow - lo[0]) / cell)), y0 = Math.max(0, Math.floor((box.lo[Y] - grow - lo[1]) / cell)), y1 = Math.min(H - 1, Math.ceil((box.hi[Y] + grow - lo[1]) / cell));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) fn(x, y, lo[0] + (x + 0.5) * cell, lo[1] + (y + 0.5) * cell);
    };
    for (const r of solid) for (const c of r.cols) {
      if (!flat && c.lo[1] <= floor + 0.4 && c.hi[1] >= floor - 1) each(c, 0, (x, y, px, py) => {
        if (px >= c.lo[X] && px <= c.hi[X] && py >= c.lo[Y] && py <= c.hi[Y]) hasFloor[y * W + x] = 1;
      });
      if (!flat && (c.hi[1] < base - radius || c.lo[1] > top + radius)) continue;
      each(c, radius, (x, y, px, py) => {
        const i = y * W + x;
        if (!open[i]) return;
        probe.P[X] = probe.P[X + 3] = px; probe.P[Y] = probe.P[Y + 3] = py; probe.P[U] = base; probe.P[U + 3] = top;
        for (let k = 0; k < 3; k++) {
          probe.lo[k] = Math.min(probe.P[k], probe.P[k + 3]) - radius;
          probe.hi[k] = Math.max(probe.P[k], probe.P[k + 3]) + radius;
        }
        if (this.phys.touch(c, probe, 0).some((k) => k.s < -0.01)) open[i] = 0;
      });
    }
    for (let i = 0; i < open.length; i++) if (!hasFloor[i]) open[i] = 0;
    return { lo, cell, W, H, open };
  }

  /** Waypoints from a to b, or null when there's no way through. */
  path(a, b, radius = 0.4, floor = a[1]) {
    this.phys.refreshIfStale();
    const g = this.grid(radius, floor);
    if (!g.W) return [b];
    const [X, Y] = this.axes, cellOf = (p) => [Math.floor((p[X] - g.lo[0]) / g.cell), Math.floor((p[Y] - g.lo[1]) / g.cell)];
    const s = nearestOpen(g, ...cellOf(a)), t = nearestOpen(g, ...cellOf(b));
    if (s < 0 || t < 0) return null;
    const cells = astar(g, s, t);
    if (!cells) return null;
    const pts = pull(g, cells).map((i) => {
      const p = [...a];
      p[X] = g.lo[0] + (i % g.W + 0.5) * g.cell;
      p[Y] = g.lo[1] + (Math.floor(i / g.W) + 0.5) * g.cell;
      return p;
    });
    const end = [...a]; end[X] = b[X]; end[Y] = b[Y];
    if (t === cellOf(b)[1] * g.W + cellOf(b)[0]) pts[pts.length - 1] = end;
    return pts.slice(pts.length > 1 ? 1 : 0);
  }
}
const null_grid = () => ({ W: 0, H: 0 });
function nearestOpen(g, x, y) {
  for (let r = 0; r < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const nx = x + dx, ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < g.W && ny < g.H && g.open[ny * g.W + nx]) return ny * g.W + nx;
  }
  return -1;
}
function astar(g, s, t) {
  const cost = new Float64Array(g.W * g.H).fill(Infinity), from = new Int32Array(g.W * g.H).fill(-1), done = new Uint8Array(g.W * g.H), heap = [];
  const tx = t % g.W, ty = Math.floor(t / g.W), h = (i) => {
    const dx = Math.abs(i % g.W - tx), dy = Math.abs(Math.floor(i / g.W) - ty);
    return Math.max(dx, dy) + 0.41421356 * Math.min(dx, dy);
  };
  const less = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const pushH = (n) => {
    let i = heap.push(n) - 1;
    while (i) { const p = (i - 1) >> 1; if (!less(heap[i], heap[p])) break; [heap[i], heap[p]] = [heap[p], heap[i]]; i = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        let m = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && less(heap[c], heap[m])) m = c;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };
  cost[s] = 0; pushH([h(s), s]);
  while (heap.length) {
    const i = pop()[1];
    if (i === t) { const out = []; for (let k = t; k >= 0; k = from[k]) out.push(k); return out.reverse(); }
    if (done[i]) continue;
    done[i] = 1;
    const x = i % g.W, y = Math.floor(i / g.W);
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy, j = ny * g.W + nx;
      if (nx < 0 || ny < 0 || nx >= g.W || ny >= g.H || !g.open[j] || done[j] || (dx && dy && (!g.open[y * g.W + nx] || !g.open[ny * g.W + x]))) continue;
      const c = cost[i] + (dx && dy ? 1.41421356 : 1);
      if (c < cost[j] - 1e-9) { cost[j] = c; from[j] = i; pushH([c + h(j), j]); }
    }
  }
  return null;
}
/** Drop waypoints that a straight walk already covers. */
function pull(g, cells) {
  const clear = (a, b) => {
    let x0 = a % g.W + 0.5, y0 = Math.floor(a / g.W) + 0.5;
    const x1 = b % g.W + 0.5, y1 = Math.floor(b / g.W) + 0.5, n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 3);
    const dx = (x1 - x0) / (n || 1), dy = (y1 - y0) / (n || 1);
    for (let i = 0; i <= n; i++, x0 += dx, y0 += dy) for (const o of [0, 0.25, -0.25]) if (!g.open[Math.floor(y0 + (dx ? o : 0)) * g.W + Math.floor(x0 + (dx ? 0 : o))]) return false;
    return true;
  };
  const out = [cells[0]];
  for (let i = 0; i < cells.length - 1;) {
    let j = Math.min(cells.length - 1, i + 40);
    while (j > i + 1 && !clear(cells[i], cells[j])) j--;
    out.push(cells[j]);
    i = j;
  }
  return out;
}

/** Steer every nav agent along its path. */
export function runNav(w, nav, dt) {
  for (const e of w.list) {
    const n = e.nav;
    if (!n || !e.alive) continue;
    const c = e.character, halt = () => { if (c) c.move = [0, 0, 0]; e._.path = null; };
    if (c && c.control === 'input') c.control = 'script';
    const to = Array.isArray(n.target) ? n.target : n.target ? w.get(n.target, e)?.worldPos : null, p = e.worldPos;
    const plane = (a, b) => (w.flat ? Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) : v.flat(a, b));
    if (!to || plane(p, to) <= n.stop || (n.sight && v.dist(p, to) > n.sight)) { halt(); continue; }
    let goal = to;
    const walker = w.flat && w.gravity[1] !== 0;
    if (!walker) {
      let s = e._.path;
      const feet = c ? p[1] - c.height / 2 : p[1] - (e.mesh ? e.mesh.size[1] / 2 : 0);
      if (!s || w.clock >= s.next || plane(s.goal, to) > 1) {
        const pts = nav.path(p, to, n.radius, feet);
        s = e._.path = { pts: pts || [], i: 0, goal: [...to], next: w.clock + REPATH + (e.id % 7), stuck: !pts };
      }
      while (s.i < s.pts.length - 1 && plane(p, s.pts[s.i]) < 0.3) s.i++;
      if (!s.pts.length) { if (c) c.move = [0, 0, 0]; continue; }
      goal = s.pts[s.i];
    }
    const d = w.flat ? [goal[0] - p[0], walker ? 0 : goal[1] - p[1], 0] : [goal[0] - p[0], 0, goal[2] - p[2]], dir = v.norm(d);
    if (c) c.move = dir;
    else {
      e.pos = v.add(e.pos, v.scale(dir, Math.min(n.speed * dt, v.len(d))));
      if (!w.flat) e.lookAt(v.add(p, dir));
    }
  }
}
