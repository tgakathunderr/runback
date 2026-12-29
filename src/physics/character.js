import { v, quat, cos, atan2, damp, clamp, lerp, DEG } from '../core/math.js';
import { DEEP } from './zones.js';

const STEP_REACH = 0.15, COYOTE = 6, BUFFER = 6, ITER = 4;
/** A swimmer at rest is under water up to here, which leaves the head out. */
const AFLOAT = 0.8, WET_ACCEL = 0.25;
/** Nothing falls faster than this, or rises where gravity points up. */
const FASTEST = 60;

/**
 * Kinematic walking controllers. Runs before the rigid-body step and returns
 * the contacts it made, so scripts hear about them the same way.
 */
export function stepCharacters(world, phys, dt) {
  const hits = [];
  for (const r of phys.recs) if (r.kind === 'character' && r.e.alive) new Mover(world, phys, r, hits).run(dt);
  return hits;
}

class Mover {
  constructor(world, phys, rec, hits) {
    Object.assign(this, { world, phys, r: rec, e: rec.e, c: rec.e.character, hits });
    this.cosSlope = cos(this.c.slope * DEG) - 1e-6;
  }

  run(dt) {
    const { e, c, world } = this, st = e._, air = this.phys.zones.around(this.r), g = Math.abs(world.gravity[1]) * c.gravity * air.weight, floaty = g === 0, swim = air.under >= DEEP && !floaty;
    const wish = this.wish(floaty);
    this.ride(dt);
    st.swim = swim ? 1 : 0;
    if (swim) st.ground = 0;
    const grounded = !!st.ground, vel = [...c.vel], speed = c.speed * lerp(1, c.swim, Math.min(1, air.under / DEEP));
    const lateral = floaty ? [0, 1, 2] : [0, 2], rate = c.accel * dt * (swim ? WET_ACCEL : grounded || floaty ? 1 : c.air);
    const dv = lateral.map((i) => wish[i] * speed + air.flow[i] - vel[i]), dl = Math.sqrt(dv.reduce((s, x) => s + x * x, 0)), k = dl > rate ? rate / dl : 1;
    lateral.forEach((i, n) => { vel[i] += dv[n] * k; });

    st.coyote = grounded ? COYOTE : Math.max(0, (st.coyote || 0) - 1);
    if (grounded || swim) st.hops = 0;
    const press = c.control === 'input' ? world.pressing(c.player).jump && !world.pressedBefore(c.player).jump : c.want;
    st.buffer = press ? BUFFER : Math.max(0, (st.buffer || 0) - 1);
    c.want = false;
    let jumped = false;
    if (g > 0 && st.buffer && c.jump > 0 && (swim ? air.under < 1 : st.coyote || (st.hops || 0) < c.jumps)) {
      if (!st.coyote && !st.hops && !swim) st.hops = 1; // walking off a ledge uses up the first jump
      if (st.coyote || swim || st.hops < c.jumps) {
        vel[1] = Math.sqrt(2 * g * c.jump);
        st.hops = (st.hops || 0) + 1;
        st.buffer = 0;
        st.coyote = 0;
        jumped = true;
      }
    }
    const v0 = vel[1], lifted = !floaty && air.push[1] > g; // an updraft takes even those who stand, and so does gravity that points up
    if (swim && !jumped) this.stroke(vel, air, g, dt);
    else if (!floaty && !(grounded && !jumped && !lifted)) vel[1] = clamp(vel[1] - g * dt, -FASTEST, FASTEST);
    if (!grounded || lifted) for (let i = 0; i < 3; i++) vel[i] += air.push[i] * dt;
    const stands = grounded && !jumped && !lifted;
    if (stands) vel[1] = 0;
    // Averaging the two vertical speeds makes the apex land exactly on the requested jump height.
    const delta = [vel[0] * dt, (floaty ? vel[1] : stands ? 0 : (v0 + vel[1]) / 2) * dt, vel[2] * dt];
    if (world.flat) { delta[2] = 0; vel[2] = 0; }

    this.vel = vel;
    this.feet0 = this.r.lo[1];
    const from = [...this.r.p], blocked = this.slide(delta, stands);
    if (blocked && stands && c.step > 0) this.climb(from, delta);
    st.ground = 0;
    if (!floaty && !swim && !jumped && !lifted && this.vel[1] <= 0.01) this.land(grounded ? c.step + 0.05 : 0.03);
    this.face(wish, dt);
    c.vel = this.vel;
    st.want = [wish[0] * c.speed, 0, wish[2] * c.speed]; // what it leans into crates with, even while they block it
    const p = this.r.p;
    if (e.up) { const t = world.xform(e); e.pos = v.add(e.pos, v.sub(p, t.p)); } else e.pos = [...p];
  }

  /** Up and down in water: it lifts until the head is out. Holding jump comes up faster, an input called dive goes down, and so does move[1] from a script. */
  stroke(vel, { under, drag }, g, dt) {
    const { c, world } = this, input = c.control === 'input', hands = input ? world.pressing(c.player) : null, way = input ? (hands.jump ? 1 : 0) - (hands.dive ? 1 : 0) : clamp(c.move[1], -1, 1);
    vel[1] += g * (under / AFLOAT - 1) * dt;
    vel[1] *= 1 - damp(drag, dt);
    const goal = way * c.speed * c.swim;
    if (way) vel[1] += clamp(goal - vel[1], -c.accel * WET_ACCEL * dt, c.accel * WET_ACCEL * dt);
  }

  /** Direction asked for, in world space, length 0..1. */
  wish(floaty) {
    const { c, world, e } = this;
    let d;
    if (c.control === 'script') d = [...c.move];
    else {
      const m = world.pressing(c.player).move || [0, 0];
      if (world.flat) d = [m[0], floaty ? m[1] : 0, 0];
      else {
        const cam = world.camera(c.player), f = cam ? quat.rotate(world.xform(cam).q, [0, 0, -1]) : [0, 0, -1];
        let l = Math.sqrt(f[0] * f[0] + f[2] * f[2]), fx = f[0], fz = f[2];
        if (l < 1e-3) { const u = quat.rotate(world.xform(cam).q, [0, 1, 0]); fx = u[0]; fz = u[2]; l = Math.sqrt(fx * fx + fz * fz) || 1; }
        fx /= l; fz /= l;
        d = [-fz * m[0] + fx * m[1], 0, fx * m[0] + fz * m[1]];
      }
    }
    if (!floaty) d[1] = 0;
    const l = v.len(d);
    return l > 1 ? v.scale(d, 1 / l) : d.map((x) => x || 0);
  }

  /** Move with whatever we stand on. */
  ride(dt) {
    const g = this.e._.ground && this.phys.rec(this.e._.ground);
    if (!g) return;
    let d = null;
    if (g.kind === 'kinematic' && g.e._.at) {
      const turn = quat.mul(g.q, quat.conj(g.e._.aq)), rel = v.sub(this.r.p, g.e._.at);
      d = v.sub(v.add(g.p, quat.rotate(turn, rel)), this.r.p);
    } else if (g.kind === 'dynamic') d = v.scale(g.e.body.vel, dt);
    if (d && v.len(d) < 2) this.place(v.add(this.r.p, d));
  }
  place(p) { this.phys.pose(this.r, p, this.r.q); }

  contacts(margin) {
    const out = [], me = this.r, c = me.cols[0];
    for (const o of this.phys.near.within(me.lo, me.hi, margin)) {
      if (o === me || o.trigger || !o.e.alive) continue;
      if (!this.phys.allowed(me, o)) continue;
      const oneway = o.e.tags.includes('oneway');
      if (oneway && (this.vel[1] > 0.01 || this.feet0 < o.hi[1] - 0.12)) continue;
      for (const x of o.cols) for (const k of this.phys.touch(x, c, margin)) if (!oneway || k.ny > 0.6) out.push({ ...k, o });
    }
    return out;
  }
  note(k) {
    const speed = Math.max(0, -(this.vel[0] * k.nx + this.vel[1] * k.ny + this.vel[2] * k.nz));
    this.hits.push({ a: k.o.id, b: this.e.id, point: [k.x, k.y, k.z], normal: [k.nx, k.ny, k.nz], speed });
  }

  /** Move and slide. Returns true when a wall got in the way. */
  slide(delta, grounded) {
    const steps = Math.max(1, Math.ceil(v.len(delta) / (this.r.shapes[0].r * 0.5)));
    let d = v.scale(delta, 1 / steps), wall = false;
    for (let s = 0; s < steps; s++) {
      this.place(v.add(this.r.p, d));
      for (let i = 0; i < ITER; i++) {
        let k = null;
        for (const x of this.contacts(0)) if (x.s < -1e-5 && (!k || x.s < k.s)) k = x;
        if (!k) break;
        this.note(k);
        let n = [k.nx, k.ny, k.nz], out = -k.s;
        if (n[1] >= this.cosSlope) {
          // Walkable: lift straight up so standing on a slope never drifts.
          this.place(v.add(this.r.p, [0, out / n[1], 0]));
          if (this.vel[1] < 0) this.vel[1] = 0;
          if (d[1] < 0) d[1] = 0;
          continue;
        }
        if (grounded && n[1] > -0.7) { const l = Math.sqrt(n[0] * n[0] + n[2] * n[2]); if (l > 1e-3) { out /= l; n = [n[0] / l, 0, n[2] / l]; } }
        if (Math.abs(n[1]) < 0.7) wall = true;
        if (this.world.flat) { const l = Math.sqrt(n[0] * n[0] + n[1] * n[1]) || 1; n = [n[0] / l, n[1] / l, 0]; }
        this.place(v.add(this.r.p, v.scale(n, out)));
        const into = v.dot(this.vel, n), di = v.dot(d, n);
        if (into < 0) this.vel = v.sub(this.vel, v.scale(n, into));
        if (di < 0) d = v.sub(d, v.scale(n, di));
      }
    }
    return wall;
  }

  /** Try the same move from one step higher, then settle down onto the ledge. */
  climb(from, delta) {
    const flat = [delta[0], 0, delta[2]], l = v.len(flat), here = [...this.r.p], vel = [...this.vel];
    if (l < 1e-6) return;
    const dir = v.scale(flat, 1 / l), free = () => !this.contacts(0).some((k) => k.s < -0.005);
    const undo = () => { this.place(here); this.vel = vel; };
    this.place(v.add(from, [0, this.c.step + 0.01, 0]));
    if (!free()) return undo();
    this.place(v.add(this.r.p, v.scale(dir, Math.max(l, STEP_REACH))));
    if (!free()) return undo();
    if (!this.land(this.c.step + 0.02) || this.r.p[1] < from[1] + 0.01) return undo();
    this.vel = [delta[0] / l * v.len(this.e.character.vel), 0, delta[2] / l * v.len(this.e.character.vel)];
  }

  /** Sweep down up to dist to find walkable ground; stays put when there is none. */
  land(dist) {
    const start = [...this.r.p], back = () => { this.place(start); return false; };
    this.place([start[0], start[1] - dist, start[2]]);
    if (!this.contacts(0).length) return back();
    const inc = this.r.shapes[0].r * 0.25;
    for (let d = Math.min(inc, dist); ; d = Math.min(d + inc, dist)) {
      this.place([start[0], start[1] - d, start[2]]);
      const under = this.lift();
      if (under) {
        if (this.r.p[1] > start[1] + 0.02) return back();
        this.note(under);
        this.e._.ground = under.o.id;
        if (this.vel[1] < 0) this.vel[1] = 0;
        return true;
      }
      if (d >= dist) return back();
    }
  }
  /** Raise out of any walkable surface; returns the last one touched. */
  lift() {
    let under = null;
    for (let i = 0; i < ITER; i++) {
      let k = null, up = 1e-6;
      for (const x of this.contacts(0)) if (x.ny >= this.cosSlope && -x.s / x.ny > up) { up = -x.s / x.ny; k = x; }
      if (!k) break;
      under = k;
      this.place(v.add(this.r.p, [0, up, 0]));
    }
    return under;
  }

  face(wish, dt) {
    const { e, c, world } = this;
    if (!c.turn || v.len(wish) < 0.05) return;
    if (world.flat) { if (e.sprite && Math.abs(wish[0]) > 0.05) e.sprite.flip = wish[0] < 0; return; }
    const yaw = atan2(wish[0], wish[2]);
    e.q = quat.slerp(e.q, quat.axis([0, 1, 0], yaw), damp(14, dt));
  }
}
