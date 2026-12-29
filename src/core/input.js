import { RunbackError } from './world.js';
import { hint } from './schema.js';
import { playersOf, lasting } from './players.js';
import { readPress } from './controls.js';

/** Used when a project doesn't define inputs. */
export const DEFAULT_INPUTS = {
  move: { up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'] },
  jump: ['Space'], fire: ['KeyF', 'Mouse0'], use: ['KeyE'], pause: ['Escape', 'KeyP'],
};
/** The action that opens a pause menu: on the start button of a gamepad, and nothing that helps to win. */
export const PAUSE = 'pause';
export const inputsOf = (config) => config?.inputs || DEFAULT_INPUTS;
export const isAxis = (def) => !Array.isArray(def);
/** Does any script ask about this action? */
export function asksFor(bundle, action) {
  const name = action.replace(/\W/g, '\\$&');
  return new RegExp(`(held|pressed|released)\\(\\s*['"\`]${name}['"\`]|input\\.${name}\\b`).test(Object.values(bundle.scripts).join('\n'));
}
/** Buttons this game reacts to: those its scripts ask about, and jump when it has a walking character, which can also dive in water, or a car. */
export function usedButtons(bundle) {
  const defs = inputsOf(bundle.config), text = JSON.stringify([bundle.scenes, bundle.prefabs]), walks = text.includes('"character"'), own = { jump: walks || text.includes('"car"'), dive: walks && text.includes('"water"') };
  return Object.keys(defs).filter((d) => !isAxis(defs[d]) && (own[d] || asksFor(bundle, d)));
}
/** Does any script care where the pointer is? If not, it stays out of the inputs, which keeps plans short and connections quiet. */
export const usesPointer = (bundle) => /\baim\s*\(|\bpointer\b/.test(Object.values(bundle.scripts).join('\n'));
const DIR = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] };
/** Longest run, and so the longest plan, in ticks: about 28 minutes at 60 per second. */
export const MAX_TICKS = 100000;
const tooLong = () => { throw new RunbackError(`that plan is more than ${MAX_TICKS} ticks long; play it in parts`); };
/** Analogue values keep three decimals, so what is played is exactly what is written down. */
const unit = (x) => fine(Math.max(-1, Math.min(1, x))), fine = (x) => Math.round(x * 1000) / 1000 || 0;
/** Where a pointer can be, a little beyond the edges of the screen included. Anything else could not be written down as a plan. */
const place = (x) => fine(Math.max(-9, Math.min(9, x)));
export const planTicks = (steps) => steps.reduce((n, s) => n + s[1], 0);
/** A frame held for some ticks. Clicking a ui button happens once, however long the step is. */
export function hold(frame, ticks) {
  const rest = lasting(frame);
  if (rest === frame || ticks < 2) return ticks ? [[frame, ticks]] : [];
  return [[frame, 1], [rest, ticks - 1]];
}

/**
 * Input plans are how agents press buttons:
 *   "right:60 right+jump:10 wait:0.5s fire"
 * Each step is keys joined by "+", then ":" and a length in ticks (or seconds
 * with an s). No length means one tick. Also: move(0.5,1) for partial tilt,
 * pointer(x,y) with -1..1 screen coordinates, press(entity) for a UI button
 * and press(entity=value) for a control that holds one, and N*( ... ) to repeat. In games for several, p2.right is player 2's
 * right; p2.join and p2.leave are arrivals and departures. With skipped (a Set), inputs that don't exist are
 * collected there instead of being an error.
 */
export function parsePlan(plan, config, { skipped } = {}) {
  if (Array.isArray(plan)) return planTicks(plan) > MAX_TICKS ? tooLong() : plan;
  const defs = inputsOf(config), out = [], fps = config?.fps || 60;
  const words = { defs, players: playersOf(config), names: [...Object.keys(defs), ...Object.keys(DIR), 'wait', 'pointer(x,y)', 'press(name)'] };
  let total = 0;
  for (const step of expand(String(plan))) {
    const [keys, len] = step.split(/:(?=[\d.]+s?$)/);
    const ticks = len === undefined ? 1 : len.endsWith('s') ? Math.round(parseFloat(len) * fps) : Number(len);
    if (!Number.isInteger(ticks) || ticks < 0) throw new RunbackError(`"${step}": the length must be whole ticks (:30) or seconds (:0.5s)`);
    if ((total += ticks) > MAX_TICKS) tooLong();
    const frame = {};
    for (const key of keys.split('+')) try { addKey(frame, key.trim(), words, step); } catch (e) {
      if (!skipped) throw e;
      skipped.add(key.trim());
    }
    out.push(...hold(frame, ticks));
  }
  return out;
}
/** What a control is set to can have spaces in it. */
const VALUE = /(?<=press\(\s*[\w.#/-]+\s*=\s*)[^\s()][^()]*(?=\))/;
const TOKEN = /\s+|(\d{1,7})\s*\*\s*\(|(\))|((?:[^\s()]|\([^()]*\))+)/y;
/** Split a plan into steps, writing out repeats. */
function expand(text) {
  const open = [{ times: 1, steps: [] }];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const from = TOKEN.lastIndex, m = TOKEN.exec(text);
    if (!m) throw new RunbackError(`"${text.slice(from, from + 30)}" isn't a step; repeats are written 3*(right:10 jump)`);
    if (m[1]) open.push({ times: Number(m[1]), steps: [] });
    else if (m[2]) {
      const { times, steps } = open.pop(), into = open.at(-1)?.steps;
      if (!into) throw new RunbackError('")" has nothing to close');
      if (into.length + steps.length * times > MAX_TICKS) tooLong();
      for (let i = 0; steps.length && i < times; i++) for (const s of steps) into.push(s);
    } else if (m[3]) open.at(-1).steps.push(m[3].replace(VALUE, (x) => x.trimEnd().replace(/\s/g, '%20')).replace(/\s+/g, ''));
  }
  if (open.length > 1) throw new RunbackError(`"${open.at(-1).times}*(" is never closed`);
  return open[0].steps;
}
function addKey(frame, key, words, step) {
  const { defs, names, players } = words, who = key.match(/^p(\d+)\.(.+)$/);
  if (key === 'wait' || key === '') return;
  if (who) {
    const n = Number(who[1]);
    if (n < 1 || n > players) throw new RunbackError(`"${step}": there is no player ${n}; this game is for ${players}. "players" in runback.json sets how many`);
    if (who[2] === 'join' || who[2] === 'leave') { frame[who[2]] = [...(frame[who[2]] || []), n]; return; }
    addKey(n === 1 ? frame : (frame[`p${n}`] ??= {}), who[2], words, step);
    return;
  }
  const call = key.match(/^([\w.-]+)\((.*)\)$/);
  if (call) {
    const [, name, args] = call;
    if (name === 'press') { if (!readPress(args)) throw new RunbackError(`"${step}": press() takes the name of a ui button, or of a control and its value: press(volume=0.7). Write unusual signs as in web addresses: %2B for +, %20 for a space`); frame.ui = args; return; }
    const n = args.split(',').map(Number);
    if (n.length !== 2 || !n.every(Number.isFinite)) throw new RunbackError(`"${step}": ${name}(x,y) needs two numbers`);
    if (name === 'pointer') { frame.pointer = n.map(place); return; }
    if (defs[name] && isAxis(defs[name])) { frame[name] = n.map(unit); return; }
    throw new RunbackError(`"${name}" can't take (x,y): ${hint(name, Object.keys(defs).filter((d) => isAxis(defs[d])))}`);
  }
  const [axis, dir] = key.includes('.') ? key.split('.') : [Object.keys(defs).find((d) => isAxis(defs[d])), key];
  if (DIR[dir] && defs[axis] && isAxis(defs[axis])) {
    const a = frame[axis] || [0, 0];
    frame[axis] = [a[0] + DIR[dir][0], a[1] + DIR[dir][1]];
    return;
  }
  if (defs[key] && !isAxis(defs[key])) { frame[key] = true; return; }
  throw new RunbackError(`"${key}" isn't an input: ${hint(key, names)}`);
}

/** The inverse: a list of [frame, ticks] back to compact text. */
export function formatPlan(steps, config) {
  const defs = inputsOf(config), first = Object.keys(defs).find((d) => isAxis(defs[d])), n = (x) => String(fine(x));
  const words = (f) => {
    const keys = [];
    for (const [k, val] of Object.entries(f)) {
      if (k === 'join' || k === 'leave') keys.push(...val.map((p) => `p${p}.${k}`));
      else if (!Array.isArray(val) && val && typeof val === 'object') keys.push(...words(val).map((w) => `${k}.${w}`));
      else if (k === 'ui') keys.push(`press(${val})`);
      else if (k === 'pointer') keys.push(`pointer(${val.map(n)})`);
      else if (Array.isArray(val)) {
        if (val.every((x) => x === 0 || Math.abs(x) === 1)) for (const [d, [x, y]] of Object.entries(DIR)) {
          if ((x && val[0] === x) || (y && val[1] === y)) keys.push(k === first ? d : `${k}.${d}`);
        }
        else keys.push(`${k}(${val.map(n)})`);
      } else if (val) keys.push(k);
    }
    return keys;
  };
  return mergeRuns(steps).flatMap(([f, t]) => (lasting(f) !== f ? Array(t).fill([f, 1]) : [[f, t]])).map(([f, t]) => `${words(f).join('+') || 'wait'}${t === 1 ? '' : `:${t}`}`).join(' ');
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export function mergeRuns(steps) {
  const out = [];
  for (const [f, t] of steps) {
    const last = out[out.length - 1];
    if (last && lasting(f) === f && same(last[0], f)) out[out.length - 1] = [f, last[1] + t];
    else out.push([f, t]);
  }
  return out;
}
/** Keep only well-formed input from outside (a browser, a saved session, another player). */
export function cleanFrame(f, config) {
  const out = cleanPart(f, config), players = playersOf(config);
  for (let n = 2; n <= players; n++) {
    const part = f?.[`p${n}`] && cleanPart(f[`p${n}`], config);
    if (part && Object.keys(part).length) out[`p${n}`] = part;
  }
  if (players > 1) for (const k of ['join', 'leave']) {
    const who = Array.isArray(f?.[k]) ? [...new Set(f[k])].filter((n) => Number.isInteger(n) && n >= 1 && n <= players) : [];
    if (who.length) out[k] = who;
  }
  return out;
}
/** The same for what a single player does. */
export function cleanPart(f, config) {
  const defs = inputsOf(config), out = {};
  for (const [k, d] of Object.entries(defs)) {
    const x = f?.[k];
    if (isAxis(d)) {
      if (Array.isArray(x) && x.length === 2 && x.every(Number.isFinite) && (x[0] || x[1])) out[k] = x.map(unit);
    }
    else if (x) out[k] = true;
  }
  if (Array.isArray(f?.pointer) && f.pointer.length === 2 && f.pointer.every(Number.isFinite)) out.pointer = f.pointer.map(place);
  if (readPress(f?.ui)) out.ui = f.ui;
  return out;
}
