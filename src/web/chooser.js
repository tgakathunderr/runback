import { choosable, controlAt, neighbour, nudge, slideTo } from '../render/menu.js';

const KEYS = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  Enter: 'ok', NumpadEnter: 'ok', Space: 'ok',
};
/** The cross of a gamepad: buttons 12 to 15 of the standard layout. */
export const CROSS = { up: 12, down: 13, left: 14, right: 15 };
/** How far a stick has to lean to count, after how many ticks a held direction repeats, and how often then. */
const LEAN = 0.6, WAIT = 24, EVERY = 6;

/**
 * What keys, gamepads and pointers do to the interface. Which control is chosen is known only to this screen; the game hears of what is pressed.
 * Results: null if this was not for the interface, else {press: what the game should hear}, {write: name of a field}, {slide: name of a slider, press} or {}.
 */
export class Chooser {
  constructor() { this.focus = null; this.front = ''; this.touched = false; this.turn = { way: null, ticks: 0 }; this.held = this.mine = false; }
  /** Looks at a new picture: what is chosen stays, unless it is gone or another menu came to the front. Says whether a menu just came up. */
  look(f) {
    const list = f ? choosable(f) : [], front = list[0]?.name ?? '', fresh = front !== this.front;
    this.front = front;
    if (!list.some((u) => u.name === this.focus) && !f?.ui.some((u) => u.name === this.focus && u.name === this.over)) this.focus = null;
    if (!this.focus && !this.touched) this.focus = list[0]?.name ?? null;
    return fresh && !!front;
  }
  key(f, code, again = false) {
    const what = KEYS[code];
    if (!what || !f || !choosable(f).length) return null;
    return what === 'ok' && again ? {} : this.act(f, what);
  }
  /** One tick of all gamepads: a direction that is held goes on step by step, a button counts once. */
  pad(f, pads) {
    const way = pads.map(leaning).find(Boolean) || null, ok = pads.some((p) => p.buttons[0]?.pressed), first = ok && !this.held, open = !!f && choosable(f).length > 0;
    this.turn = way === this.turn.way ? { way, ticks: this.turn.ticks + 1 } : { way, ticks: 0 };
    this.held = ok; this.mine = ok && (open || this.mine);
    if (!open) return null;
    const { ticks } = this.turn, step = way && (ticks === 0 || (ticks >= WAIT && (ticks - WAIT) % EVERY === 0));
    return first ? this.act(f, 'ok') : step ? this.act(f, way) : null;
  }
  /** Whether a button of a gamepad still belongs to the menu it was pressed in, so that leaving one doesn't make the hero jump. */
  busy(button) { return button === 0 && this.mine; }
  act(f, what) {
    const list = choosable(f), now = list.find((u) => u.name === this.focus);
    this.touched = false;
    if (what === 'ok') return !now || now.kind === 'slider' ? {} : now.kind === 'field' ? { write: now.name } : { press: now.name };
    const sideways = now && (what === 'left' || what === 'right') && ['slider', 'toggle', 'choice'].includes(now.kind);
    if (sideways) { const press = nudge(now, what); return press ? { press } : {}; }
    this.focus = neighbour(list, this.focus, what)?.name ?? this.focus;
    return {};
  }
  /** What can be pressed at a point of the picture, in -1..1, or null. */
  at(f, [x, y], size) { return f ? controlAt(f, x, y, size) : null; }
  /** The mouse is at a point of the picture: what is there is chosen. Returns it. */
  hover(f, point, size) {
    const u = this.at(f, point, size);
    this.over = u ? u.name : null;
    if (u) { this.focus = u.name; this.touched = false; }
    return u;
  }
  /** Something was clicked or, with a finger, tapped. */
  tap(f, [x, y], size, finger) {
    const u = this.at(f, [x, y], size);
    if (finger) { this.touched = true; this.focus = null; }
    if (!u) return null;
    if (!finger) this.focus = u.name;
    if (u.kind === 'slider') return { slide: u.name, press: this.slide(f, u.name, x, size) };
    if (u.kind === 'field') return { write: u.name };
    if (u.kind !== 'choice') return { press: u.name };
    const px = (x + 1) / 2 * size[0], press = nudge(u, px >= u.grip.x && px < u.grip.x + u.grip.w / 2 ? 'left' : 'right');
    return press ? { press } : {};
  }
  /** What a slider is set to while the pointer pulls it to x, or null once it is gone. */
  slide(f, name, x, [W]) {
    const u = f?.ui.find((i) => i.name === name && i.track);
    return u ? slideTo(u, (x + 1) / 2 * W) : null;
  }
}
/** The direction someone holds on a gamepad, or undefined. */
function leaning({ axes: [x = 0, y = 0], buttons }) {
  const cross = Object.keys(CROSS).find((k) => buttons[CROSS[k]]?.pressed);
  if (cross || Math.max(Math.abs(x), Math.abs(y)) < LEAN) return cross;
  return Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down';
}
