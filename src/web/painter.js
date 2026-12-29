import { EMPTY, MOST_PIXELS, framesOf, sizeOf, letterAt, stroked, filled, cropped, doubled, without, tinted } from './pixels.js';
import { DEFAULT_PALETTE } from '../assets/sprite.js';
import { hexOf } from './panel.js';

const el = (tag, props = {}, ...kids) => { const x = Object.assign(document.createElement(tag), props); x.append(...kids); return x; };
const button = (textContent, title, onclick, pressed) => { const b = el('button', { type: 'button', textContent, title, onclick }); if (pressed !== undefined) b.setAttribute('aria-pressed', pressed); return b; };
const PAPER = ['#e9e4d2', '#dcd6c1'];

/** Pixel art to paint on with the pointer. on(src) hears of every finished stroke. */
export class Painter {
  constructor(root, on) {
    Object.assign(this, { root, on, frame: 0, letter: '', tool: 'pen', from: null, src: null });
    this.canvas = el('canvas', { className: 'pixels' }); this.bar = el('div', { className: 'bar' }); this.swatches = el('div', { className: 'swatches' }); root.replaceChildren(this.bar, this.canvas, this.swatches);
    this.canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); this.canvas.setPointerCapture(e.pointerId); this.down(e); });
    this.canvas.addEventListener('pointermove', (e) => { if (this.from) this.drag(this.at(e)); });
    for (const end of ['pointerup', 'pointercancel']) this.canvas.addEventListener(end, () => { if (this.from) { this.from = null; this.on(this.src); } });
    this.watch = new ResizeObserver(() => this.draw()); this.watch.observe(root);
  }
  show(src) {
    if (this.from) return;
    this.src = src; this.frame = Math.min(this.frame, framesOf(src).length - 1);
    this.letters = [...new Set([...Object.keys(src.palette || {}), ...framesOf(src).flat().join('')])].filter((c) => c !== EMPTY && c !== ' ');
    if (this.letter !== EMPTY && !this.letters.includes(this.letter)) this.letter = this.letters[0] || EMPTY;
    this.tools(); this.draw();
  }
  color(c) { return this.src.palette?.[c] || DEFAULT_PALETTE[c] || '#ff00ff'; }
  tools() {
    const { w, h } = sizeOf(this.src), n = framesOf(this.src).length, number = (value, label, set) => el('input', { type: 'number', min: 1, max: MOST_PIXELS, value, ariaLabel: label, onchange: (e) => this.on(set(Number(e.target.value))) });
    const pick = (i) => { this.frame = i; this.tools(); this.draw(); };
    this.bar.replaceChildren(
      el('div', { className: 'set' }, ...[['pen', 'Pen', 'Paint. Alt+click takes a colour from the picture'], ['fill', 'Fill', 'Colour a whole patch']].map(([k, says, title]) => button(says, title, () => { this.tool = k; this.tools(); }, this.tool === k))),
      el('label', {}, 'Size ', number(w, 'Width in pixels', (x) => cropped(this.src, x, h)), ' × ', number(h, 'Height in pixels', (x) => cropped(this.src, w, x))),
      el('div', { className: 'set' }, ...framesOf(this.src).map((_, i) => button(String(i + 1), `Picture ${i + 1}`, () => pick(i), i === this.frame)), button('+', 'One picture more, like this one', () => { const next = doubled(this.src, this.frame); this.frame++; this.on(next); }), ...(n > 1 ? [button('−', 'Without this picture', () => this.on(without(this.src, this.frame)))] : [])),
    );
    this.swatches.replaceChildren(...[EMPTY, ...this.letters].map((c) => { const b = button(c === EMPTY ? '' : c, c === EMPTY ? 'Nothing: rub out' : `${c}: ${this.color(c)}`, () => { this.letter = c; this.tools(); }, this.letter === c); if (c !== EMPTY) b.style.background = this.color(c); return b; }), this.mixer());
  }
  /** Another colour for the letter that is chosen, or a new one. */
  mixer() {
    const change = el('input', { type: 'color', value: this.letter === EMPTY ? '#ffffff' : hexOf(this.color(this.letter)), ariaLabel: this.letter === EMPTY ? 'New colour' : `Colour of ${this.letter}`, onchange: (e) => this.tint(this.letter === EMPTY ? null : this.letter, e.target.value) });
    return el('span', { className: 'mixer' }, change, button('New colour', 'Add this colour as another one', () => this.tint(null, change.value)));
  }
  tint(letter, color) { const [src, own] = tinted(this.src, letter, color); if (own) { this.letter = own; this.on(src); } }

  at(e) { const r = this.canvas.getBoundingClientRect(), { w, h } = sizeOf(this.src); return [Math.floor((e.clientX - r.left) / r.width * w), Math.floor((e.clientY - r.top) / r.height * h)]; }
  down(e) {
    const p = this.at(e);
    if (e.altKey) { this.letter = letterAt(this.src, this.frame, ...p); this.tools(); return; }
    if (this.tool === 'fill') { this.on(filled(this.src, this.frame, ...p, this.letter)); return; }
    this.from = p; this.drag(p);
  }
  drag(p) { this.src = stroked(this.src, this.frame, this.from, p, this.letter); this.from = p; this.draw(); }
  draw() {
    if (!this.src) return;
    const { w, h } = sizeOf(this.src), room = this.root.getBoundingClientRect(), k = Math.max(1, Math.floor(Math.min(room.width / w, Math.max(120, room.height - this.bar.offsetHeight - this.swatches.offsetHeight - 16) / h))), c = this.canvas, g = c.getContext('2d');
    c.width = w * k; c.height = h * k;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const l = letterAt(this.src, this.frame, x, y); g.fillStyle = l === EMPTY ? PAPER[(x + y) % 2] : this.color(l); g.fillRect(x * k, y * k, k, k); }
  }
  dispose() { this.watch.disconnect(); this.root.replaceChildren(); }
}
