import { v, quat, DEG } from '../core/math.js';
import { COMPONENTS, longForm } from '../core/components.js';
import { toScreen } from './gizmo.js';
import { tidy } from './panel.js';
import { copyOf, freshName } from './source.js';

/** What it means to choose and change several things at once. Nothing here touches the page. */

/** The chosen names with one more, or without one that was chosen already. The last one leads. */
export const toggled = (names, name) => (names.includes(name) ? names.filter((n) => n !== name) : [...names, name]);
const within = (e, all, up) => { for (let p = up(e); p; p = up(p)) if (all.includes(p)) return true; return false; };
/** Without things that hang on another one of them and move with it. */
export const unrelated = (all) => all.filter((e) => !within(e, all, (x) => x.parent));
/** Without parts that are written down inside another one of them. */
export const outermost = (all) => all.filter((e) => !all.some((o) => e.name.startsWith(`${o.name}/`)));
export const sameEntry = (a, b) => a.file === b.file && a.path.join('/') === b.path.join('/');
/** Without those whose entry is the same as that of one before, as two areas that show the same scene have. */
export const once = (list, entry = (x) => x) => list.filter((x, i) => !list.slice(0, i).some((o) => sameEntry(entry(o), entry(x))));
/** Things that stand for themselves, and not for a part that is written down inside another one. */
export const isWhole = (e) => !e.parent || !e.name.startsWith(`${e.parent.name}/`);

const isNumbers = (x) => Array.isArray(x) && x.length > 0 && x.every((y) => typeof y === 'number');
/** What a change from was to now means for something that has own: of a place, only the numbers that changed. */
export function likewise(was, now, own) {
  return [was, now, own].every((x) => isNumbers(x) && x.length === now?.length) ? now.map((x, k) => (x === was[k] ? own[k] : x)) : now;
}
/** Where p is after a turn about an axis through P. */
export const orbited = (P, p, axis, degrees) => v.add(P, quat.rotate(quat.axis(axis, degrees * DEG), v.sub(p, P)));

/** Does a box lie whole in the frame between two corners a and b on the picture? */
export function boxedIn(f, a, b, { lo, hi }) {
  const low = [0, 1].map((k) => Math.min(a[k], b[k])), high = [0, 1].map((k) => Math.max(a[k], b[k]));
  const corners = Array.from({ length: 8 }, (_, i) => toScreen(f, [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]));
  return corners.every((p) => p && p.every((x, k) => x >= low[k] && x <= high[k]));
}

/** A definition that speaks of the new names where it spoke of the old ones. */
function renamed(def, names) {
  const own = (x) => (typeof x === 'string' && Object.hasOwn(names, x) ? names[x] : x), out = { ...def, ...(def.parent ? { parent: own(def.parent) } : {}) };
  for (const [k, { fields }] of Object.entries(COMPONENTS)) {
    const long = def[k] && longForm(k, def[k]), refs = long ? Object.keys(fields).filter((n) => fields[n].t === 'ref' && own(long[n]) !== long[n]) : [];
    if (refs.length) out[k] = { ...long, ...Object.fromEntries(refs.map((n) => [n, own(long[n])])) };
  }
  return out;
}
const whole = (x = []) => [...x, 0, 0, 0].slice(0, 3);
/** Changes that make another one of each of these {e, src}, moved aside, and the names of the copies. */
export function copiesOf(bundle, list, { by, flat }) {
  const taken = {}, all = list.map((x) => {
    const { file, path } = x.src, last = path.at(-1), scene = bundle.scenes[/\/([\w-]+)\./.exec(file)[1]], place = `${file}:${path.slice(0, -1).join('.')}`;
    taken[place] ??= path.length > 2 ? Object.fromEntries(x.e.parent.children.map((c) => [c.name.split('/').at(-1), 1])) : { ...scene.entities, ...scene.areas };
    const as = freshName(taken[place], last); taken[place] = { ...taken[place], [as]: 1 };
    return { ...x, as, last };
  });
  return {
    names: all.map(({ e, as, last }) => e.name.slice(0, e.name.length - last.length) + as),
    changes: all.map(({ src, as }) => {
      const names = Object.fromEntries(all.filter((x) => x.src.file === src.file && x.src.path.length === 2).map((x) => [x.last, x.as])), def = copyOf(src), along = src.def.ui || Object.hasOwn(names, def.parent ?? '');
      return { file: src.file, set: { [[...src.path.slice(0, -1), as].join('.')]: { ...renamed(def, names), ...(along ? {} : { pos: tidy('pos', v.add(whole(src.def.pos), by), flat) }) } } };
    }),
  };
}
