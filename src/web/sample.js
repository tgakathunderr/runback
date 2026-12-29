import { f } from '../core/schema.js';
import { PRIMITIVES } from '../core/components.js';
import { MATERIAL, PART_LOOK } from '../assets/material.js';
import { SOUND_FIELDS } from '../assets/sound.js';
import { isDrawn } from './pixels.js';

/**
 * What the studio shows for a file besides its text: small scenes that hold
 * only one thing. Nothing here touches the page.
 */
const PAPER = '#39403c', AMBIENT = 0.75;
/** What one part of a model can say about itself. */
export const PART_FIELDS = {
  shape: f.one([...PRIMITIVES, 'tube'], 'box', 'Its form.'), size: f.vec3([1, 1, 1], 'Full extents.'), pos: f.vec3([0, 0, 0], 'Where its middle is.'), rot: f.vec3([0, 0, 0], 'Turn in degrees.'), color: f.color('#ffffff', 'Its colour.'),
  tile: f.vec2([1, 1], 'How often its texture repeats.'), bone: f.any(null, 'Bone it hangs on, or a list of them.'), path: f.list('Points of a tube: [[x, y, z, radius], ...].'), sides: f.int(12, 'Sides of a tube or sphere.', { min: 3, max: 64 }),
  ...Object.fromEntries(PART_LOOK.map((k) => [k, MATERIAL[k]])),
};
const FOLDERS = { meshes: 'model', prefabs: 'thing', clips: 'clip', sounds: 'sound', sprites: 'sprite', tests: 'run' };

export const folderOf = (file) => (file.includes('/') ? file.split('/')[0] : null);
export const nameIn = (file) => file.replace(/^.*\//, '').replace(/\.\w+$/, '');
/** What a file is shown as: model, thing, clip, sound, sprite or run; nothing for the others. */
export const kindOf = (file) => FOLDERS[folderOf(file)] || '';
/** The bundle as it would be with this text in a file, or null as long as the text can't be read. */
export function withDraft(bundle, file, text) {
  const dir = folderOf(file), name = nameIn(file);
  if (file.endsWith('.js')) return { ...bundle, scripts: { ...bundle.scripts, [name]: text } };
  try {
    const x = JSON.parse(text); if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
    const own = bundle[dir]?.[name], data = own?.png || own?.audio ? { ...own, ...x } : x;
    return dir ? { ...bundle, [dir]: { ...bundle[dir], [name]: data } } : { ...bundle, config: x };
  } catch { return null; }
}

const isFlat = (bundle) => bundle.scenes[bundle.config.main || 'main']?.settings?.mode === '2d';
/** A bundle whose only scene holds these entities. Scripts, tests and sounds of the game stay out of it. */
const stage = (bundle, entities, flat) => ({
  ...bundle, scripts: {}, tests: {}, areas: {}, config: { size: [640, 480], main: 'sample', name: 'sample' },
  scenes: { sample: { settings: { mode: flat ? '2d' : '3d', gravity: 0, sky: PAPER, ambient: AMBIENT, effects: false, killY: -1e6 }, entities } },
});
/** An entity without what makes it act: its script, sound and so on. */
function still(def) {
  if (!def || typeof def !== 'object') return def;
  const { script: _, sound: __, life: ___, nav: ____, camera: _____, ...rest } = def;
  return rest.children ? { ...rest, children: Object.fromEntries(Object.entries(rest.children).map(([k, d]) => [k, still(d)])) } : rest;
}
const quiet = (bundle) => ({ ...bundle, prefabs: Object.fromEntries(Object.entries(bundle.prefabs).map(([k, d]) => [k, still(d)])) });

const PART = 'part-';
export const partIndex = (name) => (String(name).startsWith(PART) ? Number(name.slice(PART.length)) : null);
export const partName = (i) => `${PART}${i}`;
const isPlain = (p) => PRIMITIVES.includes(p.shape || 'box') && !p.sides;
/** A model as a scene in which every part is a thing of its own, so that hands can move it. Models of another kind are one thing. */
export function modelSample(bundle, name) {
  const src = bundle.meshes[name];
  if (!Array.isArray(src?.parts) || src.bones || !src.parts.every((p) => p && typeof p === 'object')) return stage(bundle, { model: { mesh: name } }, false);
  const odd = {}, entities = {}, look = Object.fromEntries(Object.keys(MATERIAL).filter((k) => k !== 'color' && src[k] !== undefined && k !== 'glowMap' && k !== 'glowColor').map((k) => [k, src[k]]));
  src.parts.forEach((p, i) => {
    const { pos = [0, 0, 0], rot = [0, 0, 0], size, bone: _, ...rest } = p, id = partName(i);
    if (isPlain(p)) { const { shape = 'box', color = '#ffffff', sides: __, path: ___, ...own } = rest; entities[id] = { pos, rot, mesh: { ...look, ...own, shape, color, ...(size === undefined ? {} : { size }) } }; return; }
    odd[id] = { parts: [{ ...rest, ...(size === undefined ? {} : { size }) }] }; entities[id] = { pos, rot, mesh: { ...look, shape: id } };
  });
  return stage({ ...bundle, meshes: { ...bundle.meshes, ...odd } }, entities, false);
}
export const thingSample = (bundle, name) => stage(quiet(bundle), { thing: { prefab: name } }, isFlat(bundle));

const plays = (def, clip) => !!def && typeof def === 'object' && ((typeof def.animator === 'string' ? def.animator : def.animator?.play) === clip || def.animator?.over === clip || (def.animator?.rules || []).some((r) => r?.play === clip) || Object.values(def.children || {}).some((c) => plays(c, clip)));
const isAnimated = (def) => !!def && typeof def === 'object' && (!!def.animator || Object.values(def.children || {}).some(isAnimated));
const playing = (def, clip) => (def.animator ? { ...def, animator: { play: clip } } : { ...def, children: Object.fromEntries(Object.entries(def.children || {}).map(([k, c]) => [k, isAnimated(c) ? playing(c, clip) : c])) });
/** Somebody who plays a clip: whoever does in the game, else a figure for clips that move bones. Null when nobody can. */
export function clipSample(bundle, clip) {
  const all = [...Object.values(bundle.prefabs), ...Object.values(bundle.scenes).flatMap((s) => Object.values(s.entities || {}))], who = all.find((d) => plays(d, clip));
  if (who) return stage(quiet(bundle), { thing: { ...playing(still(who), clip), pos: [0, 0, 0] } }, isFlat(bundle));
  const tracks = Object.keys(bundle.clips[clip]?.tracks || {});
  if (tracks.some((t) => t.startsWith('bone:'))) return stage({ ...bundle, meshes: { ...bundle.meshes, sampleFigure: { figure: {} } } }, { thing: { mesh: 'sampleFigure', animator: clip } }, false);
  return tracks.length && tracks.every((t) => /^self\.(pos|rot|scale)/.test(t)) ? stage(bundle, { thing: { mesh: 'box', animator: clip } }, false) : null;
}
/** What to put on the stage for a file: {bundle, moves}, where moves says that it has to run to be seen. Null for nothing. */
export function sampleOf(bundle, file) {
  const name = nameIn(file), kind = kindOf(file);
  if (kind === 'model') return { bundle: modelSample(bundle, name), moves: false };
  if (kind === 'thing') return { bundle: thingSample(bundle, name), moves: true };
  const clip = kind === 'clip' && clipSample(bundle, name);
  return clip ? { bundle: clip, moves: true } : null;
}

const filled = (x) => x !== undefined && x !== null;
const table = (key, title, doc, fields, data, more = {}) => ({ key, title, doc, rows: Object.entries(fields).map(([k, field]) => ({ key: k, field, value: data[k] ?? field.d, own: filled(data[k]), set: filled(data[k]) })), ...more });
/** Groups of fields for a file, like those of panel.js. part is the one part of a model that is chosen. */
export function fieldsOf(bundle, file, part = null) {
  const kind = kindOf(file), src = bundle[folderOf(file)]?.[nameIn(file)];
  if (!src) return [];
  if (kind === 'sound') return [table('', 'Sound', 'How it sounds.', src.audio ? { volume: SOUND_FIELDS.volume, loop: SOUND_FIELDS.loop } : SOUND_FIELDS, src)];
  if (kind === 'model') {
    const one = Number.isInteger(part) && src.parts?.[part], shown = one && { ...one, size: typeof one.size === 'number' ? Array(3).fill(one.size) : one.size, rot: typeof one.rot === 'number' ? [0, 0, one.rot] : one.rot };
    return [...(one ? [table(`parts.${part}`, `Part ${part + 1}`, 'One of the shapes it is put together from.', PART_FIELDS, shown)] : []), table('', 'Whole model', 'What holds for every part that says nothing else.', MATERIAL, src)];
  }
  if (kind === 'sprite' && !isDrawn(src) && !src.png) return [table('', 'Pattern', 'How it is made.', { pattern: f.str('', 'A seamless material, such as "wood".'), colors: f.list('Two colours.'), cells: f.int(4, 'How often it repeats.', { min: 1 }), strength: f.num(1, 'How high bumps are.', { min: 0 }), smooth: f.bool(false, 'Blended when enlarged.') }, src)];
  if (kind === 'clip') return [table('', 'Clip', 'How it runs.', { length: f.num(1, 'Seconds.', { min: 0 }), loop: f.bool(false, 'Starts again at the end.') }, src)];
  return [];
}
/** A description with one value changed. path is "" or "parts.3"; null takes the value away. */
export function altered(src, path, key, value) {
  const [k, ...rest] = path ? path.split('.') : [];
  if (k !== undefined) return Array.isArray(src) ? src.map((x, i) => (String(i) === k ? altered(x, rest.join('.'), key, value) : x)) : { ...src, [k]: altered(src[k], rest.join('.'), key, value) };
  const { [key]: _, ...others } = src;
  return value === null ? others : { ...src, [key]: value };
}
/** A model after hands moved some of its parts: moves are [{name, list: [[component, key, value]]}]. */
export function rearranged(src, moves) {
  return moves.reduce((s, { name, list }) => { const i = partIndex(name); return i === null || !s.parts?.[i] ? s : list.reduce((x, [group, key, value]) => (key === 'scale' ? altered(x, `parts.${i}`, 'size', scaledSize(s.parts[i], value)) : group === '' || key === 'size' ? altered(x, `parts.${i}`, key, value) : x), s); }, src);
}
const scaledSize = ({ size = [1, 1, 1] }, by) => (typeof size === 'number' ? [size, size, size] : size).map((x, k) => Math.round(x * by[k] * 1000) / 1000);

/** What a new file of a folder starts out as. */
export function freshText(folder, { scene = 'main', seed = 1, plan = '' } = {}) {
  const data = {
    scenes: { settings: {}, entities: { ground: { pos: [0, -0.5, 0], mesh: { size: [20, 1, 20], color: '#7a9a6a' }, body: 'static' }, sun: { light: 'sun' }, eye: { pos: [0, 6, 10], camera: { look: [0, 0, 0] } } } }, prefabs: { mesh: { shape: 'box', color: 'orange' }, body: 'dynamic' },
    meshes: { parts: [{ shape: 'cylinder', size: [0.3, 1, 0.3], pos: [0, 0.5, 0], color: '#8d5a3a' }, { shape: 'sphere', size: [1.2, 1.2, 1.2], pos: [0, 1.4, 0], color: '#30a46c' }] }, sprites: { palette: { a: '#f76b15', b: '#7a2e0b' }, rows: ['..bbbb..', '.baaaab.', 'baaaaaab', 'baaaaaab', 'baaaaaab', 'baaaaaab', '.baaaab.', '..bbbb..'] },
    sounds: { wave: 'square', freq: 440, to: 880, time: 0.2 }, clips: { length: 1, loop: true, tracks: { 'self.pos': [[0, [0, 0, 0]], [0.5, [0, 0.5, 0], 'inOut'], [1, [0, 0, 0], 'inOut']] } }, texts: {}, tests: { scene, seed, play: plan || 'wait:60', expect: 'w.tick > 0' },
  };
  return folder === 'scripts' ? 'export const props = { speed: 1 };\n\nexport function update(self, w, dt) {\n  self.rot = [0, w.time * 90 * self.props.speed, 0];\n}\n' : data[folder] || {};
}
