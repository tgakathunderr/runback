/** Lengths of a cell's side. A collider goes where one cell is at least as long as it is, so it never fills more than eight. */
const SIDES = [2, 16, 128], NOWHERE = 1e9, EVERYWHERE = 3;
/** How much room a moving collider gets around its box: this, and so many times what it grows by for its speed. */
const ROOM = 0.08, AHEAD = 2, LOOSE = 4;
const cellKey = (x, y, z) => Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
const grown = (x, Kind) => { const out = new Kind(x.length * 2); out.set(x); return out; };
/** Do the boxes at two places in a list overlap? */
const meets = (B, i, j) => !(B[i] > B[j + 3] || B[j] > B[i + 3] || B[i + 1] > B[j + 4] || B[j + 1] > B[i + 4] || B[i + 2] > B[j + 5] || B[j + 2] > B[i + 5]);

/**
 * Colliders by place, so that finding what is close costs the same in a big
 * world as in a small one. Which colliders come back depends on their boxes
 * alone, never on what was asked before. Boxes lie side by side in one long
 * array, which is much faster to go through than objects.
 *
 * A moving collider is entered with some room around its box and remembers whose
 * room touches its own. Until its box leaves that room it can't have met anyone
 * else, so in a heap, where little moves far, hardly anything is looked up.
 */
export class Near {
  constructor() {
    this.levels = [...SIDES, Infinity].map((side) => ({ side, cells: new Map(), size: 0 })); // the last one is for what is everywhere
    this.recs = []; this.free = []; this.size = 0; this.stamp = 0;
    this.box = new Float64Array(6 * 64); this.room = new Float64Array(6 * 64); this.cell = new Int32Array(8 * 64); // cells x0..z1, level, stamp
    this.known = []; this.full = []; this.fresh = new Set(); // by slot: who is around, as slots each followed by the turn it had then; how long that may get
    this.turn = new Int32Array(64); // goes up whenever a slot gets new room, which makes older mentions of it void
  }

  /** Enter a collider, or move it to where its box is now, widened by its grow. */
  put(r) {
    const { lo, hi, grow: m } = r;
    if (r.slot < 0) this.enter(r);
    const { box, room } = this, b = r.slot * 6, level = this.cell[r.slot * 8 + 6];
    box[b] = lo[0] - m; box[b + 1] = lo[1] - m; box[b + 2] = lo[2] - m; box[b + 3] = hi[0] + m; box[b + 4] = hi[1] + m; box[b + 5] = hi[2] + m;
    const spare = r.kind === 'static' ? 0 : ROOM + m * AHEAD;
    if (level >= 0 && box[b] >= room[b] && box[b + 1] >= room[b + 1] && box[b + 2] >= room[b + 2] && box[b + 3] <= room[b + 3] && box[b + 4] <= room[b + 4] && box[b + 5] <= room[b + 5]
      && room[b + 3] - room[b] - box[b + 3] + box[b] <= spare * LOOSE) return;
    this.settle(r.slot, spare);
  }
  /** Give a collider new room, and see to it that its neighbours are looked up before anyone asks. */
  settle(slot, spare) {
    const { box, room, cell } = this, b = slot * 6, c = slot * 8, long = Math.max(box[b + 3] - box[b], box[b + 4] - box[b + 1], box[b + 5] - box[b + 2]);
    let level = long <= SIDES[0] ? 0 : long <= SIDES[1] ? 1 : long <= SIDES[2] ? 2 : EVERYWHERE;
    if (Math.abs(box[b]) + Math.abs(box[b + 1]) + Math.abs(box[b + 2]) > NOWHERE) level = EVERYWHERE;
    const s = SIDES[level], m = level === EVERYWHERE ? spare : Math.min(spare, (s - long) / 2);
    for (let i = 0; i < 3; i++) { room[b + i] = box[b + i] - m; room[b + 3 + i] = box[b + 3 + i] + m; }
    this.turn[slot]++; this.known[slot].length = 0; this.fresh.add(slot);
    if (!(level < EVERYWHERE)) { if (cell[c + 6] !== EVERYWHERE) { this.leave(slot); cell[c + 6] = EVERYWHERE; this.join(slot); } return; }
    let same = cell[c + 6] === level;
    for (let i = 0; i < 6 && same; i++) same = cell[c + i] === Math.floor(room[b + i] / s);
    if (same) return;
    this.leave(slot);
    for (let i = 0; i < 6; i++) cell[c + i] = Math.floor(room[b + i] / s);
    cell[c + 6] = level;
    this.join(slot);
  }
  enter(r) {
    r.slot = this.free.length ? this.free.pop() : this.recs.length;
    this.recs[r.slot] = r; this.size++;
    if (r.slot * 6 >= this.box.length) {
      this.box = grown(this.box, Float64Array); this.room = grown(this.room, Float64Array);
      this.cell = grown(this.cell, Int32Array); this.turn = grown(this.turn, Int32Array);
    }
    this.cell[r.slot * 8 + 6] = -1; this.known[r.slot] = []; this.full[r.slot] = 0;
  }
  remove(r) {
    if (r.slot < 0) return;
    this.leave(r.slot); this.turn[r.slot]++; this.known[r.slot] = null; this.fresh.delete(r.slot);
    this.recs[r.slot] = null; this.free.push(r.slot); this.size--; r.slot = -1;
  }
  join(slot) {
    const { cell } = this, c = slot * 8, level = this.levels[cell[c + 6]], { cells } = level;
    level.size++;
    if (level.side === Infinity) { cells.set(slot, slot); return; }
    for (let x = cell[c]; x <= cell[c + 3]; x++) for (let y = cell[c + 1]; y <= cell[c + 4]; y++) for (let z = cell[c + 2]; z <= cell[c + 5]; z++) {
      const k = cellKey(x, y, z), list = cells.get(k);
      if (list) list.push(slot); else cells.set(k, [slot]);
    }
  }
  leave(slot) {
    const { cell } = this, c = slot * 8, level = this.levels[cell[c + 6]];
    if (!level) return;
    const { cells } = level;
    level.size--;
    if (level.side === Infinity) { cells.delete(slot); return; }
    for (let x = cell[c]; x <= cell[c + 3]; x++) for (let y = cell[c + 1]; y <= cell[c + 4]; y++) for (let z = cell[c + 2]; z <= cell[c + 5]; z++) {
      const k = cellKey(x, y, z), list = cells.get(k), i = list.indexOf(slot), last = list.pop();
      if (i < list.length) list[i] = last;
      if (!list.length) cells.delete(k);
    }
  }
  /** Drop everything that isn't in the world's list any more. */
  keep(recs) {
    if (this.size === recs.length) return;
    const here = new Set(recs);
    for (const r of this.recs) if (r && !here.has(r)) this.remove(r);
  }

  /** Slots of colliders whose boxes, or whose room, overlap a box, in no particular order. */
  find(boxes, a0, a1, a2, b0, b1, b2, out) {
    const { cell, recs } = this, stamp = this.stamp = (this.stamp + 1) | 0;
    const add = (slot) => {
      const b = slot * 6;
      if (!(a0 > boxes[b + 3] || boxes[b] > b0 || a1 > boxes[b + 4] || boxes[b + 1] > b1 || a2 > boxes[b + 5] || boxes[b + 2] > b2)) out.push(slot);
    };
    for (const level of this.levels) {
      if (!level.size) continue;
      const { side: s, cells } = level;
      if (s === Infinity) { for (const slot of cells.keys()) add(slot); continue; }
      const x0 = Math.floor(a0 / s), y0 = Math.floor(a1 / s), z0 = Math.floor(a2 / s), x1 = Math.floor(b0 / s), y1 = Math.floor(b1 / s), z1 = Math.floor(b2 / s);
      if (!((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) <= level.size * 2 + 8)) { // looking at all of them is quicker than at so many cells
        for (let i = 0; i < recs.length; i++) if (recs[i] && this.levels[cell[i * 8 + 6]] === level) add(i);
        continue;
      }
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
        const list = cells.get(cellKey(x, y, z));
        if (list) for (let i = 0; i < list.length; i++) { const slot = list[i]; if (cell[slot * 8 + 7] !== stamp) { cell[slot * 8 + 7] = stamp; add(slot); } }
      }
    }
    return out;
  }
  /** Colliders whose widened boxes overlap a box, in no particular order. */
  around(a0, a1, a2, b0, b1, b2) { return this.find(this.box, a0, a1, a2, b0, b1, b2, []).map((slot) => this.recs[slot]); }
  /** Colliders within m of a box, in the order of the world's list. */
  within(lo, hi, m) { return this.around(lo[0] - m, lo[1] - m, lo[2] - m, hi[0] + m, hi[1] + m, hi[2] + m).sort((a, b) => a.i - b.i); }
  /** Other colliders whose widened box overlaps that of one. */
  beside(r, out = []) {
    if (this.fresh.size) this.meetAll();
    const { box, recs, turn } = this, b = r.slot * 6;
    if (r.kind === 'static') {
      for (const slot of this.find(box, box[b], box[b + 1], box[b + 2], box[b + 3], box[b + 4], box[b + 5], [])) if (slot !== r.slot) out.push(recs[slot]);
      return out;
    }
    const list = this.known[r.slot];
    let n = 0;
    for (let i = 0; i < list.length; i += 2) {
      const o = list[i];
      if (turn[o] !== list[i + 1]) continue; // it has moved on since
      list[n] = o; list[n + 1] = list[i + 1]; n += 2;
      if (meets(box, b, o * 6)) out.push(recs[o]);
    }
    list.length = n;
    return out;
  }
  /** Introduce everything with new room to those around it. Scenery keeps no list: it hardly ever moves, and would have to know everybody. */
  meetAll() {
    const { room, turn, recs, known } = this, found = [];
    for (const slot of this.fresh) {
      const b = slot * 6, still = recs[slot].kind === 'static';
      found.length = 0;
      this.find(room, room[b], room[b + 1], room[b + 2], room[b + 3], room[b + 4], room[b + 5], found);
      for (const o of found) {
        if (o === slot || (this.fresh.has(o) && o < slot)) continue; // two new ones meet once, when it is the lower one's turn
        if (!still) known[slot].push(o, turn[o]);
        if (recs[o].kind !== 'static') this.mention(o, slot);
      }
    }
    this.fresh.clear();
  }
  /** Add someone to a collider's list, which is tidied up now and then even if it is never read. */
  mention(slot, other) {
    const { turn } = this, list = this.known[slot];
    if (list.length >= this.full[slot]) {
      let n = 0;
      for (let i = 0; i < list.length; i += 2) if (turn[list[i]] === list[i + 1]) { list[n] = list[i]; list[n + 1] = list[i + 1]; n += 2; }
      list.length = n; this.full[slot] = Math.max(64, n * 2);
    }
    list.push(other, turn[other]);
  }
}
