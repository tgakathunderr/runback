import { COMPONENTS, longForm, mergeDef, resolvePrefab } from '../core/components.js';
import { areasOf } from '../core/areas.js';

/** Where things are written down, and the changes to files that arranging them needs. Nothing here touches the page. */

const NOWHERE = [0, 0, 0];
const MADE = 'A tilemap or a script puts it there, so the scene has no entry for it.';

/** Follow names down through children. raw is what the file itself says at the end, inherited what prefabs bring, def both together. brought: it is there even without an entry in the file. */
function trace(top, names, prefabs) {
  const parts = (raw, base) => {
    const { prefab, ...own } = raw || {}, inherited = resolvePrefab(prefab ? { ...base, prefab } : base, prefabs);
    return { raw, inherited, def: mergeDef(inherited, own) };
  };
  let at = parts(top, {});
  for (const n of names) {
    const raw = at.raw?.children?.[n], base = at.inherited.children?.[n];
    if (raw === null || (!raw && !base)) return null;
    at = { ...parts(raw, base || {}), brought: !!base };
  }
  return at;
}
const down = (names) => names.flatMap((n) => ['children', n]);

/** The entry of an entity in its scene: {file, path, raw, inherited, def, base}, where base is where its scene lies. {why} if it has none. */
export function sourceOf(bundle, scene, e) {
  const area = e.home ? areasOf(bundle.scenes[scene], bundle.scenes[scene].settings?.mode === '2d').find((a) => a.name === e.home) : null;
  const from = area?.scene || scene, [first, ...names] = (e.home ? e.name.slice(e.home.length + 1) : e.name).split('/');
  const top = bundle.scenes[from]?.entities?.[first], at = top && trace(top, names, bundle.prefabs);
  if (!at) return { why: MADE };
  return { file: `scenes/${from}.json`, path: ['entities', first, ...down(names)], base: area && !names.length && !at.def.parent ? area.at : NOWHERE, ...at };
}
/** The same in the prefab an entity comes from, or null. A change there reaches everything made from it. */
export function prefabOf(bundle, e) {
  let owner = e;
  while (owner && !owner.from) owner = owner.parent;
  if (!owner || !bundle.prefabs[owner.from]) return null;
  const names = owner === e ? [] : e.name.slice(owner.name.length + 1).split('/'), at = trace(bundle.prefabs[owner.from], names, bundle.prefabs);
  return at && { file: `prefabs/${owner.from}.json`, prefab: owner.from, path: down(names), base: NOWHERE, ...at };
}

const put = (src, keys, value) => ({ file: src.file, set: { [[...src.path, ...keys].join('.')]: value } });
/** Set one field of a component, or of the entity itself without one. null goes back to what it would be otherwise; null comes back when it already is. */
export function fieldChange(src, component, key, value) {
  const own = component ? src.raw?.[component] : src.raw, long = (component ? longForm(component, own) : own) || {};
  if (value === null && !Object.hasOwn(long, key)) return null;
  if (!component) return put(src, [key], value);
  if (own && typeof own === 'object') return put(src, [component, key], value);
  const { [key]: _, ...rest } = long;
  return put(src, [component], value === null ? rest : { ...long, [key]: value });
}
/** Take a component away, or the whole entity. What a prefab brings has to be taken away in writing. */
export function withoutChange(src, component) {
  const at = (component ? [...src.path, component] : src.path).join('.'), brought = component ? Object.hasOwn(src.inherited, component) : src.brought;
  return { file: src.file, ...(brought ? { off: [at] } : { set: { [at]: null } }) };
}
/** An entry that makes another one of the same. What a prefab brings is written out, because a new part has no prefab to get it from. */
export function copyOf(src) {
  const { _from, ...def } = src.brought ? src.def : src.raw;
  return structuredClone(def);
}

/** A name nothing in taken has: box, box_2, box_3. */
export function freshName(taken, name) {
  if (!Object.hasOwn(taken, name)) return name;
  const stem = name.replace(/_\d+$/, '');
  let k = 2;
  while (Object.hasOwn(taken, `${stem}_${k}`)) k++;
  return `${stem}_${k}`;
}

/** Files that speak of a thing by its name, apart from where it is defined. */
export function mentions(bundle, name) {
  const quoted = new RegExp(`["'\`]${name.replace(/[^\w]/g, '\\$&')}["'\`/]`);
  const speaks = (x) => (typeof x === 'string' ? x === name || x.startsWith(`${name}/`) || quoted.test(x) : !!x && typeof x === 'object' && Object.values(x).some(speaks));
  const files = (dir) => Object.entries(bundle[dir]).filter(([, x]) => speaks(x)).map(([n]) => `${dir}/${n}.json`);
  return [...files('scenes'), ...files('prefabs'), ...files('tests'), ...Object.entries(bundle.scripts).filter(([, s]) => quoted.test(s)).map(([n]) => `scripts/${n}.js`)];
}
/** Files that would still speak of an entry of a scene once it is gone or has another name. */
export function stillNamed(bundle, src) {
  const name = src.path[1], here = bundle.scenes[/\/([\w-]+)\./.exec(src.file)[1]], { [name]: _, ...entities } = here.entities;
  const rest = { ...bundle, scenes: Object.fromEntries(Object.entries(bundle.scenes).map(([n, s]) => [n, s === here ? { ...s, entities } : s])) };
  const abroad = Object.values(bundle.scenes).flatMap((s) => areasOf(s, s.settings?.mode === '2d').filter((a) => bundle.scenes[a.scene] === here).map((a) => `${a.name}/${name}`));
  // Another scene that says the plain name means a thing of its own.
  return [...new Set([...mentions(rest, name).filter((f) => f === src.file || !f.startsWith('scenes/')), ...abroad.flatMap((n) => mentions(rest, n))])];
}

const SOLID = [
  ['floor', { mesh: { size: [10, 1, 10], color: '#8b9a7a' }, body: 'static' }],
  ['wall', { mesh: { size: [6, 3, 0.5], color: '#b8ad9a' }, body: 'static' }],
  ['ramp', { mesh: { shape: 'wedge', size: [3, 1.5, 4], color: '#b8ad9a' }, body: 'static' }],
  ['crate', { mesh: { color: '#c08a52' }, body: {} }],
  ['ball', { mesh: { shape: 'sphere', color: '#d9583b' }, body: { bounce: 0.4 } }],
  ['lamp', { light: { kind: 'point', color: '#ffd9a0', power: 2 } }],
  ['water', { mesh: { size: [8, 1.5, 8], color: '#5fb8c8', opacity: 0.7, rough: 0.08, shadow: false }, zone: 'water' }],
  ['spotlight', { light: { kind: 'spot', dir: [0, -1, 0], power: 4 } }],
];
const FLAT_THINGS = [
  ['block', { sprite: { color: '#6b8f71', size: [4, 1] }, body: 'static' }],
  ['crate', { sprite: { color: '#c08a52' }, body: {} }],
  ['tiles', { tilemap: { rows: ['........', '........', '########'], legend: { '#': { color: '#6b8f71' } } } }],
];
const EITHER = [['zone', { body: { trigger: true, size: [2, 2, 2] } }], ['wind', { zone: { size: [3, 3, 3], drag: 2, flow: [6, 0, 0] } }], ['label', { ui: { text: 'Hello', anchor: 'top' } }]];
/** What can be put into a scene: {group, name, def}. */
export function newThings(bundle, flat) {
  const from = (group, list) => list.map(([name, def]) => ({ group, name, def })), names = (dir) => Object.keys(bundle[dir]);
  const drawn = (n) => [n, { sprite: flat ? n : { image: n, billboard: true } }];
  return [
    ...from('Basics', [...(flat ? FLAT_THINGS : SOLID), ...EITHER]), ...from('Prefabs', names('prefabs').map((n) => [n, { prefab: n }])),
    ...from('Meshes', flat ? [] : names('meshes').map((n) => [n, { mesh: n }])), ...from('Sprites', names('sprites').map(drawn)),
  ];
}
/** Components that can still be added to a thing. */
export const missing = (def) => Object.keys(COMPONENTS).filter((k) => !def[k] && !(k === 'body' && def.character) && !(k === 'character' && def.body));
