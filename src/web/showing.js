import { Player } from './player.js';
import { Hands } from './arrange.js';
import { Fields } from './fields.js';
import { Painter } from './painter.js';
import { thingAt } from './picking.js';
import { sampleOf, fieldsOf, kindOf, nameIn, folderOf, partIndex, partName, rearranged, altered } from './sample.js';
import { isDrawn } from './pixels.js';
import { renderSound } from '../assets/sound.js';
import { sceneBounds } from '../render/camera.js';
import { v } from '../core/math.js';
import { testSteps } from '../core/project.js';

const el = (tag, props = {}, ...kids) => { const x = Object.assign(document.createElement(tag), props); x.append(...kids); return x; };
const button = (textContent, title, onclick) => el('button', { type: 'button', textContent, title, onclick });
const RATE = 22050, LOUD = 0.6, NEAR = 1.2, TOOLS = { move: 'Move', turn: 'Turn', size: 'Size' };

/** A small stage that only shows: no keys, no saved games. */
class Stage extends Player {
  get playing() { return false; }
  draw() { super.draw(); this.onDraw?.(); }
}

/** What a file is, seen instead of read: a model to turn and take apart, a sound to hear, a picture to paint on. */
export class Showing {
  /** on: {alter(change, done) changes the description of the open file, watch(test), wrong(text)}. */
  constructor(root, on) {
    Object.assign(this, { root, on, file: '', kind: '', part: null, player: null, hands: null, painter: null });
    this.view = el('div', { className: 'view' }); this.bar = el('div', { className: 'bar' }); this.sheet = el('div', { className: 'fields' }); root.replaceChildren(this.bar, this.view, this.sheet);
    this.fields = new Fields(this.sheet, {
      change: (group, key, value) => { this.on.alter((src) => altered(src, group, key, value)); if (this.kind === 'sound') this.play(); },
      remove: () => {}, add: () => {}, wrong: (text) => on.wrong(text),
    }, (kind) => Object.keys(this.bundle?.[kind] || {}));
  }

  /** Show a file as it is in this bundle, which may hold a draft of it. Says whether there is anything to see. */
  show(file, bundle) {
    const fresh = file !== this.file; if (fresh) this.clear();
    if (this.hands?.drag) { this.late = () => this.show(file, bundle); return true; }
    Object.assign(this, { file, bundle, kind: kindOf(file), src: bundle[folderOf(file)]?.[nameIn(file)] });
    if (this.part !== null && !this.src?.parts?.[this.part]) this.part = null;
    const seen = this.src ? this[{ model: 'stage', thing: 'stage', clip: 'stage', sprite: 'picture', sound: 'sound', run: 'run' }[this.kind] || 'nothing']() : false, groups = seen ? fieldsOf(bundle, file, this.part) : [];
    if (seen) this.fields.show({ groups }, {}); else this.sheet.replaceChildren();
    return seen;
  }
  nothing() { return false; }
  clear() {
    this.silence(); this.hands?.stop(); this.player?.dispose(); this.painter?.dispose();
    Object.assign(this, { file: '', player: null, hands: null, painter: null, part: null, late: null }); this.view.replaceChildren(); this.bar.replaceChildren(); this.sheet.replaceChildren(); this.fields.open.add('');
  }

  // --- models, prefabs and clips --------------------------------------------------
  stage() {
    const sample = sampleOf(this.bundle, this.file); if (!sample) { this.view.replaceChildren(el('p', { className: 'hint', textContent: 'Nothing in the game plays this clip yet, so there is nobody to show it.' })); return true; }
    sample.bundle.config.size = [Math.max(80, this.view.clientWidth), Math.max(80, this.view.clientHeight)];
    if (this.player) { this.player.bundle = sample.bundle; this.player.restart(); this.player.resize(); } else this.build(sample);
    const { world } = this.player.sim, held = this.kind === 'model' ? world.list.map((e) => e.name).filter((n) => partIndex(n) !== null) : [];
    Object.assign(this.hands, { held: new Set(held), target: this.part === null ? null : partName(this.part) }); this.player.paused = !sample.moves; this.player.still = false; this.tools(held.length);
    return true;
  }
  build(sample) {
    const stage = el('div', { className: 'stage' }), layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); layer.classList.add('hands');
    this.view.replaceChildren(stage, layer);
    this.player = new Stage(stage, sample.bundle, { onDraw: () => this.hands?.draw() });
    this.hands = new Hands(layer, () => this.player, {
      marks: false, pick: (x, y) => this.choose(partIndex(thingAt(this.player, x, y)?.name)), choose: (name) => this.choose(partIndex(name)), gather: () => {}, paint: () => {}, rest: () => { const late = this.late; this.late = null; late?.(); },
      change: (moves) => { this.late = null; this.on.alter((src) => rearranged(src, moves)); },
    });
    this.hands.step = 0.05; this.hands.start(); this.hands.look('auto'); this.closeUp();
  }
  /** All of it, as large as it fits. */
  closeUp() {
    const { lo, hi } = sceneBounds(this.player.sim.world), size = Math.max(0.2, v.dist(lo, hi)), { flat, ortho } = this.hands.eye, c = v.lerp(lo, hi, 0.5);
    this.hands.eye = { ...this.hands.eye, target: flat ? [c[0], c[1], 0] : c, far: size * NEAR, ortho: ortho > 0 ? size * 0.6 : 0 }; this.hands.apply();
  }
  choose(part) { this.part = part; this.fields.open.add(`parts.${part}`); this.hands.target = part === null ? null : partName(part); this.show(this.file, this.bundle); }
  tools(parts) {
    if (this.kind !== 'model' || !parts) { this.bar.replaceChildren(el('span', { className: 'hint', textContent: 'Drag to turn it, scroll to come closer.' })); return; }
    const set = el('div', { className: 'set' }, ...Object.entries(TOOLS).map(([k, says]) => { const b = button(says, '', () => { this.hands.tool = k; this.show(this.file, this.bundle); }); b.setAttribute('aria-pressed', this.hands.tool === k); return b; }));
    const pick = el('select', { ariaLabel: 'Part', onchange: () => this.choose(pick.value === '' ? null : Number(pick.value)) }, el('option', { value: '', textContent: 'No part' }), ...this.src.parts.map((p, i) => el('option', { value: i, textContent: `${i + 1}  ${p.shape || 'box'}`, selected: i === this.part })));
    const more = button('Add part', 'Another part, like the chosen one', () => { const i = this.part, n = this.src.parts.length; this.part = n; this.fields.open.add(`parts.${n}`); this.on.alter((s) => ({ ...s, parts: [...s.parts, i === null ? { shape: 'box', size: [0.5, 0.5, 0.5], pos: [0, 0, 0] } : structuredClone(s.parts[i])] })); });
    const less = button('Remove part', 'Without the chosen part', () => { const i = this.part; this.part = null; this.on.alter((s) => ({ ...s, parts: s.parts.filter((_, k) => k !== i) })); }); less.disabled = this.part === null || this.src.parts.length < 2;
    this.bar.replaceChildren(set, pick, el('div', { className: 'set' }, more, less));
  }

  // --- pictures ---------------------------------------------------------------------
  picture() {
    if (isDrawn(this.src)) { this.painter ||= new Painter(this.view, (next) => this.on.alter(() => next)); this.painter.show(this.src); return true; }
    this.painter?.dispose(); this.painter = null; this.bar.replaceChildren();
    const c = el('canvas', { className: 'pixels' }), d = this.src.decoded || this.pixels(); if (!d) return true;
    Object.assign(c, { width: d.w, height: d.h }); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(d.data), d.w, d.h), 0, 0); this.view.replaceChildren(c); return true;
  }
  pixels() { try { return this.on.pixels(this.bundle, nameIn(this.file)); } catch (e) { this.view.replaceChildren(el('p', { className: 'hint', textContent: e.message })); return null; } }

  // --- sounds --------------------------------------------------------------------------
  sound() {
    if (!this.wave) this.wave = el('canvas', { className: 'wave', width: 600, height: 120 });
    this.bar.replaceChildren(button('Play', 'Hear it', () => this.play()), button('Stop', '', () => this.silence())); this.view.replaceChildren(this.wave);
    if (this.src.audio) { this.wave.getContext('2d').clearRect(0, 0, 600, 120); return true; }
    try { this.samples = renderSound(this.src, RATE); this.trace(this.samples); } catch (e) { this.samples = null; this.on.wrong(e.message); }
    return true;
  }
  trace(d) {
    const { width, height } = this.wave, g = this.wave.getContext('2d'), step = d.length / width; g.clearRect(0, 0, width, height); g.fillStyle = getComputedStyle(this.wave).color;
    for (let x = 0; x < width; x++) { let most = 0; for (let i = Math.floor(x * step); i < (x + 1) * step; i++) most = Math.max(most, Math.abs(d[i] || 0)); const h = Math.max(1, Math.min(1, most) * height); g.fillRect(x, (height - h) / 2, 1, h); }
  }
  async play() {
    this.silence(); this.ctx ||= new AudioContext(); const own = this.turn = {};
    try {
      await this.ctx.resume(); let b = null;
      if (this.src.audio) b = await this.ctx.decodeAudioData(Uint8Array.from(atob(this.src.audio), (c) => c.charCodeAt(0)).buffer);
      else if (this.samples) { b = this.ctx.createBuffer(1, this.samples.length, RATE); b.copyToChannel(this.samples, 0); }
      if (!b || own !== this.turn) return;
      const gain = new GainNode(this.ctx, { gain: LOUD * (this.src.audio ? this.src.volume ?? 1 : 1) }); this.node = new AudioBufferSourceNode(this.ctx, { buffer: b }); this.node.connect(gain).connect(this.ctx.destination); this.node.start();
    } catch (e) { this.on.wrong(`This sound can't be played: ${e.message}`); }
  }
  silence() { this.turn = null; this.node?.stop(); this.node = null; }

  // --- saved runs -----------------------------------------------------------------------
  run() {
    const steps = testSteps(this.src), rows = steps.map((s) => el('li', { textContent: [s.play && `plays ${s.play.length > 90 ? `${s.play.slice(0, 90)}...` : s.play}`, s.until && `until ${s.until}`, ...[].concat(s.expect || []).map((x) => `expects ${x}`)].filter(Boolean).join(', ') }));
    this.bar.replaceChildren(button('Watch it', 'Put this run on the timeline', () => this.on.watch(this.src))); this.view.replaceChildren(el('ol', { className: 'steps' }, ...rows)); return true;
  }
}
