import test from 'node:test';
import assert from 'node:assert/strict';
import { sim, run, bundle, GROUND, FLAT, near, errorsIn } from './helpers.js';
import { Sim } from '../src/index.js';
import { parsePlan, formatPlan, cleanFrame } from '../src/core/input.js';
import { buildFrame } from '../src/render/frame.js';
import { renderSoft } from '../src/render/soft.js';
import { controlAt, neighbour, nudge, slideTo } from '../src/render/menu.js';
import { checkAll } from '../src/agent/check.js';
import { defaultActions, fuzz } from '../src/agent/explore.js';
import { readPress, writePress } from '../src/core/controls.js';
import { guide } from '../src/agent/guide.js';
import { observe } from '../src/agent/observe.js';
import { humming, levels } from '../src/render/ears.js';

const CAM = { camera: {} };
const MENU = {
  menu: { ui: { kind: 'panel', anchor: 'center', stack: 'column', gap: 10, back: '#223' }, script: 'menu', children: {
    title: { ui: { text: 'Options', font: 30 } },
    volume: { ui: { kind: 'slider', text: 'Music', value: 'saved.loud', step: 0.1 } },
    words: { ui: { kind: 'toggle', text: 'Subtitles', value: 'words' } },
    level: { ui: { kind: 'choice', text: 'Difficulty', value: 'level', options: ['easy', 'hard'] } },
    who: { ui: { kind: 'field', text: 'Your name', value: 'who', max: 8 } },
    go: { ui: { kind: 'button', text: 'Go on' } },
  } },
};
const SCRIPT = { menu: "export const on = { volume(self, w, x) { w.vars.heard = x; }, level(self, w, x) { w.vars.heard = x; }, go(self, w) { w.paused = false; } };" };
const world = (more = {}, opts = {}) => sim({ cam: CAM, ...MENU, ...more }, { scripts: SCRIPT, vars: { words: true, level: 'easy', who: '' }, ...opts });
const said = (s, name, opts) => buildFrame(s.world, opts).ui.find((u) => u.name === name);

test('controls change the value they are tied to and tell scripts', () => {
  const s = world();
  assert.deepEqual(errorsIn(run(s, 'press(menu/volume=0.7) press(menu/words) press(menu/level=hard) press(menu/who=Ann%20B)')), []);
  assert.deepEqual([s.world.saved.loud, s.world.vars.words, s.world.vars.level, s.world.vars.who, s.world.vars.heard], [0.7, false, 'hard', 'Ann B', 'hard']);
  run(s, 'press(menu/words=true) press(menu/level) press(menu/who=)');
  assert.deepEqual([s.world.vars.words, s.world.vars.level, s.world.vars.who], [true, 'easy', '']); // without a value a choice goes on to the next
});
test('values stay within what a control allows', () => {
  const s = world();
  run(s, 'press(menu/volume=7)'); assert.equal(s.world.saved.loud, 1);
  run(s, 'press(menu/volume=0.4444)'); assert.equal(s.world.saved.loud, 0.4);
  run(s, 'press(menu/who=Maximilian)'); assert.equal(s.world.vars.who, 'Maximili');
  assert.match(errorsIn(run(s, 'press(menu/level=mad)')).join(), /"mad".*easy, hard/);
  assert.match(errorsIn(run(s, 'press(menu/volume=loud)')).join(), /needs a number/);
  assert.match(errorsIn(run(s, 'press(menu/volume)')).join(), /press\(menu\/volume=0\.5\)/);
  assert.equal(s.world.vars.level, 'easy');
});
test('a control without a name to write to keeps its value itself', () => {
  const s = sim({ cam: CAM, loud: { ui: { kind: 'toggle', text: 'Loud' } }, size: { ui: { kind: 'slider', min: 2, max: 8, step: 2, value: 4 } } });
  run(s, 'press(loud) press(size=7)');
  assert.deepEqual([s.world.get('loud').ui.value, s.world.get('size').ui.value], [true, 8]);
});
test('in a game for several, everybody has their own value under .you', () => {
  const s = sim({ cam: CAM, speed: { ui: { kind: 'slider', value: 'fast.you' } } }, { config: { players: 2 }, vars: { fast: { 1: 0, 2: 0 } } });
  run(s, 'p2.press(speed=0.5)');
  assert.deepEqual(s.world.vars.fast, { 1: 0, 2: 0.5 }); assert.ok(near(said(s, 'speed', { player: 2 }).fill, 0.5)); assert.equal(said(s, 'speed', { player: 1 }).fill, 0);
});
test('plans with values are written and read back, and nonsense is left out of frames', () => {
  const plan = 'press(menu/who=Ann%20B%2B1) wait:3 press(menu/volume=0.7)', steps = parsePlan(plan);
  assert.equal(formatPlan(steps), plan); assert.deepEqual(cleanFrame(steps[0][0], {}), steps[0][0]);
  assert.deepEqual(cleanFrame({ ui: 'a=%zz' }, {}), {}); assert.deepEqual(cleanFrame({ ui: 'a=b c' }, {}), {}); assert.throws(() => parsePlan('press(a=%zz)'), /%20/);
});

test('a stack lays its children one below the other, as wide as the widest', () => {
  const s = world(), ui = buildFrame(s.world).ui, box = ui.find((u) => u.name === 'menu'), rows = ['title', 'volume', 'words', 'level', 'who', 'go'].map((n) => ui.find((u) => u.name === `menu/${n}`));
  rows.slice(1).forEach((u, i) => assert.ok(near(u.y - rows[i].y - rows[i].h, 10, 0.01), `${u.name} does not follow ${rows[i].name}`));
  for (const u of rows.slice(1)) assert.ok(near(u.w, rows[1].w, 0.01) && near(u.x, rows[1].x, 0.01));
  for (const u of rows) assert.ok(u.x >= box.x && u.x + u.w <= box.x + box.w + 0.01 && u.y >= box.y && u.y + u.h <= box.y + box.h + 0.01, `${u.name} sticks out`);
  assert.ok(near(box.x + box.w / 2, 480) && near(box.y + box.h / 2, 270)); assert.ok(ui.indexOf(box) < ui.indexOf(rows[0]), 'the panel is behind what is on it');
});
test('a row lays them side by side, and stacks can hold stacks', () => {
  const button = (text) => ({ ui: { kind: 'button', text } });
  const s = sim({ cam: CAM, box: { ui: { stack: 'column', anchor: 'bottom-right' }, children: { a: button('A long line'), row: { ui: { stack: 'row', gap: 6 }, children: { yes: button('Yes'), no: button('No') } } } } }), ui = Object.fromEntries(buildFrame(s.world).ui.map((u) => [u.name, u]));
  assert.ok(near(ui['box/row/no'].x - ui['box/row/yes'].x - ui['box/row/yes'].w, 6, 0.01)); assert.ok(near(ui['box/row/no'].y, ui['box/row/yes'].y)); assert.ok(ui['box/row/yes'].y > ui['box/a'].y + ui['box/a'].h);
  assert.ok(ui['box/a'].x + ui['box/a'].w <= 960 - 16 + 0.01);
});
test('a hidden stack hides what is in it, and nothing in it can be pressed', () => {
  const s = world(); s.world.get('menu').ui.visible = false;
  assert.deepEqual(buildFrame(s.world).ui, []);
  run(s, 'press(menu/words)'); assert.equal(s.world.vars.words, true);
});

test('while a game is paused nothing moves, time stands still, and the menu still works', () => {
  const s = world({ GROUND, ball: { mesh: 'sphere', body: {}, pos: [0, 9, 0] }, clock: { script: 'clock' } }, { scripts: { ...SCRIPT, clock: "export function start(self, w) { w.after(0.5, 'ring'); }\nexport function update(self, w) { w.vars.updates = (w.vars.updates || 0) + 1; }\nexport function paused(self, w) { w.vars.held = (w.vars.held || 0) + 1; }\nexport const on = { ring(self, w) { w.vars.rang = w.time; } };" } });
  run(s, 20); s.world.api.paused = true;
  const y = s.world.get('ball').pos[1], t = s.world.time;
  run(s, 60);
  assert.deepEqual([s.world.get('ball').pos[1], s.world.time, s.world.vars.rang, s.world.vars.updates, s.world.vars.held, s.tick], [y, t, undefined, 20, 60, 80]);
  run(s, 'press(menu/volume=0.3) press(menu/go)');
  assert.deepEqual([s.world.saved.loud, s.world.paused], [0.3, false]);
  run(s, 12);
  assert.ok(near(s.world.vars.rang, 0.5, 0.03), `${s.world.vars.rang}`); assert.ok(s.world.get('ball').pos[1] < y);
});
test('a pause rewinds exactly, and a paused run ends like one that was not', () => {
  const make = () => world({ GROUND, ball: { mesh: 'sphere', body: { bounce: 0.6 }, pos: [0, 5, 0] }, lamp: { mesh: 'box', pos: [3, 1, 0], mover: { path: [[3, 1, 0], [3, 3, 0]], speed: 1 }, trail: {}, particles: {} } });
  const a = make(), b = make();
  run(a, 100); run(b, 40); b.world.api.paused = true; run(b, 33); const middle = b.snapshot(); b.world.api.paused = false; run(b, 60);
  for (const n of ['ball', 'lamp']) assert.deepEqual(b.world.get(n).pos, a.world.get(n).pos); assert.ok(near(a.world.time, b.world.time, 1e-9));
  const end = b.world.hash(); b.restore(middle); assert.equal(b.world.paused, true); b.world.api.paused = false; run(b, 60); assert.equal(b.world.hash(), end);
});
test('a paused game can go to another scene', () => {
  const b = bundle({ cam: CAM, quit: { ui: { kind: 'button', text: 'Quit' }, script: 'q' } }, { scripts: { q: "export function start(self, w) { w.paused = true; }\nexport const on = { quit(self, w) { w.load('title'); } };" } });
  const s = new Sim({ bundle: { ...b, scenes: { ...b.scenes, title: { entities: { cam: CAM } } } } });
  run(s, 'wait:5 press(quit) wait:2');
  assert.deepEqual([s.world.scene, s.world.paused], ['title', false]);
});

test('options can be numbers, or have a name of their own to show', () => {
  const s = sim({ cam: CAM, n: { ui: { kind: 'choice', value: 'n', options: [1, 2, 4] } }, l: { ui: { kind: 'choice', value: 'saved.language', options: { en: 'English', de: 'Deutsch' } } } }, { vars: { n: 2 } });
  run(s, 'press(n) press(l=de)'); assert.deepEqual([s.world.vars.n, s.world.saved.language], [4, 'de']); assert.match(said(s, 'l').text.map((x) => x.s).join('|'), /Deutsch/);
  assert.match(errorsIn(run(s, 'press(l=Deutsch)')).join(), /en, de/);
  const wrong = (options) => checkAll(bundle({ cam: CAM, box: { mesh: 'box' }, c: { ui: { kind: 'choice', options } } }), { tests: false }).errors.map((e) => e.msg).join();
  assert.match(wrong('easy'), /options/); assert.match(wrong([['a']]), /options/); assert.match(wrong({}), /options/); assert.equal(wrong({ a: 'A' }), '');
});
test('how loud the game is belongs to the person who plays: w.saved.volume and w.saved.music, full until somebody turns them down', () => {
  const s = sim({ cam: CAM, v: { ui: { kind: 'slider', value: 'saved.volume' } } }); assert.deepEqual([said(s, 'v').set, levels(s.world)], [1, { all: 1, music: 1 }]);
  run(s, 'press(v=0.25)'); s.world.saved.music = 0; assert.deepEqual(levels(s.world), { all: 0.25, music: 0 }); s.world.saved.volume = 'loud'; s.world.saved.music = 7; assert.deepEqual(levels(s.world), { all: 1, music: 1 });
});
test('in a pause the music plays on, but sounds in the world stop', () => {
  const s = sim({ cam: CAM, band: { sound: { play: 'tune' } }, mill: { sound: { play: 'hum', range: 20 } } }, { sounds: { tune: { loop: true, notes: 'c4' }, hum: { loop: true, wave: 'sine' } } });
  assert.equal(humming(s.world).size, 2); s.world.paused = true; assert.deepEqual([...humming(s.world).values()].map((x) => x.sound), ['tune']);
});
test('looking for a way to win never pauses, but looking for mistakes does', () => {
  const s = sim({ cam: CAM, hero: { mesh: 'box', script: 'p' } }, { scripts: { p: "export function update(self, w) { if (w.pressed('pause')) w.paused = true; if (w.pressed('use')) w.log(1); }\nexport function paused(self, w) { w.gone.there = 1; }" } });
  assert.ok(defaultActions(s).includes('use')); assert.ok(!defaultActions(s).some((a) => a.includes('pause'))); assert.match(fuzz(s.bundle, { ticks: 1200 }).errors.map((e) => e.text).join(), /gone|undefined/);
});

test('arrows find the neighbour in their direction', () => {
  const ui = buildFrame(world().world).ui, go = (from, dir) => neighbour(ui, from, dir)?.name;
  assert.equal(go(null, 'down'), 'menu/volume'); assert.equal(go('menu/volume', 'down'), 'menu/words'); assert.equal(go('menu/go', 'down'), 'menu/volume'); assert.equal(go('menu/volume', 'up'), 'menu/go');
  assert.equal(go('gone', 'down'), 'menu/volume'); assert.equal(neighbour([], null, 'down'), null);
});
test('left and right change what has a value, by one step', () => {
  const s = world(), press = (name, dir) => nudge(said(s, name), dir);
  assert.equal(press('menu/volume', 'right'), 'menu/volume=0.1'); assert.equal(press('menu/volume', 'left'), null); // already the least
  assert.equal(press('menu/words', 'right'), null); assert.equal(press('menu/words', 'left'), 'menu/words=false'); assert.equal(press('menu/level', 'right'), 'menu/level=hard'); assert.equal(press('menu/level', 'left'), 'menu/level=hard'); assert.equal(press('menu/go', 'right'), null);
});
test('a pointer finds controls and sets a slider to where it is', () => {
  const s = world(), f = buildFrame(s.world), u = said(s, 'menu/volume'), at = (x, y) => controlAt(f, x / 960 * 2 - 1, 1 - y / 540 * 2, [960, 540]);
  assert.equal(at(u.x + 5, u.y + 5).name, 'menu/volume'); assert.equal(at(3, 3), null); assert.equal(at(said(s, 'menu/title').x + 2, said(s, 'menu/title').y + 2), null);
  assert.equal(slideTo(u, u.track.x + u.track.w * 0.52), 'menu/volume=0.5'); assert.equal(slideTo(u, 0), 'menu/volume=0'); assert.equal(slideTo(u, 959), 'menu/volume=1');
});
test('the picture shows what a control is set to and which one has the focus', () => {
  const s = world({}, { settings: { sky: '#000000', ...FLAT } }), pic = (opts) => Buffer.from(renderSoft(s.bundle, buildFrame(s.world, { size: [960, 540], ...opts }), { width: 480, height: 270 }).data).toString('base64');
  const before = pic(); run(s, 'press(menu/volume=1)'); const loud = pic(); run(s, 'press(menu/words)'); const quiet = pic(), focused = pic({ focus: 'menu/go' });
  assert.equal(new Set([before, loud, quiet, focused]).size, 4);
  run(s, 'press(menu/who=Ann)'); assert.match(said(s, 'menu/who').text.map((l) => l.s).join('|'), /Ann/); assert.match(said(s, 'menu/level').text.map((l) => l.s).join('|'), /Difficulty.*easy/);
});

test('check plays with the controls too, and explains mistakes in them', () => {
  const broken = bundle({ cam: CAM, box: { mesh: 'box' }, ...MENU }, { scripts: { menu: "export const on = { volume(self, w, x) { if (x > 0.5) w.nothing.here = 1; } };" }, vars: { words: true, level: 'easy', who: '' } });
  assert.match(fuzz(broken, { ticks: 1500 }).errors.map((e) => e.text).join(), /nothing|undefined/);
  const wrong = (ui) => checkAll(bundle({ cam: CAM, box: { mesh: 'box' }, c: { ui } }), { tests: false });
  assert.match(wrong({ kind: 'choice', text: 'x' }).errors.map((e) => e.msg).join(), /options/); assert.match(wrong({ kind: 'slider', min: 3, max: 1 }).errors.map((e) => e.msg).join(), /min/);
  assert.deepEqual(wrong({ kind: 'slider', text: 'x' }).errors, []);
});
test('an agent reads what can be pressed, and what each control takes', () => {
  const s = world(), text = observe(s);
  for (const part of ['press(menu/volume=0) 0 to 1', 'press(menu/words=true)', 'press(menu/level=easy) of easy, hard', 'press(menu/who=) up to 8 letters', 'press(menu/go)']) assert.ok(text.includes(part), `${part} in ${text}`);
  s.world.get('menu').ui.visible = false; assert.ok(!observe(s).includes('can press'));
});
test('the menu of the guide works as it is written there', () => {
  const text = guide('menus'), [, def] = /"menu": (\{"script"[\s\S]*?\}\}\}\})/.exec(text), code = /scripts\/pause\.js {2}([\s\S]*?)\n {2}The action/.exec(text)[1], b = bundle({ cam: CAM, box: { mesh: 'box' }, menu: JSON.parse(def) }, { scripts: { pause: code }, vars: { hints: true, level: 'easy' } });
  assert.deepEqual(checkAll(b, { tests: false }).errors, []);
  const s = new Sim({ bundle: b }); assert.deepEqual(errorsIn(run(s, 'wait:5 pause press(menu/level=hard) press(menu/hints)')), []); assert.deepEqual([s.world.paused, s.world.vars.level, s.world.vars.hints], [true, 'hard', false]);
  run(s, 'press(menu/resume) wait:2'); assert.equal(s.world.paused, false);
});

const items = (s) => buildFrame(s.world).ui, press = (s, ui) => s.step({ ui });
test('long names and texts in any script fit into a press', () => {
  const s = sim({ who: { ui: { kind: 'field', value: 'who', max: 200 } } }, { vars: { who: '' } });
  for (const letter of ['a', 'я', '漢', '😀']) { press(s, writePress('who', letter.repeat(200))); assert.equal(s.world.vars.who, letter.repeat(200)); }
  assert.ok(readPress(`${'a_long_name_'.repeat(9)}/${'another_'.repeat(8)}=1`));
});
test('half a letter, left over from cutting a text, breaks nothing', () => {
  const s = sim({ cam: { camera: {} }, who: { ui: { kind: 'field', value: 'who' } } }, { vars: { who: 'Ann 😀'.slice(0, 5) } });
  assert.match(observe(s), /press\(who=Ann%20%EF%BF%BD\)/);
});
test('a field for one letter takes one', () => {
  const s = sim({ who: { ui: { kind: 'field', value: 'who', max: 1 } }, bar: { ui: { kind: 'bar', value: 0.5 } }, loud: { ui: { kind: 'slider', value: 'loud' } } }, { vars: { who: '', loud: 0 } });
  press(s, 'who=ABC'); press(s, 'loud=7'); assert.deepEqual([s.world.vars.who, s.world.vars.loud], ['A', 1]); assert.equal(items(s).find((u) => u.name === 'bar').fill, 0.5, 'and a bar is still full at 1');
  assert.throws(() => sim({ who: { ui: { kind: 'field', max: 500 } } }), /a field takes 1 to 200 letters, not 500/);
  assert.throws(() => sim({ who: { ui: { kind: 'choice', options: ['x'.repeat(201)] } } }), /an option has at most 200 letters/);
});
const within = (a, b, what) => assert.ok(a.x >= b.x - 0.01 && a.y >= b.y - 0.01 && a.x + a.w <= b.x + b.w + 0.01 && a.y + a.h <= b.y + b.h + 0.01, `${what}: ${JSON.stringify([a, b].map(({ x, y, w, h }) => [x, y, w, h]))}`);
test('a control stays inside its box, however narrow, with its text above it', () => {
  for (const kind of ['slider', 'toggle', 'choice', 'field']) for (const size of [[150, 0], [60, 0], [20, 0]]) for (const text of ['Music volume', '']) {
    const [u] = items(sim({ a: { ui: { kind, text, size, options: ['on', 'off'] } } })); within(u.grip, u, `${kind} ${size} "${text}"`);
    if (u.track) assert.ok(u.track.w >= 0); for (const s of u.shapes) assert.ok(s.w >= 0 && s.h >= 0 && s.r >= 0);
    if (text && size[0] > 60) assert.ok(Math.max(...u.text.filter((l) => /[MV]/i.test(l.s)).map((l) => l.y + u.font)) <= u.grip.y + 1, `${kind}: the text is above`);
  }
});
test('a row in a column of fixed width breaks its long texts', () => {
  const text = 'Everything that was found on the way here, listed one after the other', row = { ui: { stack: 'row' }, children: { say: { ui: { text } }, ok: { ui: { kind: 'button', text: 'OK' } } } };
  const all = items(sim({ box: { ui: { kind: 'panel', stack: 'column', size: [300, 0] }, children: { row } } })), of = (n) => all.find((u) => u.name === n);
  within(of('box/row/say'), of('box'), 'text'); within(of('box/row/ok'), of('box'), 'button'); assert.ok(of('box/row/say').text.length > 2); assert.equal(of('box/row/ok').text.length, 1);
});
test('a tiny switch can still be drawn', () => {
  const [u] = items(sim({ a: { ui: { kind: 'toggle', text: 'x', font: 4 } } })); for (const s of u.shapes) assert.ok(s.w >= 0 && s.r >= 0, JSON.stringify(s));
});

