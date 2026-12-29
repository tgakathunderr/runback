import { Pace } from './pace.js';
import { Sim } from '../core/sim.js';
import { usedButtons, usesPointer } from '../core/input.js';
import { playersOf } from '../core/players.js';
import { buildFrame } from '../render/frame.js';
import { Controls } from './controls.js';
import { GlRenderer } from '../render/webgl.js';
import { drawUi2d } from '../render/ui2d.js';
import { Speaker } from './speaker.js';
import { Keep } from './keep.js';

/** PNG sprites arrive as base64; turn them into pixels before the simulation needs them. */
export async function decodeSprites(bundle) {
  await Promise.all(Object.values(bundle.sprites || {}).filter((s) => s.png && !s.decoded).map(async (s) => {
    const img = new Image(); img.src = `data:image/png;base64,${s.png}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    s.decoded = { w: img.width, h: img.height, frames: s.frames || 1, data: g.getImageData(0, 0, img.width, img.height).data };
  }));
  return bundle;
}

/** What is saved is written down this often, in ticks. */
const KEEP_EVERY = 30;
/** Paints are waited for before a game starts, but not longer than this, in milliseconds. */
const PATIENCE = 4000;
/** Runs a project in the page: fixed-step simulation, smooth rendering, sound. */
export class Player {
  constructor(root, bundle, { scene, seed = 1, saved, keep, host, onTick, buttons = usedButtons(bundle), ...more } = {}) {
    Object.assign(this, more, { root, bundle, scene, seed, host, onTick, paused: false, speed: 1, acc: 0, last: 0, view: null, pace: new Pace() });
    this.keep = new Keep(keep); this.saved = saved || this.keep.read();
    root.replaceChildren();
    this.canvas = root.appendChild(document.createElement('canvas')); this.over = root.appendChild(document.createElement('canvas'));
    this.over.style.cssText = 'position:absolute;pointer-events:none';
    this.canvas.style.cssText = 'position:absolute;touch-action:none;outline:none';
    root.style.touchAction = 'none';
    this.gl = this.renderer(); this.starts = performance.now();
    this.controls = new Controls(this.canvas, () => (this.playing ? this.frame : null), bundle.config, { root, buttons, listens: () => this.playing, aims: usesPointer(bundle), players: more.link ? 1 : playersOf(bundle.config) });
    this.speaker = new Speaker(bundle);
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gl = null; });
    this.canvas.addEventListener('webglcontextrestored', () => { this.gl = this.renderer(); this.still = false; });
    this.leave = () => { if (document.hidden) this.keep.write(this.sim?.world.saved || {}); }; document.addEventListener('visibilitychange', this.leave);
    this.restart(); this.resize();
    this.observer = new ResizeObserver(() => this.resize()); this.observer.observe(root);
    this.loop = (t) => { this.raf = requestAnimationFrame(this.loop); this.advance(t); };
    this.raf = requestAnimationFrame(this.loop);
  }
  renderer() { const gl = new GlRenderer(this.canvas); gl.prepare(this.bundle); return gl; }
  /** Is the graphics card still getting ready for the first picture? People who play online together don't wait for one of them. */
  get warming() { return !!this.gl?.busy && !this.link && this.last - this.starts < PATIENCE; }
  restart() {
    this.speaker.stop(); this.saved = this.sim?.world.saved || this.saved;
    this.sim = new Sim({ bundle: this.bundle, scene: this.scene, seed: this.seed, saved: this.saved, host: this.host });
    this.prev = new Map();
    this.acc = 0;
    this.still = false;
  }
  /** Fits the picture into the page. Fewer pixels are for the picture alone; the text over it stays sharp. */
  resize() {
    const [w, h] = this.bundle.config.size || [960, 540], r = this.root.getBoundingClientRect(), k = Math.min(r.width / w, r.height / h) || 1, dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const [c, sharp] of [[this.canvas, this.pace.sharp], [this.over, 1]]) {
      c.width = Math.max(1, Math.round(w * k * dpr * sharp));
      c.height = Math.max(1, Math.round(h * k * dpr * sharp));
      Object.assign(c.style, { width: `${w * k}px`, height: `${h * k}px`, left: `${(r.width - w * k) / 2}px`, top: `${(r.height - h * k) / 2}px` });
    }
    this.draw();
  }
  /** Is a person in control right now? */
  get playing() { return !this.paused; }
  advance(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0), step = this.sim.world.dt;
    this.last = now;
    if (this.sim.world.tick === 0 && this.warming) { this.draw(); return; }
    if (!this.paused) this.keepPace(dt);
    this.speaker.hush(this.paused); this.controls.pad?.show(this.playing && !this.controls.inMenu);
    if (!this.paused) for (this.acc += dt * this.speed * this.sim.world.speed; this.acc >= step; this.acc -= step) this.tick(this.nextInput ? this.nextInput() : this.controls.frame());
    if (!this.paused) this.speaker.follow(this.sim.world, 1);
    if (!this.paused || !this.still) this.draw(); // nothing moves while paused, so one picture is enough
    this.still = this.paused && !this.gl?.busy;
  }
  /** On a slow device, fewer pixels are better than a stuttering game. */
  keepPace(dt) { if (this.pace.step(dt)) this.resize(); }
  tick(input) {
    this.prev = new Map(this.sim.world.list.map((e) => [e.id, { p: [...e.pos], q: [...e.q] }]));
    this.sim.step(input);
    const w = this.sim.world;
    for (const l of w.log) if (l.type === 'sound') this.speaker.play(l);
    if (w.tick % KEEP_EVERY === 0) this.keep.write(w.saved);
    this.onTick?.(this.sim, input);
  }
  /** Where between two ticks the picture is. */
  between() { return this.paused ? { alpha: 1 } : { prev: this.prev, alpha: this.acc / this.sim.world.dt }; }
  draw() {
    if (!this.sim || !this.gl) return;
    this.frame = buildFrame(this.sim.world, { view: this.view, speaks: navigator.languages, focus: this.playing ? this.controls.look(this.frame) : null, ...this.between() });
    this.gl.render(this.bundle, this.frame, performance.now() - this.last);
    drawUi2d(this.over.getContext('2d'), this.frame, this.bundle, this.over.width, this.over.height);
  }
  dispose() { cancelAnimationFrame(this.raf); this.observer.disconnect(); this.controls.dispose(); this.speaker.dispose(); this.keep.write(this.sim?.world.saved || {}); document.removeEventListener('visibilitychange', this.leave); this.root.replaceChildren(); }
}
