import { mat4 } from '../core/math.js';
import { CONTROLS, PRESSABLE, letters, lookUp, numberAt, optionNames, optionsOf, reach, setting, shown, stacked, topOf } from '../core/controls.js';
import { entityBounds } from './camera.js';
import { rgb } from './look.js';
import { ADVANCE, cells, speak, wrap } from './text.js';

/** Height of a line, and room around the text of buttons, controls, filled stacks and other things with a background, as multiples of the text's height. */
const LINE = 1.25, PAD = { button: 0.6, control: 0.5, stack: 0.8, back: 0.35 };
/** Room between a text and its control, and the sizes of what people take hold of, in the same measure. */
const SPREAD = 1, SWITCH = [1.9, 1.05], RAIL = [8, 0.28], KNOB = [0.55, 0.95], ARROWS = 4, INSET = 0.12;
/** The most letters of a field that are seen at once. */
const SEEN = 16;
/** What has no words that could go on in the next line, and how many letters are left to the others at least. */
const FIRM = ['bar', 'image'], LEAST = 4;
const DARK = [0.15, 0.17, 0.25], OFF = [0.36, 0.39, 0.48], WELL = [0.05, 0.06, 0.1], WHITE = [1, 1, 1];
/** How far the frame around what the keys have chosen stands off, and its width, in pixels. */
const RIM = 3, LINE_WIDTH = 2;

const fmt = (x) => (typeof x === 'number' ? (Number.isInteger(x) ? String(x) : x.toFixed(1)) : x === undefined || x === null ? '' : String(x));
const byOrder = (a, b) => a.ui.order - b.ui.order || a.id - b.id;

/** Position every ui element in design pixels, what lies behind first. need is the room its content takes, which can be more than it has; shapes are drawn over its background, text over them. focus names what the keys have chosen. */
export function layoutUi(world, f, pose, you = 1, lang = '', focus = null) {
  const at = { world, f, pose, you, lang, focus, size: world.bundle.config.size || [960, 540] }, roots = world.list.filter((e) => isSeen(e, you) && !stacked(e)).sort(byOrder);
  return roots.flatMap((e) => {
    const m = measure(at, e), p = placeOf(at, m);
    return p ? settle(at, m, { x: p[0], y: p[1], w: m.w, h: m.h }) : [];
  });
}
const isSeen = (e, you) => e.alive && shown(e) && !(e.ui.player && e.ui.player !== you);

/** What an element says, how large it is and what is stacked in it. room is the width it has at most, if there is a limit. */
function measure(at, e, room = 0) {
  const { world, you, lang } = at, u = e.ui, { kind, font } = u, em = font * ADVANCE, say = (s) => speak(world.bundle, lang, s, (k) => fmt(lookUp(world, k, you)));
  const kids = u.stack === 'none' ? [] : e.children.filter((c) => c.ui && isSeen(c, you)).sort(byOrder), control = CONTROLS.includes(kind);
  const pad = font * (kind === 'button' ? PAD.button : control ? PAD.control : u.back ? (u.stack === 'none' ? PAD.back : PAD.stack) : 0), part = control ? partOf(at, u, say) : null, text = say(u.text);
  const wide = (list) => Math.max(...list.map(cells)) * em, whole = text.split('\n'), most = u.size[0] || room, inner = most ? Math.max(0, most - pad * 2) : 0;
  const spread = text ? SPREAD * font : 0, above = !!(part && text && most) && wide(text.split(/\s/)) + spread + part.w > inner + 0.5, beside = part && !above ? part.w + spread : 0;
  const lines = most && wide(whole) + beside > most + 0.5 ? wrap(text, (most - pad * 2 - beside) / em + 0.01) : whole, said = text ? lines.length * font * LINE : 0;
  const all = u.stack === 'row' ? sideBySide(at, kids, inner, u.gap) : kids.map((c) => measure(at, c, inner)), gaps = u.gap * Math.max(0, all.length - 1), head = all.length && text ? said + u.gap : 0, row = u.stack === 'row';
  const sum = (k) => all.reduce((s, c) => s + c[k], 0) + gaps, top = (k) => Math.max(0, ...all.map((c) => c[k]));
  const need = all.length ? [Math.max(text ? wide(lines) : 0, row ? sum('w') : top('w')), head + (row ? top('h') : sum('h'))] : above ? [Math.max(wide(lines), Math.min(part.w, inner)), said + part.h] : [wide(lines) + beside, Math.max(lines.length * font * LINE, part?.h || 0)];
  return { e, u, kids: all, lines, need, pad, part, em, head, above, w: u.size[0] || (kind === 'bar' ? 200 : need[0] + pad * 2), h: u.size[1] || (kind === 'bar' ? 18 : need[1] + pad * 2) };
}
/** The children of a row. If they are too wide for it together, those with words to break share what the others leave; whoever needs less than its share keeps that. */
function sideBySide(at, kids, room, gap) {
  const all = kids.map((c) => measure(at, c)), sum = all.reduce((s, m) => s + m.w, 0) + gap * Math.max(0, all.length - 1);
  if (!room || sum <= room + 0.5) return all;
  const soft = all.filter((m) => !m.u.size[0] && !FIRM.includes(m.u.kind)).sort((a, b) => a.w - b.w), narrower = new Map();
  let left = room - sum + soft.reduce((s, m) => s + m.w, 0);
  soft.forEach((m, i) => {
    const share = Math.max(left / (soft.length - i), LEAST * m.em), now = m.w > share ? measure(at, m.e, share) : m;
    narrower.set(m, now); left -= now.w;
  });
  return all.map((m) => narrower.get(m) || m);
}
/** The part of a control that people take hold of: its size and what it is set to. */
function partOf({ world, you }, u, say) {
  const { font, kind } = u, em = font * ADVANCE, set = setting(world, u, you), tall = font * LINE;
  if (kind === 'toggle') return { set, w: SWITCH[0] * font, h: SWITCH[1] * font };
  if (kind === 'slider') return { set, ...reach(world, u, you), step: u.step, w: RAIL[0] * font, h: KNOB[1] * font };
  if (kind === 'choice') { const options = optionsOf(u), all = optionNames(u).map(say); return { set, options, says: all[options.indexOf(set)] ?? '', w: (Math.max(0, ...all.map(cells)) + ARROWS) * em, h: tall }; }
  return { set, letters: letters(u), w: (Math.min(SEEN, letters(u)) + 1) * em, h: tall };
}
/** Where an element goes that is in no stack; null if it follows something that is not in the picture. */
function placeOf({ world, f, pose, size: [W, H] }, { e, u, w, h }) {
  if (u.follow) {
    const t = world.get(u.follow, e);
    if (!t) return null;
    const b = entityBounds(world, t), p = pose(t).p, c = mat4.point(f.vp, [p[0], b ? b.hi[1] + (p[1] - t.worldPos[1]) : p[1] + 1, p[2]]);
    return c[3] <= 0 ? null : [(c[0] / c[3] + 1) / 2 * W - w / 2 + (u.offset?.[0] ?? 0), (1 - c[1] / c[3]) / 2 * H - h - (u.offset?.[1] ?? 8)];
  }
  const a = u.anchor, ox = u.offset?.[0] ?? (/left|right/.test(a) ? 16 : 0), oy = u.offset?.[1] ?? (/top|bottom/.test(a) ? 16 : 0);
  return [a.includes('left') ? ox : a.includes('right') ? W - w - ox : (W - w) / 2 + ox, a.startsWith('top') ? oy : a.startsWith('bottom') ? H - h - oy : (H - h) / 2 + oy];
}

/** An element in its place, followed by what is stacked in it. menus are those it is in, from the outermost on. */
function settle(at, m, box, menus = []) {
  const { e, u, need, kids, part } = m, { world, you } = at, { x, y, w, h } = box, button = u.kind === 'button', bar = u.kind === 'bar', ink = rgb(u.color), hold = part && gripOf(m, box);
  const item = { id: e.id, name: e.name, kind: u.kind, x, y, w, h, need, text: textOf(m, box), font: u.font, ink: bar ? WHITE : ink, color: ink, back: u.back ? rgb(u.back, [0, 0, 0]) : button || part ? DARK : null,
    fill: bar ? Math.max(0, Math.min(1, numberAt(world, u.value, you) / (topOf(world, u, you) || 1))) : hold?.fill ?? 0, image: u.image, order: u.order, shapes: hold?.shapes || [] };
  if (part) { const { set, min, max, step, options, letters: most } = part; Object.assign(item, { label: m.lines.join(' '), set, min, max, step, options, most, grip: hold.grip, track: hold.track }); item.text.push(...hold.text); }
  if (u.menu) item.menu = true;
  if (menus.length) item.within = menus;
  if (at.focus === e.name && PRESSABLE.includes(u.kind)) item.shapes.push({ x: x - RIM, y: y - RIM, w: w + RIM * 2, h: h + RIM * 2, r: 6, line: LINE_WIDTH, color: rgb(u.accent) });
  const deeper = u.menu ? [...menus, e.id] : menus;
  return [item, ...inside(m, box).flatMap(([kid, place]) => settle(at, kid, place, deeper))];
}
/** Where the children of a stack go. They fill its width, or share it side by side, unless they have a size of their own. */
function inside({ u, kids, pad, head }, { x, y, w, h }) {
  const row = u.stack === 'row', wide = w - pad * 2, tall = h - pad * 2 - head, free = kids.filter((c) => !fixed(c, 0)), spare = Math.max(0, wide - kids.reduce((s, c) => s + c.w, 0) - u.gap * (kids.length - 1)) / Math.max(1, free.length);
  let at = row ? x + pad : y + pad + head;
  return kids.map((c) => {
    const kw = row ? (fixed(c, 0) ? c.w : c.w + spare) : fixed(c, 0) ? c.w : wide, kh = row && !fixed(c, 1) ? tall : c.h, place = row ? { x: at, y: y + pad + head + (tall - kh) / 2 } : { x: x + pad + (wide - kw) / 2, y: at };
    at += (row ? kw : kh) + u.gap;
    return [c, { ...place, w: kw, h: kh }];
  });
}
const fixed = ({ u }, i) => u.size[i] > 0 || u.kind === 'image';

/** The lines of an element's own text. side says where a line sits that turns out narrower: 0 left, 0.5 in the middle, 1 right. */
function textOf({ u, lines, need, pad, part, em, head, kids, above }, { x, y, w, h }) {
  const loose = !u.anchor.includes('left') && !u.anchor.includes('right'), center = !part && (u.kind === 'button' || u.kind === 'bar' || loose || !!u.follow), right = !part && !center && u.anchor.includes('right');
  const top = kids.length ? y + pad : y + (h - (part && !above ? lines.length * u.font * LINE : need[1])) / 2, side = center ? 0.5 : right ? 1 : 0;
  return lines.map((s, i) => {
    const tw = cells(s) * em;
    return { s, side, x: center ? x + (w - tw) / 2 : right ? x + w - tw - pad : x + pad, y: top + i * u.font * LINE + u.font * INSET };
  }).filter((l) => l.s);
}
/** How the part to take hold of is drawn: {grip: where it is, track: the way of a slider's knob, fill, shapes, text}. */
function gripOf({ u, part, pad, em, lines, need, above }, { x, y, w, h }) {
  const { font } = u, room = Math.max(0, w - pad * 2), wide = above || !lines.some(Boolean) ? room : Math.min(part.w, room), g = { x: x + w - pad - wide, y: above ? y + (h + need[1]) / 2 - part.h : y + (h - part.h) / 2, w: wide, h: part.h }, accent = rgb(u.accent), ink = rgb(u.color);
  const line = (s, cx, side) => ({ s, side, x: cx - cells(s) * em * side, y: g.y + (g.h - font * LINE) / 2 + font * INSET });
  if (u.kind === 'toggle') {
    const bw = Math.min(part.w, g.w), box = { ...g, x: g.x + g.w - bw, w: bw }, d = Math.max(0, g.h - 6);
    return { grip: g, fill: part.set ? 1 : 0, text: [], shapes: [{ ...box, r: g.h / 2, color: part.set ? accent : OFF }, { x: part.set ? box.x + box.w - d - 3 : box.x + 3, y: box.y + 3, w: d, h: d, r: d / 2, color: WHITE }] };
  }
  if (u.kind === 'slider') {
    const kw = KNOB[0] * font, rh = RAIL[1] * font, track = { x: g.x + kw / 2, y: g.y, w: Math.max(0, g.w - kw), h: g.h }, fill = part.max > part.min ? (part.set - part.min) / (part.max - part.min) : 0, ry = g.y + (g.h - rh) / 2;
    return { grip: g, track, fill, text: [], shapes: [{ x: g.x, y: ry, w: g.w, h: rh, r: rh / 2, color: OFF }, { x: g.x, y: ry, w: kw / 2 + track.w * fill, h: rh, r: rh / 2, color: accent }, { x: g.x + track.w * fill, y: g.y, w: kw, h: g.h, r: 4, color: ink }] };
  }
  if (u.kind === 'choice') return { grip: g, fill: 0, shapes: [], text: [line('<', g.x, 0), line(part.says, g.x + g.w / 2, 0.5), line('>', g.x + g.w, 1)].filter((l) => l.s) };
  const seen = [...part.set].slice(-Math.max(1, Math.floor(g.w / em - 1))).join('');
  return { grip: g, fill: 0, shapes: [{ ...g, r: 4, color: WELL }], text: seen ? [line(seen, g.x + em / 2, 0)] : [] };
}
