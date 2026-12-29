import { soundSlices } from '../assets/sound.js';
import { earOf, heard, humming, levels, pitchOf } from '../render/ears.js';

const MASTER = 0.6, GLIDE = 0.05, STALE_MS = 400, SHORT = 300000;
/** Milliseconds that sounds are worked on at a time, and how long they wait at most for a moment in which nothing else goes on. */
const SLICE_MS = 4, WAIT_MS = 50;
/** Calls fn when a picture is finished and there is time left before the next, with the milliseconds it may take. */
const whenIdle = (fn) => { if (globalThis.requestIdleCallback) requestIdleCallback((d) => fn(d.didTimeout ? SLICE_MS : Math.min(SLICE_MS, d.timeRemaining())), { timeout: WAIT_MS }); else setTimeout(fn, 0, SLICE_MS); };
/** A repeating sound may be missing for this many pictures, so that music goes on when a scene is loaded again. */
const GRACE = 4, TOUCHES = ['pointerup', 'keydown'];
/**
 * Everything one player hears. Single sounds come from the log of each tick;
 * repeating ones are read from the world itself, so they stay right after a
 * rewind, a correction or a change of scene.
 */
export class Speaker {
  constructor(bundle) {
    Object.assign(this, { bundle, bufs: new Map(), loops: new Map(), ear: null, level: { all: 1, music: 1 }, touched: false, hushed: false, turn: Promise.resolve() });
    this.hide = () => this.wake(); document.addEventListener('visibilitychange', this.hide);
    // Some browsers let sound begin only while they handle a touch or a key, not in the next picture.
    this.touch = () => { this.touched = true; if (this.on && this.ctx.state !== 'running') this.wake(); }; for (const k of TOUCHES) document.addEventListener(k, this.touch);
  }
  /** Browsers allow sound only after the person has clicked or pressed something. */
  get on() {
    if (!this.touched && !navigator.userActivation?.hasBeenActive) return false;
    if (!this.ctx) {
      this.ctx = new AudioContext(); this.wake();
      for (const [n, s] of Object.entries(this.bundle.sounds)) if (s.audio && s.audio.length < SHORT) this.buffer(n); // ready before they are needed
    }
    return true;
  }
  /** Silence while the game stands still or nobody looks at it. */
  hush(on) { if (on !== this.hushed) { this.hushed = on; this.wake(); } }
  wake() { if (this.ctx && this.ctx.state !== 'closed') (this.hushed || document.hidden ? this.ctx.suspend() : this.ctx.resume()).catch((e) => console.warn(`no sound: ${e.message}`)); }
  /** The samples of a sound, made or decoded once. */
  buffer(name) {
    if (!this.bufs.has(name)) this.bufs.set(name, this.prepare(this.bundle.sounds[name]).catch((e) => { console.warn(`the sound "${name}" can't be played: ${e.message}`); return null; }));
    return this.bufs.get(name);
  }
  async prepare(src) {
    if (src.audio) return this.ctx.decodeAudioData(Uint8Array.from(atob(src.audio), (c) => c.charCodeAt(0)).buffer);
    const d = await this.compute(soundSlices(src, this.ctx.sampleRate)), b = this.ctx.createBuffer(1, d.length, this.ctx.sampleRate);
    b.copyToChannel(d, 0);
    return b;
  }
  /** Work on a sound a little at a time. Sounds take turns, so a short one doesn't wait for a long tune, and pictures go on. */
  async compute(job) {
    for (;;) {
      const time = await (this.turn = this.turn.then(() => new Promise(whenIdle))), end = performance.now() + time;
      do { const { done, value } = job.next(); if (done) return value; } while (performance.now() < end);
    }
  }
  /** One sound from the log. Those that repeat are read from the world instead. */
  play(l) {
    const src = this.bundle.sounds[l.sound];
    if (src && !src.loop && !l.loop && this.on) this.start(l, false);
  }
  start(l, loop) {
    const { ctx } = this, voice = { gain: ctx.createGain(), pan: ctx.createStereoPanner(), loop, asked: performance.now(), missing: 0, over: false };
    voice.pan.connect(voice.gain).connect(ctx.destination); this.aim(voice, l, 0);
    this.buffer(l.sound).then((b) => {
      if (!b || voice.over || (!loop && performance.now() - voice.asked > STALE_MS)) return;
      voice.node = new AudioBufferSourceNode(ctx, { buffer: b, loop, playbackRate: voice.pitch }); voice.node.connect(voice.pan); voice.node.start();
      voice.node.onended = () => voice.gain.disconnect();
    });
    return voice;
  }
  aim(voice, l, glide) {
    const h = heard(this.ear, l), own = this.bundle.sounds[l.sound].audio ? this.bundle.sounds[l.sound].volume ?? 1 : 1, t = this.ctx.currentTime, wanted = this.level.all * (voice.loop && !l.range ? this.level.music : 1);
    voice.pitch = pitchOf(l); voice.node?.playbackRate.setTargetAtTime(voice.pitch, t, glide);
    voice.gain.gain.setTargetAtTime(h.volume * own * wanted * MASTER, t, glide); voice.pan.pan.setTargetAtTime(h.pan, t, glide);
  }
  /** Bring the repeating sounds in line with the world, once per picture. */
  follow(world, player) {
    this.ear = earOf(world, player); this.level = levels(world);
    const want = humming(world);
    if (!want.size && !this.loops.size) return;
    if (!this.on) return;
    for (const [k, voice] of this.loops) {
      voice.missing = want.has(k) ? 0 : voice.missing + 1;
      if (voice.missing > GRACE) { this.end(voice); this.loops.delete(k); }
    }
    for (const [k, l] of want) if (this.loops.has(k)) this.aim(this.loops.get(k), l, GLIDE); else this.loops.set(k, this.start(l, true));
  }
  end(voice) { voice.over = true; voice.node?.stop(); }
  stop() { this.loops.forEach((voice) => this.end(voice)); this.loops.clear(); }
  dispose() { this.stop(); document.removeEventListener('visibilitychange', this.hide); for (const k of TOUCHES) document.removeEventListener(k, this.touch); this.ctx?.close().catch(() => {}); /* it was closed already */ }
}
