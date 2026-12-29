import { PAUSE, inputsOf, isAxis } from '../core/input.js';
import { combine } from '../core/players.js';
import { writePress } from '../core/controls.js';
import { CROSS, Chooser } from './chooser.js';
import { Line } from './line.js';

/** The start button of a gamepad. */
const START = 9;
const REACH = 46, DEAD = 0.2, SIZE = 60, INK = 'rgba(255,255,255,.85)', GLASS = 'rgba(20,24,34,.45)', RIM = 'rgba(255,255,255,.45)';
const round = (x, k) => Math.round(x * k) / k || 0; // never -0

/** Stick and buttons drawn over the game on touch screens. */
class TouchPad {
  constructor(root, press) {
    this.root = root; this.press = press; this.buttons = new Map();
    this.box = root.appendChild(document.createElement('div'));
    this.box.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:1';
    this.knob = this.box.appendChild(document.createElement('div'));
    this.knob.style.cssText = `position:absolute;width:${REACH * 2}px;height:${REACH * 2}px;margin:-${REACH}px;border:2px solid ${RIM};border-radius:50%;box-sizing:border-box;visibility:hidden;background:radial-gradient(circle,${INK} 0 24%,${GLASS} 26%)`;
  }
  /** One round button per action, stacked from the bottom right corner. */
  offer(names) {
    names.forEach((name, i) => {
      const b = this.box.appendChild(document.createElement('button'));
      b.type = 'button'; b.textContent = name; b.tabIndex = -1;
      b.style.cssText = `position:absolute;right:${18 + (i % 2) * (SIZE + 14)}px;bottom:${22 + Math.floor(i / 2) * (SIZE + 14) + (i % 2) * 26}px;width:${SIZE}px;height:${SIZE}px;border:2px solid ${RIM};border-radius:50%;background:${GLASS};color:${INK};font:600 13px system-ui;pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none`;
      const hold = (down) => (e) => { e.preventDefault(); e.stopPropagation(); b.style.background = down ? RIM : GLASS; this.press(name, down); };
      b.addEventListener('pointerdown', hold(true));
      for (const end of ['pointerup', 'pointercancel']) b.addEventListener(end, hold(false));
      this.buttons.set(name, b);
    });
  }
  show(on) { this.box.style.display = on ? '' : 'none'; }
  stick(at) {
    this.knob.style.visibility = at ? 'visible' : 'hidden';
    if (at) { const r = this.root.getBoundingClientRect(); this.knob.style.left = `${at.x - r.left}px`; this.knob.style.top = `${at.y - r.top}px`; }
  }
  remove() { this.box.remove(); }
}

/** Keys for two people at one keyboard, for games that don't choose their own. */
const SHARED = {
  1: { move: { up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'] }, jump: ['Space'], fire: ['KeyF', 'Mouse0'], use: ['KeyE'], pause: ['Escape', 'KeyP'] },
  2: { move: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'] }, jump: ['Enter', 'ShiftRight'], fire: ['Slash'], use: ['Period'] },
};
/** Which keys each person at this device uses: a list, first player first. */
export function keyMaps(config, players) {
  const all = inputsOf(config), own = config?.inputs;
  if (players < 2) return [all];
  return Array.from({ length: players }, (_, i) => config.keys?.[i + 1] || (own ? (i ? {} : own) : SHARED[i + 1] || {}));
}

/** Keyboard, mouse, touch and gamepad, reported as simulation input frames. */
export class Controls {
  /** el is the picture, root the area around it that also takes touches. listens says whether anybody is playing: if not, the keys belong to the page. */
  constructor(el, getFrame, config, { root = el, buttons = [], players = 1, aims = true, listens = () => true } = {}) {
    Object.assign(this, { el, root, getFrame, config, aims, offered: buttons, keys: new Set(), fresh: new Set(), pointer: null, presses: new Map(), slide: null, field: null, line: null, menu: new Chooser(), inMenu: false, size: config?.size || [960, 540], drag: null, pad: null, off: [] });
    this.defs = inputsOf(config);
    this.axis = Object.keys(this.defs).find((d) => isAxis(this.defs[d]));
    this.maps = keyMaps(config, players);
    // Gamepads go to those without keys first.
    this.pads = this.maps.map((m, i) => [Object.keys(m).length ? 1 : 0, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[1]);
    const used = new Set(this.maps.flatMap((m) => Object.values(m)).flatMap((d) => (isAxis(d) ? Object.values(d).flat() : d)));
    this.on(window, 'keydown', (e) => {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.ctrlKey || e.metaKey || !listens()) return;
      const done = e.altKey ? null : this.menu.key(this.getFrame(), e.code, e.repeat);
      if (done || used.has(e.code)) e.preventDefault();
      if (done) { this.follow(done); return; }
      if (!e.repeat) this.down(e.code);
    });
    this.on(window, 'keyup', (e) => this.keys.delete(e.code));
    this.on(window, 'blur', () => this.release());
    this.on(root, 'pointermove', (e) => this.move(e));
    this.on(root, 'pointerdown', (e) => this.touch(e));
    for (const end of ['pointerup', 'pointercancel']) this.on(window, end, (e) => this.lift(e));
    this.on(root, 'click', (e) => {
      const write = this.field; this.field = null;
      if (!write || e.target === this.line?.el) return;
      this.aim(e); if (this.menu.at(this.getFrame(), this.pointer, this.size)?.name === write) this.follow({ write });
    });
    this.on(root, 'contextmenu', (e) => e.preventDefault());
  }
  on(target, name, fn) { target.addEventListener(name, fn); this.off.push(() => target.removeEventListener(name, fn)); }
  /** A tap can start and end between two ticks, so presses are kept until they have been read once. */
  down(code) { this.keys.add(code); this.fresh.add(code); }
  release() { this.letGo(); this.presses.clear(); this.slide = null; this.line?.close(); this.endDrag(); }
  letGo() { this.keys.clear(); this.fresh.clear(); }
  /** Something was pressed or set. The game hears one of them per tick, and of each control only the latest. */
  press(text) { this.presses.set(text.split('=')[0], text); }
  /** Does what came of a key, a click or a gamepad. */
  follow({ press, slide, write }, id) {
    if (press) this.press(press);
    if (slide) this.slide = { name: slide, id };
    if (write && this.line?.open && this.line.name === write) { this.line.close(); return; } // the button of a gamepad that opened it closes it, too
    const f = write && this.getFrame(), u = f && f.ui.find((x) => x.name === write);
    if (u) { this.line?.close(); this.line = new Line(this.root, u, (x) => this.press(writePress(write, x))); this.line.place(f, this.el, this.size[0]); }
  }
  /** Shown a picture, says which control to mark in the next one. */
  look(f) {
    if (this.menu.look(f)) this.letGo(); // whoever ran when a menu came up doesn't run on after it
    this.inMenu = this.menu.front !== '';
    if (this.line?.open) this.line.place(f, this.el, this.size[0]);
    return this.menu.focus;
  }
  aim(e) {
    const r = this.el.getBoundingClientRect();
    this.pointer = [round((e.clientX - r.left) / r.width * 2 - 1, 1000), round(1 - (e.clientY - r.top) / r.height * 2, 1000)];
  }

  touch(e) {
    const finger = e.pointerType === 'touch';
    if ((this.line && e.target === this.line.el) || (!finger && e.target !== this.el)) return;
    if (finger) this.offerPad();
    this.aim(e);
    this.line?.close();
    const done = this.menu.tap(this.getFrame(), this.pointer, this.size, finger), area = this.root.getBoundingClientRect();
    this.field = done?.write; // opened by the click that follows: only then may pages show a keyboard, and nothing takes the focus away again
    if (this.field) return;
    if (done) { if (done.slide) this.catch(e); this.follow(done, e.pointerId); return; }
    if (finger && this.axis && !this.drag && e.clientX < area.left + area.width / 2) {
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, move: [0, 0] };
      this.pad.stick(this.drag);
      return;
    }
    this.down(`Mouse${e.button}`);
  }
  /** A slider stays in hand even when the pointer leaves the picture. */
  catch(e) { try { this.el.setPointerCapture(e.pointerId); } catch (err) { if (err.name !== 'NotFoundError') throw err; } } // that pointer is already gone
  move(e) {
    const d = this.drag, f = this.getFrame();
    if (!d || d.id !== e.pointerId) {
      this.aim(e);
      if (this.slide?.id === e.pointerId) { const press = this.menu.slide(f, this.slide.name, this.pointer[0], this.size); if (press) this.press(press); }
      else if (e.pointerType !== 'touch') this.el.style.cursor = this.menu.hover(f, this.pointer, this.size) ? 'pointer' : '';
      return;
    }
    const x = (e.clientX - d.x) / REACH, y = (d.y - e.clientY) / REACH, len = Math.hypot(x, y), k = len > 1 ? 1 / len : 1;
    d.move = len < DEAD ? [0, 0] : [round(x * k, 100), round(y * k, 100)];
  }
  lift(e) {
    if (this.slide?.id === e.pointerId) this.slide = null;
    if (this.drag && this.drag.id === e.pointerId) this.endDrag(); else this.keys.delete(`Mouse${e.button}`);
  }
  endDrag() { this.drag = null; this.pad?.stick(null); }
  offerPad() {
    if (this.pad) return;
    this.pad = new TouchPad(this.root, (name, on) => (on ? this.down(`Pad:${name}`) : this.keys.delete(`Pad:${name}`)));
    this.pad.offer(this.offered);
  }

  /** Everybody at this device, as one frame. */
  frame() {
    const pads = [...(navigator.getGamepads?.() || [])].filter(Boolean), done = this.menu.pad(this.getFrame(), pads);
    if (done) this.follow(done);
    const parts = this.maps.map((m, i) => this.read(m, pads[this.pads.indexOf(i)], i === 0));
    if (this.pointer && this.aims) parts[0].pointer = this.pointer;
    const [next] = this.presses;
    if (next) { parts[0].ui = next[1]; this.presses.delete(next[0]); } // one click, one frame
    this.fresh.clear();
    return combine([null, ...parts]);
  }
  /** One person's keys and gamepad. Touch belongs to the first. */
  read(keys, pad, touch) {
    const out = {}, held = (k) => this.keys.has(k) || this.fresh.has(k), down = (list) => (list || []).some(held);
    for (const [name, def] of Object.entries(this.defs)) {
      const d = keys[name] || (isAxis(def) ? {} : []);
      if (!isAxis(def)) { if (down(d) || (touch && held(`Pad:${name}`))) out[name] = true; continue; }
      let m = [(down(d.right) ? 1 : 0) - (down(d.left) ? 1 : 0), (down(d.up) ? 1 : 0) - (down(d.down) ? 1 : 0)];
      if (touch && name === this.axis && this.drag) m = this.drag.move;
      else if (name === this.axis && pad && !this.inMenu) m = steer(pad) || m;
      if (m[0] || m[1]) out[name] = m;
    }
    const names = Object.keys(this.defs).filter((n) => !isAxis(this.defs[n]) && n !== PAUSE);
    if (pad) names.forEach((n, i) => { if (pad.buttons[i]?.pressed && !this.menu.busy(i)) out[n] = true; });
    if (pad?.buttons[START]?.pressed && this.defs[PAUSE]) out[PAUSE] = true;
    return out;
  }
  dispose() { this.off.forEach((f) => f()); this.pad?.remove(); this.line?.close(); }
}
/** Where a gamepad steers, with its stick or its cross, or null. */
function steer({ axes: [x = 0, y = 0], buttons }) {
  const on = (way) => (buttons[CROSS[way]]?.pressed ? 1 : 0), cross = [on('right') - on('left'), on('up') - on('down')];
  if (cross[0] || cross[1]) return cross;
  return Math.hypot(x, y) > DEAD ? [round(x, 100), round(-y, 100)] : null;
}
