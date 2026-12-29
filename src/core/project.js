import { COMPONENTS, checkEntity, PRIMITIVES } from './components.js';
import { f, checkField, hint, parseColor } from './schema.js';
import { checkAreas } from './areas.js';
import { checkSound } from '../assets/sound.js';
import { getSprite } from '../assets/sprite.js';
import { checkMaterials } from '../assets/material.js';
import { TONES } from '../render/look.js';
import { buildMesh } from '../assets/mesh.js';
import { boneNames } from '../assets/figure.js';
import { BONE_TRACK, BONE_PROPS } from '../systems/clips.js';
import { compileScripts, compileExpr } from './script.js';
import { lintScript } from './lint.js';
import { RULE_PARAMS, RULE_HELP, pathKeys } from '../systems/systems.js';
import { EASE } from './math.js';
import { isAxis, parsePlan, inputsOf } from './input.js';
import { MAX_PLAYERS, isReserved } from './players.js';
import { checkTexts } from './texts.js';

/** File kinds in a project: folder, extension and what goes in them. */
/** Words that can't be part of an app id. */
export const JAVA_WORDS = new Set('abstract assert boolean break byte case catch char class const continue default do double else enum extends false final finally float for goto if implements import instanceof int interface long native new null package private protected public return short static strictfp super switch synchronized this throw throws transient true try void volatile while'.split(' '));
export const KINDS = {
  scene: { dir: 'scenes', doc: 'A level: {settings, vars, entities: {name: {...}}}, and areas for big worlds' },
  prefab: { dir: 'prefabs', doc: 'A reusable entity definition; may have children and extend another prefab' },
  script: { dir: 'scripts', ext: '.js', doc: 'Behaviour code' },
  sprite: { dir: 'sprites', doc: 'Pixel art in text, a procedural pattern, or a .png' },
  mesh: { dir: 'meshes', doc: 'Geometry: parts, profile, heights or raw triangles' },
  sound: { dir: 'sounds', doc: 'A synthesised effect or tune, or a recording' },
  clip: { dir: 'clips', doc: 'Animation: {length, loop, tracks: {"child.rot": [[time, value], ...]}}' },
  text: { dir: 'texts', doc: 'What the game says in one language, by name: texts/en.json, texts/de.json' },
  test: { dir: 'tests', doc: 'A scripted playthrough with expectations' },
};
export const emptyBundle = () => ({ config: {}, ...Object.fromEntries(Object.values(KINDS).map((k) => [k.dir, {}])) });

export const SETTINGS = {
  mode: f.one(['3d', '2d'], '3d', '2d locks everything to the x/y plane and draws unlit sprites.'),
  gravity: f.any([0, -20, 0], 'Number (y) or [x, y, z]. 0 in 2D means top-down.'),
  sky: f.any(null, 'Background colour, or {top, bottom, clouds: 0..1, stars: 0..1, sun: true}. In 3D, bottom is the horizon, and the sky is what shiny things reflect.'),
  effects: f.any(null, 'Finishing touches: {bloom: 0.5, ao: 1, reflections: 1, exposure: 1, tone: "natural" | "film" | "none", vignette: 0, saturation: 1, contrast: 1}. 3D scenes have soft glow and corner shading unless this is false; 2D scenes only have what you list.'),
  ambient: f.num(0.4, 'Light that reaches everywhere.', { min: 0 }),
  bounce: f.num(0, 'Light that surfaces pass on to each other: 1 is natural, 2 is strong. Coloured walls tint what is near them, rooms are lit through their windows, and glowing things light their surroundings. 3D only.', { min: 0, max: 2 }),
  fog: f.obj('{color, near, far}'),
  killY: f.num(-100, 'Moving things that fall below this height are destroyed.'),
};
export const CONFIG = {
  name: f.str('', 'Title.'), main: f.str('main', 'First scene.'), fps: f.int(60, 'Simulation ticks per second.', { min: 10, max: 240 }), seed: f.int(1, 'Random seed.'),
  size: f.vec2([960, 540], 'Design resolution in pixels.'), inputs: f.obj('{jump: ["Space"], move: {up, down, left, right}} using KeyboardEvent codes'),
  players: f.int(1, 'How many can play together, up to 8.', { min: 1, max: MAX_PLAYERS }), keys: f.obj('Keys for further players at the same keyboard: {"2": {"move": {...}, "jump": ["Enter"]}}'),
  icon: f.str('', 'Sprite for the icon of installed games. Empty: a picture of the first scene.'), id: f.str('', 'Identifier of the game in app stores, such as com.example.mygame.'),
  language: f.str('', 'Language the game is written in, whose texts/ file has everything. Default: en, or the only one there is.'),
  server: f.str('', 'Address of the runback host that exported copies connect to, such as wss://play.example.com. Empty: wherever the page came from.'),
};
const SCENE_KEYS = ['settings', 'vars', 'entities', 'areas', 'note'];

/** Every distinct animator condition in a project. */
export function animatorRules(bundle) {
  const out = new Set(), walk = (d) => {
    if (!d || typeof d !== 'object') return;
    for (const r of d.animator?.rules || []) if (typeof r?.when === 'string') out.add(r.when);
    Object.values(d.children || {}).forEach(walk);
  };
  for (const s of Object.values(bundle.scenes)) Object.values(s.entities || {}).forEach(walk);
  Object.values(bundle.prefabs).forEach(walk);
  return [...out];
}

/** Every authoring problem in a bundle, as {path, msg}. Nothing is executed except script module bodies. */
export function checkProject(bundle, host) {
  const errors = [], ctx = { assets: bundle };
  const keys = (obj, spec, path) => {
    for (const [k, x] of Object.entries(obj || {})) if (!spec[k]) errors.push({ path: `${path}.${k}`, msg: `unknown setting "${k}": ${hint(k, Object.keys(spec))}` });
    else checkField(spec[k], x, `${path}.${k}`, errors);
  };
  keys(bundle.config, CONFIG, 'runback.json');
  for (const [n, d] of Object.entries(bundle.config.inputs || {})) {
    if (isReserved(n)) errors.push({ path: `runback.json.inputs.${n}`, msg: `"${n}" already means something in input plans; pick another name` });
    const lists = isAxis(d) ? Object.values(d || {}) : [d];
    if (isAxis(d) && !['up', 'down', 'left', 'right'].some((k) => k in (d || {}))) errors.push({ path: `runback.json.inputs.${n}`, msg: 'use a list of key codes, or {up, down, left, right} lists' });
    if (lists.some((l) => !Array.isArray(l) || l.some((c) => typeof c !== 'string'))) errors.push({ path: `runback.json.inputs.${n}`, msg: 'key codes must be lists of strings such as ["Space"]' });
  }
  checkKeys(bundle.config, errors);
  const { icon, id } = bundle.config;
  if (icon && !bundle.sprites[icon]) errors.push({ path: 'runback.json.icon', msg: `no sprite called "${icon}": ${hint(icon, Object.keys(bundle.sprites))}` });
  if (id && !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(id)) errors.push({ path: 'runback.json.id', msg: 'write at least two words of small letters and digits joined by dots, such as "com.example.mygame"' });
  const taken = id && id.split('.').find((part) => JAVA_WORDS.has(part));
  if (taken) errors.push({ path: 'runback.json.id', msg: `"${taken}" is a word that Java keeps for itself, so Android can't use it; pick another` });
  if (bundle.config.server && !/^wss?:\/\/[\w.-]+(:\d+)?(\/[\w./-]*)?$/.test(bundle.config.server)) errors.push({ path: 'runback.json.server', msg: 'write the address of a runback host, such as "wss://play.example.com"' });
  if (bundle.config.main && !bundle.scenes[bundle.config.main]) errors.push({ path: 'runback.json.main', msg: `no scene called "${bundle.config.main}": ${hint(bundle.config.main, Object.keys(bundle.scenes))}` });
  for (const [n, s] of Object.entries(bundle.scenes)) {
    const p = `scenes/${n}.json`;
    for (const k of Object.keys(s)) if (!SCENE_KEYS.includes(k)) errors.push({ path: `${p}.${k}`, msg: COMPONENTS[k] || SETTINGS[k] ? `"${k}" belongs inside ${SETTINGS[k] ? 'settings' : 'entities'}` : `unknown key: ${hint(k, SCENE_KEYS)}` });
    keys(s.settings, SETTINGS, `${p}.settings`);
    checkLook(s.settings, `${p}.settings`, errors);
    const names = Object.keys(s.entities || {}), specs = {};
    for (const [e, d] of Object.entries(s.entities || {})) {
      if (!/^[\w-]+$/.test(e)) errors.push({ path: `${p}.entities.${e}`, msg: 'entity names use letters, digits, - and _' });
      const spec = checkEntity(d, `${p}.entities.${e}`, errors, ctx);
      specs[e] = spec;
    }
    checkParents(specs, `${p}.entities`, errors);
    checkAreas(bundle, n, `${p}.areas`, errors, ctx);
  }
  for (const [n, d] of Object.entries(bundle.prefabs)) checkEntity(d, `prefabs/${n}.json`, errors, ctx);
  for (const n of Object.keys(bundle.sprites)) attempt(`sprites/${n}`, errors, () => getSprite(bundle, n));
  for (const [n, m] of Object.entries(bundle.meshes)) {
    if (PRIMITIVES.includes(n)) errors.push({ path: `meshes/${n}.json`, msg: 'that name is a built-in primitive; pick another' });
    if (!MESH_KINDS.some((k) => m[k])) errors.push({ path: `meshes/${n}.json`, msg: `needs one of ${MESH_KINDS.join(', ')}` });
    else attempt(`meshes/${n}.json`, errors, () => {
      errors.push(...checkMaterials(m, bundle, `meshes/${n}.json`));
      const g = buildMesh(m);
      if (![...g.positions].every(Number.isFinite)) throw new Error('has missing or non-numeric coordinates');
      if (g.indices.some((i) => i >= g.positions.length / 3)) throw new Error('an index points past the last vertex');
    });
  }
  for (const [n, s] of Object.entries(bundle.sounds)) checkSound(s, `sounds/${n}.json`, errors);
  const allBones = [...new Set(Object.values(bundle.meshes).flatMap(boneNames))];
  for (const [n, c] of Object.entries(bundle.clips)) {
    if (!c.tracks || typeof c.tracks !== 'object') {
      errors.push({ path: `clips/${n}.json`, msg: 'needs tracks: {"child.rot": [[time, value], ...]}' });
      continue;
    }
    for (const [t, k] of Object.entries(c.tracks)) {
      if (!t.includes('.')) errors.push({ path: `clips/${n}.json.tracks.${t}`, msg: 'a track is named "<child or self>.<property>", e.g. "self.pos" or "arm.rot"' });
      attempt(`clips/${n}.json.tracks.${t}`, errors, () => {
        pathKeys(t);
        checkBoneTrack(t, allBones);
        if (!Array.isArray(k) || !k.length || k.some((x) => !Array.isArray(x) || typeof x[0] !== 'number' || x[1] === undefined)) throw new Error('keys look like [[0, [0,0,0]], [0.5, [30,0,0]]]');
        const odd = k.find((x) => x[2] !== undefined && !Object.hasOwn(EASE, x[2]));
        if (odd) throw new Error(`no easing "${odd[2]}": ${hint(String(odd[2]), Object.keys(EASE))}`);
      });
    }
  }
  const guard = host?.guard || ((fn) => fn()); // a condition may never come to an end
  attempt('animator.rules', errors, () => guard(() => { for (const r of animatorRules(bundle)) attempt('animator.rules', errors, () => tryRule(r)); }));
  for (const [n, t] of Object.entries(bundle.tests)) attempt(`tests/${n}.json`, errors, () => {
    for (const s of testSteps(t)) if (s.play !== undefined) parsePlan(s.play, bundle.config);
    if (t.saved !== undefined && (!t.saved || typeof t.saved !== 'object' || Array.isArray(t.saved))) throw new Error('saved is what w.saved holds at the start, such as {"level": 3}');
    if (t.scene && !bundle.scenes[t.scene]) throw new Error(`no scene called "${t.scene}": ${hint(t.scene, Object.keys(bundle.scenes))}`);
  });
  const warnings = [];
  checkTexts(bundle, errors, warnings);
  for (const [n, s] of Object.entries(bundle.sprites)) {
    const lent = s.palette ? borrowed(s) : [];
    if (lent.length) warnings.push({ path: `sprites/${n}.json`, msg: `${lent.map((c) => `"${c}"`).join(', ')} ${lent.length > 1 ? 'are' : 'is'} not in its palette, so the built-in colour is used` });
  }
  for (const [n, src] of Object.entries(bundle.scripts)) for (const l of lintScript(n, src)) (l.level === 'error' ? errors : warnings).push(l);
  if (!Object.keys(bundle.scripts).length) return { errors, warnings };
  const world = { random: () => 0, time: 0, api: { log() {} } };
  errors.push(...compileScripts(bundle.scripts, () => world, host).errors);
  return { errors, warnings };
}
/** Keys for further players name a player and actions the game has. */
function checkKeys(config, errors) {
  const defs = inputsOf(config);
  for (const [n, map] of Object.entries(config.keys || {})) {
    if (!(Number(n) >= 1 && Number(n) <= (config.players || 1))) errors.push({ path: `runback.json.keys.${n}`, msg: `keys are listed by player number, and this game is for ${config.players || 1}` });
    for (const k of Object.keys(map || {})) if (!defs[k]) errors.push({ path: `runback.json.keys.${n}.${k}`, msg: `no action called "${k}": ${hint(k, Object.keys(defs))}` });
  }
}
const SKY = { top: f.color('', ''), bottom: f.color('', ''), clouds: f.num(0, '', { min: 0, max: 1 }), stars: f.num(0, '', { min: 0, max: 1 }), sun: f.bool(true, '') }, UNIT = { min: 0, max: 4 };
const EFFECTS = { bloom: f.num(0.5, '', UNIT), ao: f.num(1, '', UNIT), reflections: f.num(1, '', { min: 0, max: 1 }), exposure: f.num(1, '', { min: 0, max: 20 }), tone: f.one(TONES, 'natural', ''), vignette: f.num(0, '', { min: 0, max: 1 }), saturation: f.num(1, '', UNIT), contrast: f.num(1, '', UNIT) };
/** Sky and effects are either simple values or small tables of their own. */
function checkLook(settings, path, errors) {
  const { sky, effects } = settings || {}, table = (x, spec, at) => { for (const [k, y] of Object.entries(x)) if (!spec[k]) errors.push({ path: `${at}.${k}`, msg: `unknown setting "${k}": ${hint(k, Object.keys(spec))}` }); else checkField(spec[k], y, `${at}.${k}`, errors); };
  if (sky && !parseColor(sky)) {
    if (typeof sky !== 'object' || Array.isArray(sky) || (!sky.top && !sky.bottom)) errors.push({ path: `${path}.sky`, msg: 'expected a colour, or {top, bottom} colours' });
    else table(sky, SKY, `${path}.sky`);
  }
  if (effects === null || effects === undefined || effects === false) return;
  if (typeof effects !== 'object' || Array.isArray(effects)) errors.push({ path: `${path}.effects`, msg: 'expected false, or a table such as {"bloom": 0.5, "exposure": 1.2}' });
  else table(effects, EFFECTS, `${path}.effects`);
}
const MESH_KINDS = ['parts', 'figure', 'profile', 'heights', 'tube', 'positions'];
function checkBoneTrack(track, bones) {
  const m = track.match(BONE_TRACK);
  if (!m && !track.startsWith('bone:')) return;
  if (!m || !BONE_PROPS.includes(m[2])) throw new Error('a bone track is "bone:<name>." followed by rot, pos, scale or q, e.g. "bone:arm_l.rot"');
  if (!bones.includes(m[1])) throw new Error(`no mesh has a bone called "${m[1]}": ${hint(m[1], bones)}`);
}
/** Every parent must exist, and following parents must lead out. */
function checkParents(specs, path, errors) {
  const names = Object.keys(specs), find = (name) => {
    const [root, ...rest] = name.split('/');
    return rest.reduce((s, k) => s?.children?.[k], Object.hasOwn(specs, root) ? specs[root] : null);
  };
  for (const e of names) {
    const { parent } = specs[e], seen = [e];
    if (!parent) continue;
    if (!find(parent)) { errors.push({ path: `${path}.${e}.parent`, msg: `no entity called "${parent}": ${hint(parent, names)}` }); continue; }
    for (let up = parent.split('/')[0]; up; up = specs[up]?.parent?.split('/')[0]) {
      if (up === e) { errors.push({ path: `${path}.${e}.parent`, msg: `goes in a circle: ${[...seen, up].join(' > ')}` }); break; }
      if (seen.includes(up)) break;
      seen.push(up);
    }
  }
}
/** Evaluate a rule once with nothing happening. Only names that don't exist are mistakes; missing data may arrive later. */
function tryRule(src) {
  const fn = compileExpr(src, {}, RULE_PARAMS);
  try { fn(0, 0, false, {}, {}, { state: {}, props: {}, vel: [0, 0, 0], pos: [0, 0, 0], tags: [] }); } catch (e) {
    if (e instanceof ReferenceError) throw new Error(`"${src}": ${e.message}. ${RULE_HELP}`);
  }
}
/** Letters a sprite uses that only the built-in palette defines. */
const borrowed = (s) => [...new Set((Array.isArray(s.frames) ? s.frames : [s.rows || []]).flat().join(''))].filter((c) => !'. '.includes(c) && !(c in s.palette));
function attempt(path, errors, fn) { try { fn(); } catch (e) { errors.push({ path, msg: e.message }); } }

/** Tests are {scene, seed, saved, steps: [{play, until, expect}]}, or the single-step shorthand without steps. */
export const testSteps = (t) => t.steps || [{ play: t.play, until: t.until, ticks: t.ticks, expect: t.expect }];

/** JSON on one line, or null as soon as it gets longer than most. */
function oneLine(x, most = Infinity) {
  if (x === null || typeof x !== 'object') return JSON.stringify(x) ?? 'null';
  const list = Array.isArray(x), parts = [];
  let left = most - 2;
  for (const [k, value] of list ? x.entries() : Object.entries(x)) {
    if (!list && value === undefined) continue;
    const name = list ? '' : `${JSON.stringify(k)}: `, text = left < 0 ? null : oneLine(value, left - name.length);
    if (text === null) return null;
    parts.push(name + text); left -= name.length + text.length + (parts.length > 1 ? 2 : 0);
  }
  return left < 0 ? null : list ? `[${parts.join(', ')}]` : `{${parts.join(', ')}}`;
}
const WIDTH = 110;
/** JSON that stays readable: short values on one line, long ones broken up. */
export function pretty(x, indent = '') {
  const numbers = Array.isArray(x) && x.every((v) => typeof v === 'number'), one = numbers ? oneLine(x) : oneLine(x, WIDTH - indent.length);
  if (x === null || typeof x !== 'object') return oneLine(x);
  if (one !== null && (indent !== '' || Array.isArray(x))) return one;
  const next = `${indent}  `;
  if (Array.isArray(x)) return `[\n${x.map((v) => next + pretty(v, next)).join(',\n')}\n${indent}]`;
  const body = Object.entries(x).filter(([, v]) => v !== undefined).map(([k, v]) => `${next}${JSON.stringify(k)}: ${pretty(v, next)}`);
  return body.length ? `{\n${body.join(',\n')}\n${indent}}` : '{}';
}
