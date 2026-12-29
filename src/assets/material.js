import { f, checkField, hint } from '../core/schema.js';
import { RunbackError } from '../core/world.js';

/** What a mesh's surface can say about itself. The mesh component's own fields win over these. */
export const MATERIAL = {
  color: f.color('#ffffff', 'Multiplies the vertex and texture colours.'),
  texture: f.asset('sprites', '', 'Colour texture.'),
  normal: f.asset('sprites', '', 'Normal map: bumps that catch the light.'),
  surface: f.asset('sprites', '', 'Green is roughness, blue is metalness; both multiply the numbers.'),
  glowMap: f.asset('sprites', '', 'Where it glows, and in which colour.'),
  glowColor: f.any(null, 'Colour of the glow; the base colour without it.'),
  metal: f.num(0, '0 plastic .. 1 metal.', { min: 0, max: 1 }),
  rough: f.num(0.75, '0 mirror .. 1 matte.', { min: 0, max: 1 }),
  glow: f.num(0, 'Self-illumination strength.', { min: 0 }),
  opacity: f.num(1, '0 invisible .. 1 solid.', { min: 0, max: 1 }),
  two: f.bool(false, 'Visible from both sides.'),
};
/** The ones a single part of a mesh may set for itself. */
export const PART_LOOK = ['texture', 'normal', 'surface', 'metal', 'rough', 'glow', 'opacity', 'two'];

/** Problems with the materials and groups of raw triangles, as [{path, msg}]. */
export function checkMaterials(src, bundle, path) {
  const errors = [], list = src.materials ?? src.parts?.map((p) => Object.fromEntries(PART_LOOK.filter((k) => p?.[k] !== undefined).map((k) => [k, p[k]]))) ?? [], at = src.materials ? 'materials' : 'parts';
  if (!Array.isArray(list)) return [{ path: `${path}.materials`, msg: 'materials is a list such as [{"metal": 1, "rough": 0.3}]' }];
  list.forEach((m, i) => { for (const [k, x] of Object.entries(m || {})) if (!MATERIAL[k]) errors.push({ path: `${path}.${at}[${i}].${k}`, msg: `a material has no "${k}": ${hint(k, Object.keys(MATERIAL))}` }); else checkField(MATERIAL[k], x, `${path}.${at}[${i}].${k}`, errors, { assets: bundle }); });
  return errors;
}
/** Groups say which triangles use which material: [[first index, how many, material number]]. */
export function readGroups(src, count) {
  if (!src.materials) return null;
  const groups = src.groups || [[0, count, 0]];
  if (!groups.every((g) => Array.isArray(g) && g.length === 3 && g.every((x) => Number.isInteger(x) && x >= 0) && g[0] % 3 === 0 && g[1] % 3 === 0 && g[0] + g[1] <= count && g[2] < src.materials.length)) throw new RunbackError(`groups are [first index, how many, material number], within ${count} indices and ${src.materials.length} materials`);
  return groups;
}
