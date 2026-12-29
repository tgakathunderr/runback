import { clamp } from './math.js';
import { MOST_LETTERS } from './components.js';
import { hint } from './schema.js';
import { RunbackError } from './world.js';

/** Interface elements that hold a value, and all that can be pressed. */
export const CONTROLS = ['toggle', 'slider', 'choice', 'field'];
export const PRESSABLE = ['button', ...CONTROLS];
/** Letters that fit into a field that doesn't say. */
const LETTERS = 24;
/** Names that would reach behind the data. */
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

/** Whether an element is there to be seen: a hidden stack hides everything in it. */
export const shown = (e) => !!e.ui?.visible && !(stacked(e) && !shown(e.parent));
/** Whether the parent of an element decides where it goes. */
export const stacked = (e) => !!e.parent?.ui && e.parent.ui.stack !== 'none';

/** Whose screen an element is on; 0 is everybody's. What is in a stack belongs to whom the stack does. */
export const ownerOf = (e) => e.ui.player || (stacked(e) ? ownerOf(e.parent) : 0);
/** What a choice offers, and what it shows for each. */
export const optionsOf = ({ options }) => (Array.isArray(options) ? options : Object.keys(options || {}));
export const optionNames = ({ options }) => (Array.isArray(options) ? options.map(String) : Object.values(options || {}).map(String));
/** What the engine itself reads from w.saved is this until somebody changes it. */
const USUAL = { volume: 1, music: 1 };

/** A press as it stands in inputs: "start", or "volume=0.7". The value is written like in a web address, so that it has no spaces or signs that a plan uses; a letter takes up to four parts of it. */
const PRESS = /^([\w.#/-]{1,200})(?:=((?:[\w.~-]|%[0-9a-f]{2}){0,800}))?$/i;
/** Reads a press: {name, raw}, where raw is undefined without a value; or null if it is not one. */
export function readPress(text) {
  const m = typeof text === 'string' && PRESS.exec(text);
  if (!m) return null;
  try { return { name: m[1], raw: m[2] === undefined ? undefined : decodeURIComponent(m[2]) }; } catch { return null; }
}
/** Writes one, with any value. Half a letter, which cutting a text can leave, has no way to be written. */
export const writePress = (name, value) => name + '=' + encodeURIComponent(String(value).replace(/\p{Cs}/gu, '\uFFFD')).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** Where a name such as "sound.music", "saved.best" or "score.you" leads: the object that holds it, and the last part. you is the player who asks. */
function holder(world, path, you, make = false) {
  const keys = path.split('.').map((k) => (k === 'you' ? String(you) : k)), kept = keys[0] === 'saved' && keys.length > 1 && !Object.hasOwn(world.vars, 'saved');
  let at = kept ? world.saved : world.vars;
  for (const k of keys.slice(kept ? 1 : 0, -1)) {
    if (make && !FORBIDDEN.has(k) && (at[k] === null || typeof at[k] !== 'object')) at[k] = {};
    at = at !== null && typeof at === 'object' && Object.hasOwn(at, k) ? at[k] : undefined;
  }
  return { at, key: keys.at(-1), kept };
}
/** What w.vars, or w.saved under "saved.", holds under a name. */
export function lookUp(world, path, you = 1) {
  if (path === 'you') return you;
  const { at, key, kept } = holder(world, path, you);
  if (kept && at === world.saved && at?.[key] === undefined && Object.hasOwn(USUAL, key)) return USUAL[key];
  return at === null || at === undefined || (typeof at === 'object' && !Object.hasOwn(at, key) && !(Array.isArray(at) && key === 'length')) ? undefined : at[key];
}
/** A number, or the one that a name leads to. */
export const numberAt = (world, x, you) => (typeof x === 'number' ? x : Number(lookUp(world, String(x), you)) || 0);

/** What a control is set to: true or false, a number, one of its options, or text. */
export function setting(world, u, you = 1) {
  const x = typeof u.value === 'string' ? lookUp(world, u.value, you) : u.value;
  if (u.kind === 'toggle') return !!x;
  if (u.kind === 'slider') { const { min, max } = reach(world, u, you); return clamp(Number(x) || 0, min, max); }
  if (u.kind === 'choice') return optionsOf(u).includes(x) ? x : optionsOf(u)[0] ?? '';
  return x === undefined || x === null ? '' : String(x);
}
/** From where to where a slider goes. */
export const reach = (world, u, you) => ({ min: u.min, max: Math.max(u.min, topOf(world, u, you)) });
/** What a bar shows when it is full, and a slider at its end. */
export const topOf = (world, u, you) => numberAt(world, u.max ?? 1, you);
/** How many letters a field takes. */
export const letters = (u) => (typeof u.max === 'number' && u.max >= 1 ? Math.min(MOST_LETTERS, Math.floor(u.max)) : LETTERS);
/** The value of a slider that is nearest to a number and a whole number of steps from its beginning. */
export function snap(x, min, max, step) {
  const k = step > 0 ? min + Math.round((x - min) / step) * step : x;
  return clamp(Math.round(k * 1e6) / 1e6, min, max);
}

/** Sets a control the way a press asks for, and returns its new value. */
export function change(world, e, raw, you = 1) {
  const u = e.ui, to = wanted(world, e, raw, you);
  if (typeof u.value !== 'string') { u.value = to; return to; }
  const { at, key } = holder(world, u.value, you, true);
  if (FORBIDDEN.has(key) || at === null || typeof at !== 'object') throw new RunbackError(`ui.value "${u.value}" of ${e.name} is not a name that a value can be kept under`);
  at[key] = to;
  return to;
}
function wanted(world, { name, ui: u }, raw, you) {
  const now = setting(world, u, you);
  if (u.kind === 'toggle') {
    if (raw !== undefined && raw !== 'true' && raw !== 'false') throw new RunbackError(`press(${name}=${raw}): write press(${name}) to switch it over, or press(${name}=true)`);
    return raw === undefined ? !now : raw === 'true';
  }
  if (u.kind === 'slider') {
    const { min, max } = reach(world, u, you);
    if (raw === undefined) throw new RunbackError(`press(${name}): say what to set it to, for example press(${name}=${snap((min + max) / 2, min, max, 0)})`);
    if (raw === '' || !Number.isFinite(Number(raw))) throw new RunbackError(`press(${name}=${raw}): a slider needs a number from ${min} to ${max}`);
    return snap(Number(raw), min, max, u.step);
  }
  if (u.kind === 'choice') {
    const all = optionsOf(u);
    if (raw === undefined) return all[(all.indexOf(now) + 1) % all.length] ?? now;
    const hit = all.find((x) => String(x) === raw);
    if (hit === undefined) throw new RunbackError(`press(${name}=${raw}): "${raw}" is not one of its options: ${hint(raw, all.map(String))}`);
    return hit;
  }
  if (raw === undefined) throw new RunbackError(`press(${name}): say what to write, for example press(${name}=Ann). A space is %20`);
  return [...raw.replace(/\p{Cc}/gu, '')].slice(0, letters(u)).join('');
}
