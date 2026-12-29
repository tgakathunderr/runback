import { COMPONENTS, longForm, asTags } from '../core/components.js';
import { SETTINGS } from '../core/project.js';
import { f, parseColor } from '../core/schema.js';
import { missing } from './source.js';

/** What the fields panel shows, as plain data, and how typed text becomes a value. Drawing it is up to fields.js. */

const PLACE = {
  pos: f.vec3([0, 0, 0], 'Where it is, seen from what it hangs on.'), rot: f.vec3([0, 0, 0], 'Turn in degrees about x, y and z.'), scale: f.vec3([1, 1, 1], 'Makes it and everything on it larger or smaller.'),
  parent: f.ref('What it hangs on and moves with.'), tags: f.many(null, 'Words that scripts and other things find it by.'),
  script: f.any(null, 'Behaviour: "name", {"use": "name", ...its settings}, or a list of them.'), note: f.str('', 'A remark for whoever works on this next.'),
};
const lasting = ['pos', 'rot', 'scale'];
const filled = (x) => x !== undefined && x !== null;

/** Rows of one table of fields. own says whether the file itself sets it; the rest are defaults or come from a prefab. */
const rowsOf = (fields, def, raw, always = []) => Object.entries(fields).map(([key, field]) => ({ key, field, value: def[key] ?? field.d, own: filled(raw?.[key]), set: filled(def[key]) || always.includes(key) }));
/** The groups of fields of a thing, by its entry in a file (see source.js). */
export function groupsOf(src, { nested = false } = {}) {
  const { def } = src, raw = src.raw || {}, place = nested ? Object.fromEntries(Object.entries(PLACE).filter(([k]) => k !== 'parent')) : PLACE;
  const own = { ...def, tags: def.tags && asTags(def.tags), rot: typeof def.rot === 'number' ? [0, 0, def.rot] : def.rot };
  return {
    groups: [
      { key: '', title: 'Place', doc: 'Where it is and what it belongs to.', rows: rowsOf(place, own, raw, lasting) },
      ...Object.keys(COMPONENTS).filter((k) => def[k]).map((k) => ({ key: k, title: k, doc: COMPONENTS[k].doc, removable: true, rows: rowsOf(COMPONENTS[k].fields, longForm(k, def[k]), longForm(k, raw[k] ?? {})) })),
    ],
    more: missing(def),
  };
}
/** The groups of fields of a whole scene. */
export const sceneGroups = (scene) => [
  { key: 'settings', title: 'Scene', doc: 'What holds for the whole scene.', rows: rowsOf(SETTINGS, scene.settings || {}, scene.settings) },
  { key: '', title: 'Values', doc: 'What scripts share as w.vars, at the start.', rows: rowsOf({ vars: f.obj('{name: value}, such as {"score": 0}.') }, scene, scene) },
];

const isLines = (x) => Array.isArray(x) && x.length > 0 && x.every((y) => typeof y === 'string');
/** A value as text for a box to type in. A list of texts, such as the rows of a tilemap, is one per line. */
export function showValue(field, x) {
  if (!filled(x)) return '';
  if (field.t === 'many') return x.join(', ');
  if (field.t === 'list' && isLines(x)) return x.join('\n');
  return typeof x === 'string' ? x : JSON.stringify(x);
}
const number = (text) => { const x = Number(text.replace(',', '.')); if (!Number.isFinite(x)) throw new Error(`"${text}" isn't a number`); return x; };
/** Typed text as a value for the file; nothing typed is null, which means the default. was is the value before. Throws what is wrong. */
export function readValue(field, text, was) {
  if (field.t === 'list' && isLines(was) && !/^\s*\[/.test(text)) return text.replace(/\n+$/, '').split('\n');
  const t = text.trim();
  if (!t) return null;
  if (field.t === 'num' || field.t === 'int') return number(t);
  if (field.t === 'many') return t.split(/[\s,]+/).filter(Boolean);
  if (['str', 'color', 'one', 'asset'].includes(field.t) || (field.t === 'ref' && !t.startsWith('['))) return field.t === 'str' ? text : t;
  try { return JSON.parse(t); } catch (e) {
    if (field.t === 'any' && !/^[[{]/.test(t)) return t;
    throw new Error(`this has to be JSON, such as ${field.t === 'list' || field.t === 'ref' ? '[1, 2]' : '{"name": 1}'}: ${e.message}`);
  }
}
/** A place or turn the way people write it by hand: short in 2D, and without endless digits. */
export function tidy(key, value, flat) {
  const x = value.map((y) => Math.round(y * 1000) / 1000 || 0);
  if (!flat) return x;
  return key === 'rot' && !x[0] && !x[1] ? x[2] : key === 'pos' && !x[2] ? x.slice(0, 2) : x;
}
/** Any colour the engine knows as #rrggbb, for a colour picker. */
export const hexOf = (c) => `#${(parseColor(c) || [0, 0, 0]).map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
