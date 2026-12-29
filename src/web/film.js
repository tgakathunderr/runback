import { Sim } from '../core/sim.js';
import { startOf } from '../agent/timeline.js';
import { inputsOf, isAxis } from '../core/input.js';
import { buildFrame } from '../render/frame.js';
import { renderSoft } from '../render/soft.js';

const MIN_TICKS = 300, FRAME = [96, 54], STRIP = 100, SPLICE = 24, HOLE = 7;
const INK = { film: '#191d1a', edge: '#2c332e', hole: '#d3dccf', faint: '#8d9a8f', leader: '#efe9d2', tape: '#f0d24b', pencil: '#f2602c', win: '#8fd34a', axis: '#7cc4b2', button: '#f0d24b' };

/** The run drawn as a strip of film: real frames, the inputs that made them, and marks where things happened. */
export class Film {
  constructor(root, { seek, open }) {
    this.root = root; this.seek = seek; this.open = open; this.frames = new Map(); this.queue = [];
    root.innerHTML = '<div class="strip" role="slider" tabindex="0" aria-label="Position in the run" aria-valuemin="0"><canvas></canvas><div class="playhead"></div></div>';
    this.strip = root.firstElementChild; this.canvas = this.strip.firstElementChild; this.head = this.strip.lastElementChild;
    const drag = (e) => { const r = this.canvas.getBoundingClientRect(); this.seek(Math.round((e.clientX - r.left) / r.width * this.span)); };
    this.canvas.addEventListener('pointerdown', (e) => { this.canvas.setPointerCapture(e.pointerId); drag(e); });
    this.canvas.addEventListener('pointermove', (e) => { if (this.canvas.hasPointerCapture(e.pointerId)) drag(e); });
    new ResizeObserver(() => this.line && this.draw()).observe(root);
  }
  get span() { return Math.max(MIN_TICKS, this.line?.end || 0, ...[...(this.line?.branches.values() || [])].map((b) => b.inputs.length)); }

  /** Show a run. Call again whenever its inputs or branches change. */
  show(line) {
    if (line.sim.bundle !== this.line?.sim.bundle || line.scene !== this.line?.scene) { this.frames.clear(); this.shooter = null; }
    this.line = line;
    this.draw();
  }
  /** Follow the current tick without redrawing the strip. */
  point(tick) {
    this.head.style.transform = `translateX(${tick / this.span * this.strip.clientWidth}px)`;
    this.strip.setAttribute('aria-valuemax', this.line.end); this.strip.setAttribute('aria-valuenow', tick);
    this.strip.setAttribute('aria-valuetext', `${(tick * this.line.sim.world.dt).toFixed(2)} seconds, tick ${tick} of ${this.line.end}`);
  }

  size(canvas, height) {
    const w = this.root.clientWidth, dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.round(height * dpr); canvas.style.height = `${height}px`;
    const g = canvas.getContext('2d'); g.scale(dpr, dpr);
    return [g, w];
  }
  draw() {
    const [g, w] = this.size(this.canvas, STRIP), line = this.line, px = w / this.span, end = line.end * px;
    g.fillStyle = INK.edge; g.fillRect(0, 0, w, STRIP); g.fillStyle = INK.film; g.fillRect(0, 0, end, STRIP);
    g.fillStyle = INK.hole;
    for (let x = 6; x < end - 4; x += 15) { g.beginPath(); g.roundRect(x, 3, HOLE, 5, 1.5); g.roundRect(x, STRIP - 8, HOLE, 5, 1.5); g.fill(); }
    this.drawFrames(g, end, px);
    this.drawInputs(g, line.inputs, 71, px, 8);
    this.drawMarks(g, px);
    g.fillStyle = INK.faint; g.font = '10px "Cascadia Mono", ui-monospace, monospace';
    const every = [1, 2, 5, 10, 30, 60, 120, 300].find((s) => s / line.sim.world.dt * px > 58) || 600;
    for (let s = every; s / line.sim.world.dt < this.span; s += every) {
      const x = s / line.sim.world.dt * px;
      if (x > end + 2) g.fillText(`${s}s`, x + 3, 14);
      g.fillRect(x, end < x ? 0 : 66, 1, end < x ? 6 : 3);
    }
    this.drawSplices(px);
    this.point(line.tick);
  }
  /** Frames are rendered from saved snapshots while the page is idle, so scrubbing never waits for them. */
  drawFrames(g, end, px) {
    const pitch = FRAME[0] + 4, keys = [...this.line.keys.keys()].sort((a, b) => a - b);
    this.queue = [];
    for (let x = 4; x + 24 < end && keys.length; x += pitch) {
      const want = (x + pitch / 2) / px, at = keys.reduce((best, k) => (Math.abs(k - want) < Math.abs(best - want) ? k : best)), snap = this.line.keys.get(at), hit = this.frames.get(snap), w = Math.min(FRAME[0], end - x - 2);
      if (hit) g.drawImage(hit, 0, 0, w, FRAME[1], x, 11, w, FRAME[1]);
      else { g.fillStyle = INK.edge; g.fillRect(x, 11, w, FRAME[1]); this.queue.push(snap); }
    }
    if (this.queue.length && !this.waiting) this.waiting = setTimeout(() => this.develop(), 60);
  }
  develop() {
    this.waiting = null;
    const snap = this.queue.shift();
    if (!snap) return;
    try {
      const line = this.line;
      this.shooter ??= new Sim({ bundle: line.sim.bundle, ...startOf(line) });
      this.shooter.restore(snap);
      const img = renderSoft(this.shooter.bundle, buildFrame(this.shooter.world, { size: FRAME, ui: false }), { width: FRAME[0], height: FRAME[1] }), c = document.createElement('canvas');
      [c.width, c.height] = FRAME; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data), ...FRAME), 0, 0);
      if (this.frames.size > 400) this.frames.clear();
      this.frames.set(snap, c);
    } catch { return; } // a scene that can't be drawn is reported by the main view
    this.draw();
  }
  drawInputs(g, inputs, y, px, h) {
    const defs = inputsOf(this.line.sim.bundle.config), names = Object.keys(defs), row = h / 2 + 1.5;
    names.slice(0, 4).forEach((n) => {
      const axis = isAxis(defs[n]), on = (f) => (axis ? f[n]?.[0] || f[n]?.[1] : f[n]);
      g.fillStyle = axis ? INK.axis : INK.button;
      const top = axis ? y : y + row;
      for (let i = 0; i < inputs.length; i++) {
        if (!on(inputs[i])) continue;
        let j = i;
        while (j < inputs.length && on(inputs[j])) j++;
        g.fillRect(i * px, top, Math.max(1, (j - i) * px - 0.5), h / 2);
        i = j;
      }
    });
  }
  drawMarks(g, px) {
    for (const l of this.line.log) {
      const color = l.type === 'error' ? INK.pencil : l.type === 'outcome' ? (l.text.startsWith('win') ? INK.win : INK.pencil) : l.type === 'enter' || l.type === 'log' ? INK.leader : null;
      if (!color) continue;
      const big = l.type === 'error' || l.type === 'outcome', x = l.tick * px;
      g.fillStyle = color; g.beginPath(); g.arc(x, 85, big ? 4.5 : 2, 0, 7); g.fill();
      if (big) g.fillRect(x - 0.75, 10, 1.5, 72);
    }
  }
  /** Other runs, each drawn from the point where it parted from this one. */
  drawSplices(px) {
    this.root.querySelectorAll('.splice').forEach((n) => n.remove());
    for (const [name, b] of [...this.line.branches].reverse().slice(0, 12)) {
      const from = JSON.stringify(startOf(b)) === JSON.stringify(startOf(this.line)) ? parted(this.line.inputs, b.inputs) : 0, el = document.createElement('button'), c = document.createElement('canvas'), label = document.createElement('span');
      el.className = 'splice';
      el.title = `Open ${name}`;
      label.textContent = name;
      label.style.left = `${Math.min(from * px, this.root.clientWidth - 90)}px`;
      el.append(c, label); this.root.append(el);
      const [g] = this.size(c, SPLICE);
      g.fillStyle = INK.film; g.fillRect(from * px, 2, Math.max(2, (b.inputs.length - from) * px), SPLICE - 4);
      g.save(); g.beginPath(); g.rect(from * px, 0, 1e5, SPLICE); g.clip(); this.drawInputs(g, b.inputs, 7, px, 9); g.restore();
      el.addEventListener('click', () => this.open(name));
    }
  }
}
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
function parted(a, b) { const n = Math.min(a.length, b.length); let i = 0; while (i < n && same(a[i], b[i])) i++; return i; }
