import { v, quat, clamp, lerp, PI, DEG } from '../core/math.js';
import { shove } from './solver.js';

/** A wheel feels the ground at these places along its tread, as parts of its radius, so it rolls onto a kerb rather than jumping onto it. */
const TREAD = [-0.6, 0, 0.6], ROUNDS = 8;
/** Grip on ordinary ground, whose friction is 0.6: the push across the ground compared to the weight on the wheel. */
const GRIP = 1.1, ORDINARY = 0.6, MOST_GRIP = 2, SLIDE = 0.5;
/** Without gas a car slows down by COAST a second and stops below CREEP. Gas fades out over the last TAPER of its top speed. */
const COAST = 1.5, CREEP = 0.6, TAPER = 0.15;
/** Degrees a second that wheels are turned at, and how much of the steering is left at top speed. */
const TURNING = 200, CALM = 0.35;
/** A landing presses on a wheel with at most so many times its share of the weight. */
const HARDEST = 12;
const IDLE = { gas: 0, turn: 0, hold: false };

/** Which wheels turn when the car steers, unless they say so: those in front of its middle. */
const steers = (wheel, ahead) => wheel.steer ?? (ahead > 0.01 ? 1 : 0);
/** The hub's place and turn as drawn, and what the wheel is doing: d how far it is pushed up, a turned by, r how fast, s steered by. */
const stateOf = (w) => (w._.wh ??= { p: [...w.pos], q: [...w.q], d: 0, a: 0, r: 0, s: 0 });
const radiusOf = (w) => w.wheel.radius || Math.max(...(w.mesh?.size || w.sprite?.size || [1]).map((x, i) => Math.abs(x * w.scale[i]))) / 2;
const turnOf = (b, x, y, z) => [b.I[0] * x + b.I[3] * y + b.I[4] * z, b.I[3] * x + b.I[1] * y + b.I[5] * z, b.I[4] * x + b.I[5] * y + b.I[2] * z];

/**
 * Cars. Each wheel is a spring that looks for the ground below it, not a body of
 * its own: it holds the car up, grips the ground and is drawn where it stands.
 */
export class Wheels {
  constructor(phys) { this.phys = phys; this.world = phys.world; this.sets = new Map(); }
  clear() { if (this.sets.size) this.sets = new Map(); }
  add(w) {
    const set = this.sets.get(w.up);
    if (set) set.push(w); else this.sets.set(w.up, [w]);
  }

  /** Whether a sleeping car has to wake: someone drives, it lost a wheel, or the ground moved. */
  stir(r) {
    const set = this.sets.get(r.id);
    if (!set) { const had = !!r.e._.wheels; if (had) r.e._.wheels = 0; return had; }
    const { gas, turn } = this.hands(r.e.car);
    return !!(gas || turn) || r.e._.wheels !== set.length || set.some((w) => { const g = w._.ground && this.phys.rec(w._.ground); return w._.ground && (!g || g.moved); });
  }
  /** Let every car push on the ground and the ground on it. */
  run(dt) {
    for (const [id, set] of this.sets) {
      const r = this.phys.rec(id);
      if (r?.kind === 'dynamic') { if (!r.b.asleep) this.drive(r, set, dt); } else for (const w of set) this.lost(w, r);
    }
  }
  lost(w, r) {
    if (w._.lost || r?.e.body?.kind === 'dynamic') return; // it only waits for the ground of its area
    w._.lost = 1;
    this.world.log.push({ type: 'error', text: `${w.name} has a wheel but no parent with a dynamic body to carry. Make it a child of the car: {"body": {}, "car": {}, "children": {"front_left": {"wheel": {}}}}`, entity: w.name });
  }
  hands(car) {
    if (!car) return IDLE;
    if (car.control === 'script') return { gas: clamp(car.gas, -1, 1), turn: clamp(car.turn, -1, 1), hold: car.hold };
    const hands = this.world.pressing(car.player), move = hands.move || [0, 0];
    return this.world.flat ? { gas: move[0], turn: 0, hold: !!hands.jump } : { gas: move[1], turn: move[0], hold: !!hands.jump };
  }

  drive(r, set, dt) {
    const { e, b } = r, { car } = e, { flat, gravity: g } = this.world, way = this.hands(car), up = quat.rotate(r.q, [0, 1, 0]), ahead = quat.rotate(r.q, flat ? [1, 0, 0] : [0, 0, 1]);
    const c = { r, b, up, ahead, way, car, mass: e.body.mass, com: [b.px, b.py, b.pz], along: v.dot(e.body.vel, ahead), share: e.body.mass / set.length, G: v.len(g), dt, flat, about: this.about(r, set) };
    const all = set.map((w) => this.feel(c, w)), down = all.filter((x) => x.ground);
    e._.wheels = set.length;
    b.held = down.length > 0;
    if (down.length) {
      for (const x of down) this.spring(c, x);
      c.along = v.dot(v.sub(e.body.vel, down[0].ride), ahead);
      this.grip(c, down);
      if (down.some((x) => x.ground.kind !== 'static')) { e._.rest = -1; e._.spot = null; } // ready to go when the ground does
    }
    for (const x of all) this.turn(c, x);
  }

  /** What the wheels of a car can touch. All their rays stay near it, so it is enough to look once. */
  about(r, set) {
    const far = Math.max(...set.map((w) => v.len(v.mul(r.s, w.pos)) + w.wheel.travel + 2 * radiusOf(w) * Math.abs(r.s[1]))), own = [r.e, ...set];
    return this.phys.near.within(r.p.map((x) => x - far), r.p.map((x) => x + far), 0).filter((o) => !o.trigger && o.kind !== 'character' && !own.includes(o.e) && this.phys.allowed(r, o));
  }
  /** Where a wheel stands: steered, and pushed up by the highest ground under its tread. */
  feel({ r, up, ahead, way, car, along, about, dt, flat }, w) {
    const st = stateOf(w), at = v.mul(r.s, st.p), radius = radiusOf(w) * Math.abs(r.s[1]), half = w.wheel.travel / 2, share = flat ? 0 : steers(w.wheel, at[2]);
    const goal = car ? -way.turn * car.steer * share * lerp(1, CALM, clamp(Math.abs(along) / Math.max(1, car.speed))) : 0;
    st.s += clamp(goal - st.s, -TURNING * dt, TURNING * dt);
    const dir = st.s ? quat.rotate(quat.axis(up, st.s * DEG), ahead) : ahead, hub = v.add(r.p, quat.rotate(r.q, at)), lift = half + radius, x = { w, st, radius, dir, share, d: -half, ground: null, load: 0 };
    for (const k of TREAD) {
      const drop = Math.sqrt(1 - k * k) * radius, from = v.add(hub, v.add(v.scale(up, lift), v.scale(dir, k * radius)));
      const hit = this.phys.cast(from, v.scale(up, -1), lift + half + drop, () => true, about);
      const d = hit ? lift + drop - hit.dist : -half;
      if (hit && d > x.d) Object.assign(x, { d, at: hit.point, n: hit.normal, ground: hit.rec });
    }
    return x;
  }

  /** The spring of a wheel holds its share of the weight where the wheel was drawn. */
  spring(c, x) {
    const { wheel } = x.w, w = 2 * PI * wheel.stiff, half = wheel.travel / 2, g = x.ground.b, arm = v.sub(x.at, c.com), { vel, spin } = c.r.e.body;
    x.ride = g.still && !g.vx && !g.vy && !g.vz && !g.wx && !g.wy && !g.wz ? [0, 0, 0] : v.add([g.vx, g.vy, g.vz], v.cross([g.wx, g.wy, g.wz], v.sub(x.at, [g.px, g.py, g.pz])));
    const closing = -v.dot(v.sub(v.add(vel, v.cross(spin, arm)), x.ride), x.n), d = x.d + closing * c.dt, over = Math.max(0, d - half);
    x.load = clamp(c.share * (c.G + w * w * (d + 4 * over) + 2 * wheel.damp * w * closing), 0, c.share * HARDEST * (c.G || 10));
    this.press(c, x, x.at, v.scale(x.n, x.load));
  }
  /** A force on the car at a point, and the same the other way on ground that can move. */
  press({ b, mass, com }, { ground }, at, f) {
    shove(b, mass, f, v.cross(v.sub(at, com), f));
    if (ground.kind !== 'dynamic') return;
    if (ground.b.asleep) { this.world.rouse(ground.e); return; }
    const back = v.scale(f, -1);
    shove(ground.b, ground.e.body.mass, back, v.cross(v.sub(at, [ground.b.px, ground.b.py, ground.b.pz]), back));
  }

  /** What gas, brakes and tyres do. Solved together, because each wheel's push changes what the others have to hold. */
  grip(c, down) {
    const { b, r, dt } = c, lean = c.car ? c.car.lean : 1, g = this.world.gravity, k = r.e.body.gravity;
    c.vel = v.add(r.e.body.vel, v.scale([b.ax + g[0] * k, b.ay + g[1] * k, b.az + g[2] * k], dt)); c.spin = v.add(r.e.body.spin, v.scale([b.tx, b.ty, b.tz], dt));
    const force = this.engine(c, down);
    for (const x of down) this.plant(c, x, lean, force);
    for (let i = 0; i < ROUNDS; i++) for (const x of down) this.hold(c, x);
    for (const x of down) this.press(c, x, x.foot, v.scale(v.add(v.scale(x.fwd, x.long), v.scale(x.lat, x.side)), 1 / dt));
  }
  /** How the wheels on the ground share the engine's force and the brakes'. */
  engine({ car, way, along, mass }, down) {
    if (!car) return { drive: 0, brake: 0 };
    const { gas } = way, pulling = down.filter((x) => x.w.wheel.drive).length || 1, against = gas * along < 0 && Math.abs(along) > CREEP;
    if (against || way.hold) return { drive: 0, brake: mass * car.brake * (way.hold ? 1 : Math.abs(gas)) / down.length };
    if (!gas) return { drive: 0, brake: Math.abs(along) < CREEP ? Infinity : mass * COAST / down.length };
    const top = (gas > 0 ? car.speed : car.reverse) * Math.abs(gas), left = clamp((top - Math.abs(along)) / Math.max(0.1, top * TAPER));
    return { drive: Math.sign(gas) * mass * car.accel * left / pulling, brake: 0 };
  }
  /** Work out for a wheel on the ground which way it rolls, how much it can hold, and how hard the car is to move there. */
  plant({ b, com, up, mass, way, dt }, x, lean, { drive, brake }) {
    const { wheel } = x.w, raise = v.dot(v.sub(com, x.at), up) * (1 - lean), slick = way.hold && x.share === 0; // the handbrake locks the wheels that don't steer
    x.foot = v.add(x.at, v.scale(up, raise)); x.arm = v.sub(x.foot, com);
    x.fwd = v.norm(v.sub(x.dir, v.scale(x.n, v.dot(x.dir, x.n)))); x.lat = v.cross(x.n, x.fwd);
    const most = wheel.grip * GRIP * Math.min(MOST_GRIP, (x.ground.e.body?.friction ?? ORDINARY) / ORDINARY) * x.load * dt, heavy = x.ground.kind === 'dynamic' ? 1 / x.ground.e.body.mass : 0;
    const ease = (n) => { const a = v.cross(x.arm, n); return 1 / (1 / mass + heavy + v.dot(a, turnOf(b, ...a))); };
    Object.assign(x, { most, slick, drive: wheel.drive ? drive * dt : 0, brake: slick ? Infinity : brake * dt, long: 0, side: 0, mLong: ease(x.fwd), mSide: ease(x.lat) });
  }
  /** One round of making a wheel stand still sideways, and lengthways as far as the brakes can, within its grip. */
  hold(c, x) {
    const slip = v.sub(v.add(c.vel, v.cross(c.spin, x.arm)), x.ride), { long, side } = x;
    let l = clamp(long - x.drive - v.dot(slip, x.fwd) * x.mLong, -x.brake, x.brake) + x.drive, s = side - v.dot(slip, x.lat) * x.mSide * (c.flat ? 0 : 1);
    if (x.slick) s = clamp(s, -x.most * SLIDE, x.most * SLIDE);
    const all = Math.sqrt(l * l + s * s), fit = all > x.most ? x.most / all : 1;
    x.long = l *= fit; x.side = s *= fit;
    const j = v.add(v.scale(x.fwd, l - long), v.scale(x.lat, s - side)), a = v.cross(x.arm, j);
    c.vel = v.add(c.vel, v.scale(j, 1 / c.mass)); c.spin = v.add(c.spin, turnOf(c.b, ...a));
  }

  /** Draw a wheel where it stands: up or down, steered and rolling. */
  turn({ r, dt, flat }, x) {
    const { w, st, radius, ground } = x;
    if (ground) st.r = x.slick ? 0 : v.dot(v.sub(v.add(r.e.body.vel, v.cross(r.e.body.spin, v.sub(x.at, r.p))), x.ride), x.fwd) / radius;
    st.a = (st.a + st.r * dt) % (2 * PI);
    st.d = x.d;
    w._.ground = ground ? ground.id : 0;
    w.pos = [st.p[0], st.p[1] + st.d / (r.s[1] || 1), st.p[2]];
    w.q = quat.mul(quat.axis([0, 1, 0], st.s * DEG), quat.mul(quat.axis(flat ? [0, 0, -1] : [1, 0, 0], st.a), st.q));
  }
}
