import { PRESSABLE, snap, writePress } from '../core/controls.js';

/** What people do with the interface, going by the picture as it was laid out: finding a control, going on to the next one, changing it. */

const WAYS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
/** Something counts as in a direction from this many pixels on, and if it is no further aside than WIDE times that. Going aside costs ASIDE times as much. */
const NEAR = 1, WIDE = 2, ASIDE = 2;
/** A slider without steps goes this many of them from end to end. */
const TICKS = 20;
const canPress = (u) => PRESSABLE.includes(u.kind);

/** What can be pressed under a point given in -1..1 screen coordinates, or null. What has a background covers what lies behind it. */
export function controlAt(f, x, y, [W, H]) {
  const px = (x + 1) / 2 * W, py = (1 - y) / 2 * H;
  const u = f.ui.findLast((x) => (canPress(x) || x.back || x.menu) && px >= x.x && px <= x.x + x.w && py >= x.y && py <= x.y + x.h);
  return u && canPress(u) ? u : null;
}
/** What keys and gamepads choose from: the menu in front, or everything there is in a paused game. Empty while they play the game. */
export function choosable(f) {
  const front = f.ui.findLast((u) => u.menu);
  return front ? f.ui.filter((u) => canPress(u) && u.within?.includes(front.id)) : f.paused ? f.ui.filter(canPress) : [];
}
const least = (list, cost) => list.reduce((best, x) => (best && cost(best) <= cost(x) ? best : x), null);
/** What lies up, down, left or right of the thing with this name; after the last one it goes on at the other end. The first one if nothing has this name, null if there is nothing. */
export function neighbour(ui, from, way) {
  const all = ui.filter(canPress), now = all.find((u) => u.name === from), middle = (u) => [u.x + u.w / 2, u.y + u.h / 2];
  if (!now) return all[0] || null;
  const [dx, dy] = WAYS[way], [x, y] = middle(now), cost = (o) => o.far + o.off * ASIDE;
  const others = all.filter((u) => u !== now).map((u) => { const [a, b] = middle(u); return { u, far: (a - x) * dx + (b - y) * dy, off: Math.abs((a - x) * dy) + Math.abs((b - y) * dx) }; }).filter((o) => o.off <= Math.abs(o.far) * WIDE);
  return (least(others.filter((o) => o.far > NEAR), cost) || least(others.filter((o) => o.far < -NEAR), cost))?.u || null;
}
/** The press that changes a control by one step to the left or right, or null if that changes nothing. */
export function nudge(u, way) {
  const by = { left: -1, right: 1 }[way], n = u.options?.length;
  if (!by) return null;
  const to = u.kind === 'slider' ? snap(u.set + by * (u.step || (u.max - u.min) / TICKS), u.min, u.max, u.step) : u.kind === 'toggle' ? by > 0 : u.kind === 'choice' ? u.options[(u.options.indexOf(u.set) + by + n) % n] : u.set;
  return to === u.set ? null : writePress(u.name, to);
}
/** The press that brings a slider's knob to a place on the picture. */
export const slideTo = ({ name, track, min, max, step }, x) => writePress(name, snap(min + Math.max(0, Math.min(1, (x - track.x) / track.w)) * (max - min), min, max, step));
