import { v } from './math.js';
import { f, checkField, hint } from './schema.js';
import { tileCenter } from './world.js';

/** Fields of an entry under "areas" in a scene. */
export const AREA = {
  scene: f.asset('scenes', '', 'The scene that lies here. It can still be played by itself: its cameras, suns, screen interface and characters steered by input are left out of the big world.'),
  pos: f.vec3([0, 0, 0], 'Where its [0, 0, 0] goes. With a map: the far left corner (2D: bottom left).'),
  reach: f.num(60, 'It is there while a player is closer than this to it. Hide the edge with fog.', { min: 1 }),
  map: f.list('Instead of scene: many areas as a text map, top row first, each character one scene. Space and "." are empty unless the legend has them.'),
  legend: f.obj('{character: scene} for the map.'),
  tile: f.num(40, 'Side of a square of the map.', { min: 1 }),
};
export const MAX_AREAS = 40000;
/** So many squares of a map can be there at once. */
const MAX_HERE = 1000;

/** All areas of a scene as {name, scene, at, reach}, and the map if they are squares of one. Squares of a map are called name_column_row, counted from the top left. */
export function areasOf(scene, flat) {
  const out = [];
  for (const [name, d] of Object.entries(scene?.areas || {})) {
    const at = checkField(AREA.pos, d.pos ?? AREA.pos.d, '', [], {}), reach = d.reach ?? AREA.reach.d;
    if (!d.map) { out.push({ name, scene: d.scene, at, reach }); continue; }
    const t = { rows: d.map, tile: d.tile ?? AREA.tile.d, plane: flat ? 'xy' : 'xz' };
    d.map.forEach((row, r) => [...row].forEach((ch, c) => {
      if (d.legend?.[ch]) out.push({ name: `${name}_${c}_${r}`, map: name, scene: d.legend[ch], at: v.add(at, tileCenter(t, c, r)), reach });
    }));
  }
  return out;
}
export const vec3 = (p) => [p?.[0] || 0, p?.[1] || 0, p?.[2] || 0];

/** Mistakes in the areas of one scene. */
export function checkAreas(bundle, scene, path, errors, ctx) {
  const { areas, entities = {}, settings } = bundle.scenes[scene], flat = settings?.mode === '2d', before = errors.length;
  if (areas === undefined) return;
  if (!areas || typeof areas !== 'object' || Array.isArray(areas)) { errors.push({ path, msg: 'expected {name: {scene, pos, reach}}' }); return; }
  for (const [name, d] of Object.entries(areas)) {
    const at = `${path}.${name}`, bad = (msg, field = '') => errors.push({ path: at + field, msg });
    if (!/^[\w-]+$/.test(name)) bad('area names use letters, digits, - and _');
    if (Object.hasOwn(entities, name)) bad(`there is an entity called "${name}" too; the things in an area are called "${name}/...", so give one of them another name`);
    if (!d || typeof d !== 'object' || Array.isArray(d)) { bad('expected {scene, pos, reach} or {map, legend, tile, pos, reach}'); continue; }
    for (const [k, x] of Object.entries(d)) if (!AREA[k]) bad(`an area has no field "${k}": ${hint(k, Object.keys(AREA))}`, `.${k}`); else checkField(AREA[k], x, `${at}.${k}`, errors, ctx);
    if (!d.scene === !d.map) bad(d.map ? 'has both scene and map; keep one' : 'needs "scene": the name of the scene that lies there, or "map" and "legend" for many');
    if (Array.isArray(d.map)) checkMap(d, bad, bundle);
    for (const s of new Set(d.map ? Object.values(d.legend || {}) : [d.scene])) if (bundle.scenes[s]) checkContent(bundle, s, { scene, flat }, bad);
  }
  if (errors.length > before) return;
  const all = areasOf(bundle.scenes[scene], flat), n = all.length;
  checkNames(all, entities, path, errors);
  for (const [name, { map, tile = AREA.tile.d, reach = AREA.reach.d }] of Object.entries(areas)) {
    const most = map ? Math.min(map.reduce((k, row) => k + row.length, 0), Math.PI * (reach / tile + 1) ** 2) : 0;
    if (most > MAX_HERE) errors.push({ path: `${path}.${name}.reach`, msg: `with a reach of ${reach} and squares of ${tile}, about ${Math.round(most)} areas would be there at once; ${MAX_HERE} is the limit. Use a smaller reach or bigger squares` });
  }
  if (n > MAX_AREAS) errors.push({ path, msg: `${n} areas are more than the ${MAX_AREAS} a scene can have; use bigger ones` });
}
/** Squares of a map are areas with names of their own, which nothing else may have. */
function checkNames(all, entities, path, errors) {
  const seen = new Set();
  for (const { name, map } of all) {
    if (seen.has(name)) { errors.push({ path: `${path}.${name}`, msg: `there are two areas called "${name}", because the squares of a map are called map_column_row; rename the area or the map` }); return; }
    seen.add(name);
    if (map && Object.hasOwn(entities, name)) { errors.push({ path: `${path}.${map}`, msg: `there is an entity called "${name}", which is also the name of a square of this map (map_column_row); give the entity another name` }); return; }
  }
}
function checkMap({ map, legend }, bad, bundle) {
  if (map.some((row) => typeof row !== 'string')) { bad('each row must be a string', '.map'); return; }
  for (const [ch, s] of Object.entries(legend || {})) {
    if ([...ch].length !== 1) bad(`"${ch}" must be a single character`, '.legend');
    if (!bundle.scenes[s]) bad(`no scene called "${s}": ${hint(String(s), Object.keys(bundle.scenes))}`, `.legend.${ch}`);
  }
  for (const ch of new Set(map.join(''))) if (ch !== ' ' && ch !== '.' && !legend?.[ch]) bad(`the map uses "${ch}" but the legend doesn't say which scene that is`, '.legend');
}
function checkContent(bundle, s, { scene, flat }, bad) {
  if (s === scene) bad('a scene can\'t lie in itself');
  else if (bundle.scenes[s].areas) bad(`"${s}" has areas of its own; list them here instead`);
  if ((bundle.scenes[s].settings?.mode === '2d') !== flat) bad(`"${s}" is ${flat ? '3d' : '2d'} and "${scene}" is ${flat ? '2d' : '3d'}; they need the same mode`);
}
