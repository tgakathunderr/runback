import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, fakePage, pointAt } from './helpers.js';
import { buildFrame } from '../src/render/frame.js';
import { choosable, controlAt } from '../src/render/menu.js';
import { Chooser } from '../src/web/chooser.js';
import { Controls } from '../src/web/controls.js';

const PARTS = {
  volume: { ui: { kind: 'slider', text: 'Music', value: 'saved.loud', step: 0.1 } }, words: { ui: { kind: 'toggle', text: 'Subtitles', value: 'words' } },
  level: { ui: { kind: 'choice', text: 'Difficulty', value: 'level', options: ['easy', 'normal', 'hard'] } }, who: { ui: { kind: 'field', text: 'Your name', value: 'who', max: 8 } }, go: { ui: { kind: 'button', text: 'Go on' } },
};
const menu = (more = {}) => ({ ui: { kind: 'panel', anchor: 'center', stack: 'column', back: '#223', menu: true, ...more }, children: PARTS });
/** A menu, or whatever is given, and its picture as it is now. */
function open(entities = { menu: menu() }) {
  const s = sim({ cam: { camera: {} }, ...entities }, { vars: { words: true, level: 'easy', who: 'Bo' } });
  return { s, frame: () => buildFrame(s.world), item: (name) => buildFrame(s.world).ui.find((u) => u.name === name) };
}
const PAUSE = { move: { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'] }, jump: ['Space'], pause: ['Escape'] };
/** The controls of a page of 960 x 540 pixels showing this game. */
function controls(t, g, config = { inputs: PAUSE }) {
  const page = fakePage(t); for (const x of [page.el, page.root]) x.getBoundingClientRect = () => ({ left: 0, top: 0, width: 960, height: 540 });
  const c = new Controls(page.el, g.frame, config, { root: page.root });
  /** One tick: the menu sees the picture, and the game gets what was pressed. */
  const tick = () => { c.look(g.frame()); const f = c.frame(); g.s.step(f); return f; };
  tick();
  return { ...page, c, tick, point: (type, x, y, more) => page.root.on[type](pointAt(x, y, { target: page.el, ...more })) };
}
const middle = (u) => [u.x + u.w / 2, u.y + u.h / 2];

test('a menu begins with its first control chosen, and arrows go on from there', () => {
  const { frame } = open(), c = new Chooser(); c.look(frame()); assert.equal(c.focus, 'menu/volume');
  assert.deepEqual(c.key(frame(), 'ArrowDown'), {}); assert.equal(c.focus, 'menu/words'); c.key(frame(), 'KeyS'); assert.equal(c.focus, 'menu/level');
  c.key(frame(), 'ArrowUp'); assert.equal(c.focus, 'menu/words');
});
test('left and right change a value; Enter and Space press', () => {
  const { frame } = open(), c = new Chooser(), at = (name, code) => { c.focus = `menu/${name}`; return c.key(frame(), code); };
  assert.deepEqual(at('volume', 'ArrowRight'), { press: 'menu/volume=0.1' }); assert.deepEqual(at('volume', 'ArrowLeft'), {}); assert.deepEqual(at('volume', 'Enter'), {});
  assert.deepEqual(at('words', 'Space'), { press: 'menu/words' }); assert.deepEqual(at('level', 'Enter'), { press: 'menu/level' }); assert.deepEqual(at('go', 'Enter'), { press: 'menu/go' }); assert.deepEqual(at('who', 'Enter'), { write: 'menu/who' });
});
test('a key that is held repeats steps but never presses', () => {
  const { frame } = open(), c = new Chooser(); c.focus = 'menu/volume';
  assert.deepEqual(c.key(frame(), 'ArrowRight', true), { press: 'menu/volume=0.1' }); c.focus = 'menu/go'; assert.deepEqual(c.key(frame(), 'Enter', true), {});
});
test('without a menu, and for other keys, the game keeps the keys', () => {
  const plain = open({ go: { ui: { kind: 'button', text: 'Go' } } }), c = new Chooser(); c.look(plain.frame());
  assert.deepEqual([c.focus, c.key(plain.frame(), 'ArrowDown'), c.key(null, 'ArrowDown'), c.key(open().frame(), 'Escape')], [null, null, null, null]);
  plain.s.world.paused = true; c.look(plain.frame()); assert.equal(c.focus, 'go'); assert.deepEqual(c.key(plain.frame(), 'Enter'), { press: 'go' });
});
test('the menu in front is the one that keys are for', () => {
  const c = new Chooser(), { frame, s } = open({ menu: menu(), ask: { ui: { kind: 'panel', stack: 'row', menu: true, order: 5, visible: false }, children: { yes: { ui: { kind: 'button', text: 'Yes' } }, no: { ui: { kind: 'button', text: 'No' } } } } });
  c.look(frame()); s.world.get('ask').ui.visible = true; c.look(frame()); assert.equal(c.focus, 'ask/yes'); c.key(frame(), 'ArrowRight'); assert.equal(c.focus, 'ask/no');
  s.world.get('ask').ui.visible = false; c.look(frame()); assert.equal(c.focus, 'menu/volume');
});
test('a gamepad moves once, then again and again while it is held, and presses once', () => {
  const { frame } = open(), c = new Chooser(), pad = ({ x = 0, y = 0, on = [] } = {}) => ({ axes: [x, y], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: on.includes(i) })) }), turn = (p) => { const r = c.pad(frame(), [pad(p)]); return r ? [c.focus, r] : null; };
  c.look(frame()); assert.deepEqual(turn({ y: 1 }), ['menu/words', {}]); for (let i = 0; i < 20; i++) assert.equal(turn({ y: 1 }), null);
  let moved = 0; for (let i = 0; i < 30; i++) if (turn({ y: 1 })) moved++;
  assert.ok(moved >= 3 && moved <= 6, `${moved} times`);
  turn(); c.focus = 'menu/go'; assert.deepEqual(turn({ on: [0] }), ['menu/go', { press: 'menu/go' }]); assert.equal(turn({ on: [0] }), null); assert.equal(c.busy(0), true); turn(); assert.equal(c.busy(0), false);
  assert.deepEqual(turn({ on: [13] }), ['menu/volume', {}]); // the cross, from the last to the first
});

test('keys that work the menu do not reach the game, others do', (t) => {
  const g = open(), { key, tick } = controls(t, g);
  key('ArrowDown'); key('Enter'); assert.deepEqual(tick(), { ui: 'menu/words' }); assert.equal(g.s.world.vars.words, false);
  key('Escape'); assert.deepEqual(tick(), { pause: true });
});
test('keys held when a menu comes up let go, and what closes a menu does not make the hero jump', (t) => {
  const g = open({ menu: menu({ visible: false }) }), { key, tick } = controls(t, g), show = (on) => { g.s.world.get('menu').ui.visible = on; };
  key('ArrowRight'); assert.deepEqual(tick(), { move: [1, 0] }); show(true); assert.deepEqual(tick(), {});
  const pad = { axes: [0, 0], buttons: [{ pressed: true }] }; t.after(() => { delete navigator.getGamepads; }); navigator.getGamepads = () => [pad];
  assert.equal(tick().jump, undefined); show(false); assert.equal(tick().jump, undefined); pad.buttons[0].pressed = false; tick(); pad.buttons[0].pressed = true; assert.equal(tick().jump, true);
});
test('a slider follows the pointer until it is let go', (t) => {
  const g = open(), { win, tick, point } = controls(t, g), u = g.item('menu/volume'), at = (k) => u.track.x + u.track.w * k, y = middle(u)[1];
  point('pointerdown', at(0.5), y); assert.equal(tick().ui, 'menu/volume=0.5'); point('pointermove', at(0.6), y); point('pointermove', at(0.82), y + 200); assert.equal(tick().ui, 'menu/volume=0.8');
  point('pointermove', at(3), y); assert.equal(tick().ui, 'menu/volume=1'); win.on.pointerup(pointAt(at(3), y)); point('pointermove', at(0.2), y); assert.equal(tick().ui, undefined); assert.equal(g.s.world.saved.loud, 1);
});
test('a tap switches, goes on to the next option, or back on the left arrow', (t) => {
  const g = open(), { tick, point } = controls(t, g), tap = (name, x) => { const u = g.item(name); point('pointerdown', x ? x(u.grip) : middle(u)[0], middle(u)[1]); return tick().ui; };
  assert.equal(tap('menu/words'), 'menu/words'); assert.equal(tap('menu/level', (r) => r.x + r.w - 4), 'menu/level=normal'); assert.equal(tap('menu/level', (r) => r.x + 4), 'menu/level=easy'); assert.equal(tap('menu/go'), 'menu/go');
});
test('what is under the mouse is chosen, but a finger chooses nothing', (t) => {
  const g = open(), { c, el, point } = controls(t, g), go = middle(g.item('menu/go')), words = middle(g.item('menu/words'));
  point('pointermove', ...go); assert.deepEqual([c.look(g.frame()), el.style.cursor], ['menu/go', 'pointer']); point('pointermove', 3, 3); assert.deepEqual([c.look(g.frame()), el.style.cursor], ['menu/go', '']);
  point('pointerdown', ...words, { pointerType: 'touch' }); assert.equal(c.look(g.frame()), null);
});
test('a field is written in with a real line of text, which says every change', (t) => {
  const g = open(), { root, tick, point } = controls(t, g), line = () => root.kids.at(-1), type = (x) => { line().value = x; line().on.input({}); };
  point('pointerdown', ...middle(g.item('menu/who'))); point('click', ...middle(g.item('menu/who'))); assert.deepEqual([line().value, line().attrs['aria-label']], ['Bo', 'Your name']);
  type('Ann'); type('Ann B'); assert.equal(tick().ui, 'menu/who=Ann%20B'); assert.equal(g.s.world.vars.who, 'Ann B');
  line().on.keydown({ code: 'Enter', key: 'Enter', preventDefault() {}, stopPropagation() {} }); assert.equal(line().gone, true);
});
test('the line of a field goes away with the field', (t) => {
  const g = open(), { root, tick, point } = controls(t, g); point('pointerdown', ...middle(g.item('menu/who'))); point('click', ...middle(g.item('menu/who')));
  g.s.world.get('menu').ui.visible = false; tick(); tick(); assert.equal(root.kids.at(-1).gone, true);
});
test('two controls changed in one tick are both heard', (t) => {
  const g = open(), { c, tick } = controls(t, g); c.press('menu/volume=0.3'); c.press('menu/volume=0.4'); c.press('menu/words');
  assert.deepEqual([tick().ui, tick().ui, tick().ui], ['menu/volume=0.4', 'menu/words', undefined]);
});
test('the start button of a gamepad pauses', (t) => {
  const g = open({ hero: {} }), { tick } = controls(t, g); t.after(() => { delete navigator.getGamepads; });
  const on = (...list) => { navigator.getGamepads = () => [{ axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: list.includes(i) })) }]; };
  on(9); assert.deepEqual(tick(), { pause: true }); on(0); assert.deepEqual(tick(), { jump: true }); on(15); assert.deepEqual(tick(), { move: [1, 0] });
});
const pad = (...list) => [{ axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: list.includes(i) })) }];
test('a button held down while a menu comes up presses nothing in it', () => {
  const g = open({ menu: menu({ visible: false }) }), c = new Chooser(), see = () => { const f = g.frame(); c.look(f); return f; };
  assert.equal(c.pad(see(), pad(0)), null); g.s.world.get('menu').ui.visible = true; c.focus = null;
  see(); c.focus = 'menu/go'; assert.equal(c.pad(g.frame(), pad(0)), null, 'still held from before');
  c.pad(g.frame(), pad()); assert.deepEqual(c.pad(g.frame(), pad(0)), { press: 'menu/go' });
});
test('things put into a menu by a script or with "parent" are chosen like the others', () => {
  const g = open({ menu: menu({ visible: true }), extra: { parent: 'menu', ui: { kind: 'button', text: 'Extra' } } });
  g.s.world.spawn({ ui: { kind: 'button', text: 'Late' } }, undefined, g.s.world.get('menu'));
  const names = choosable(g.frame()).map((u) => u.name); assert.equal(names.length, 7); assert.ok(names.includes('extra'), names.join());
});
test('a menu covers the buttons that lie behind it', () => {
  const g = open({ hud: { ui: { kind: 'button', text: 'Shop', anchor: 'center', size: [900, 500], order: -1 } }, menu: menu({ size: [600, 400] }) }), at = (x, y) => controlAt(g.frame(), x / 480 - 1, 1 - y / 270, [960, 540])?.name;
  assert.equal(at(190, 80), undefined, 'on the edge of the menu'); assert.equal(at(100, 100), 'hud'); assert.equal(at(...middle(g.item('menu/go'))), 'menu/go');
});
test('letters that count twice in a page count once in a field', (t) => {
  const g = open(), { root, tick, point } = controls(t, g), at = middle(g.item('menu/who')), line = () => root.kids.at(-1);
  point('pointerdown', ...at); point('click', ...at); line().value = '😀'.repeat(10); line().on.input({ isComposing: true }); assert.equal(tick().ui, undefined, 'nothing while a word is being put together');
  line().on.compositionend({}); assert.equal([...line().value].length, 8); tick(); assert.equal(g.s.world.vars.who, '😀'.repeat(8));
});
test('the button of a gamepad that opened a field closes it again', (t) => {
  const g = open(), { root, c, tick } = controls(t, g); t.after(() => { delete navigator.getGamepads; });
  const on = (...list) => { navigator.getGamepads = () => pad(...list); }; c.menu.focus = 'menu/who';
  on(0); tick(); const line = root.kids.at(-1); assert.equal(line.value, 'Bo'); assert.ok(!line.gone); on(); tick(); on(0); tick(); assert.equal(line.gone, true); assert.equal(root.kids.at(-1), line, 'and no new one');
});
test('a field opens only when the click ends on it', (t) => {
  const g = open(), { root, point } = controls(t, g); point('pointerdown', ...middle(g.item('menu/who'))); point('click', ...middle(g.item('menu/go'))); assert.equal(root.kids, undefined);
});
