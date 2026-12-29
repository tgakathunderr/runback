import { API_DOCS } from '../agent/api-docs.js';
import { COMPONENTS, ENTITY_KEYS } from '../core/components.js';
import { CONFIG, SETTINGS } from '../core/project.js';
import { HOOKS } from '../core/lint.js';
import { SOUND_FIELDS } from '../assets/sound.js';
import { MATERIAL } from '../assets/material.js';
import { f } from '../core/schema.js';
import { PART_FIELDS } from './sample.js';

/**
 * What could come next while somebody writes a script or a data file. It all
 * comes from the tables that check and document the engine, so it can't be
 * out of date. Nothing here touches the page.
 */
const MOST = 60;
const THING = {
  name: 'its name; children are "parent/child"', tags: 'its words', props: 'the settings of its script', state: 'what its script remembers; keep changing data here', pos: '[x, y, z]', rot: 'turn in degrees; a copy, so assign the whole value', scale: '[x, y, z]',
  vel: 'speed of its body or character', grounded: 'true while it stands on something', forward: 'where it faces', worldPos: 'its place in the world', children: 'what hangs on it', parent: 'what it hangs on', root: 'the topmost thing it hangs on', area: 'name of the area it belongs to',
  'child(name)': 'one of its children, or null', 'is(tag)': 'whether it has a tag', 'tag(word)': 'give it a tag', 'untag(word)': 'take a tag away', 'destroy()': 'remove it at the end of the tick', 'send(event, data?)': "call only this one's on.event", 'add(component, data)': 'give it a component', 'remove(component)': 'take a component away', 'lookAt(target)': 'turn towards a place or a thing',
};
const nameOf = (say) => /^[\w$]+/.exec(say)[0], stub = (say) => nameOf(say) + (say[nameOf(say).length] === '(' ? '(' : '');
/** Everything the guide says about one object, such as w or v: [[what it says, explanation], ...]. */
const spoken = (object) => API_DOCS.flatMap(([, rows]) => rows).flatMap(([says, doc]) => says.split(/ \/ |, (?=w\.)/).filter((s) => s.startsWith(`${object}.`)).map((s) => [s.slice(object.length + 1), doc]));
const VECTORS = ['add(a, b)', 'sub(a, b)', 'mul(a, b)', 'cross(a, b)', 'scale(a, s)', 'norm(a)', 'lerp(a, b, t)', 'dot(a, b)', 'dist(a, b)', 'flat(a, b)', 'len(a)'].map((s) => [s, 'vectors are lists, and these return new ones']);
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);

const says = (x) => (x === null || x === undefined || x === '' || (Array.isArray(x) && !x.length) ? '' : ` Usually ${JSON.stringify(x)}.`);
const fieldDoc = (fd) => `${fd.doc}${fd.t === 'one' ? ` ${fd.opts.join(', ')}.` : ''}${says(fd.d)}`;
const fieldRows = (fields) => Object.entries(fields).map(([k, fd]) => [k, fieldDoc(fd)]);
const everyEntity = (bundle) => { const walk = (all, at) => Object.entries(all || {}).flatMap(([n, d]) => [at + n, ...walk(d?.children, `${at}${n}/`)]); return [...new Set(Object.values(bundle.scenes).flatMap((s) => walk(s.entities, '')))]; };
const eventsOf = (bundle) => [...new Set(Object.values(bundle.scripts).flatMap((s) => [...s.matchAll(/\bon\s*=\s*\{([^]*?)\n\}/g)].flatMap((m) => [...m[1].matchAll(/^\s{2}(\w+)\s*\(/gm)].map((x) => x[1]))))];

// --- scripts -------------------------------------------------------------------
const CALLS = [
  [/\bw\.spawn\(\s*$/, (b) => Object.keys(b.prefabs)], [/\bw\.sound\(\s*$/, (b) => Object.keys(b.sounds)], [/\bw\.load\(\s*$/, (b) => Object.keys(b.scenes)], [/\bw\.get\(\s*$/, everyEntity],
  [/\bw\.(?:pressed|held|released|axis)\(\s*$/, (b) => Object.keys(b.config.inputs || { move: 1, jump: 1, action: 1 })], [/(?:\bw\.emit|\.send)\(\s*$|\bw\.after\([^,]*,\s*$/, eventsOf], [/\bfrom\s*$/, (b) => Object.keys(b.scripts).map((n) => `./${n}.js`)],
  [/\bimage\s*=\s*$/, (b) => Object.keys(b.sprites)], [/\banimator\.(?:play|over)\s*=\s*$/, (b) => Object.keys(b.clips)],
];
function inScript(line, bundle) {
  const quoted = /(?:^|[^\\])(['"])([\w./ -]*)$/.exec(line);
  if (quoted && (line.slice(0, line.length - quoted[2].length - 1).split(quoted[1]).length % 2)) {
    const before = line.slice(0, line.length - quoted[2].length - 1), names = CALLS.find(([when]) => when.test(before))?.[1](bundle) || [];
    return { typed: quoted[2], rows: names.map((n) => [n, '']), insert: (s) => s };
  }
  if (line.replace(/(['"`]).*?\1/g, '').includes('//')) return null;
  const hook = /^\s*export\s+function\s+(\w*)$/.exec(line);
  if (hook) return { typed: hook[1], rows: Object.values(HOOKS).map((h) => { const [call, doc] = h.split('): '); return [`${call})`, doc]; }), insert: (s) => `${s} {\n  \n}`, back: 2 };
  const chain = /(?:^|[^\w$.\])])([A-Za-z_$][\w$]*(?:\.[\w$]*)+)$/.exec(line)?.[1].split('.');
  if (!chain) return null;
  const typed = chain.at(-1), [first, component] = chain, comp = own(COMPONENTS, component);
  if (chain.length === 2) return { typed, rows: first === 'w' ? spoken('w') : first === 'v' ? VECTORS : [...Object.entries(THING), ...Object.entries(COMPONENTS).map(([k, c]) => [k, c.doc])], insert: stub, guess: !['w', 'v', 'self', 'other'].includes(first) };
  return chain.length === 3 && comp && first !== 'w' ? { typed, rows: fieldRows(comp.fields), insert: stub } : null;
}

// --- data ------------------------------------------------------------------------
/** The keys around a place in JSON that may be unfinished, and what is typed there: {path, key, isKey, typed, open}. open says that a quote is. */
export function placeIn(text, at) {
  const stack = []; let i = 0;
  for (; i < at; i++) {
    const c = text[i], top = stack.at(-1);
    if (c === '"') {
      let j = i + 1; while (j < text.length && text[j] !== '"' && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      if (j >= at) return where(stack, text.slice(i + 1, at), true);
      if (top && !top.list && !top.value) top.key = text.slice(i + 1, j);
      i = j;
    } else if (c === '{' || c === '[') stack.push({ list: c === '[', key: c === '[' ? '0' : null, value: c === '[' });
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ':' && top) top.value = true;
    else if (c === ',' && top) { if (top.list) top.key = String(Number(top.key) + 1); else Object.assign(top, { key: null, value: false }); }
  }
  return where(stack, /[\w.+-]*$/.exec(text.slice(0, at))[0], false);
}
const where = (stack, typed, open) => { const top = stack.at(-1); return { path: stack.slice(0, -1).map((s) => s.key), key: top?.key ?? null, list: !!top?.list, isKey: !!top && !top.value, typed, open, outside: !top }; };

const PLACE = { prefab: f.asset('prefabs', '', 'Start from this prefab; what is written here changes it.'), parent: f.ref('What it hangs on and moves with.'), tags: f.many(null, 'Words that scripts and other things find it by.'), pos: f.vec3([0, 0, 0], 'Where it is.'), rot: f.vec3([0, 0, 0], 'Turn in degrees.'), scale: f.vec3([1, 1, 1], 'Larger or smaller.'), script: f.asset('scripts', '', 'Behaviour: "name", {"use": "name", ...}, or a list.'), children: f.obj('What hangs on it, by name.'), note: f.str('', 'A remark for whoever works on this next.') };
const ENTITY = { ...Object.fromEntries(ENTITY_KEYS.map((k) => [k, PLACE[k] || f.any(null, '')])), ...Object.fromEntries(Object.entries(COMPONENTS).map(([k, c]) => [k, { t: 'component', doc: c.doc, d: null }])) };
const SCENE = { settings: f.obj('What holds for the whole scene.'), vars: f.obj('What scripts share as w.vars, at the start.'), entities: f.obj('Everything in the scene, by name.'), areas: f.obj('Parts of a big world that come and go.'), note: f.str('', 'A remark.') };
const MESH = { parts: f.list('Shapes put together: [{"shape": "box", "size": [1, 1, 1], "pos": [0, 0, 0]}].'), profile: f.list('Turned like a vase: [[radius, y], ...].'), heights: f.list('Ground: rows of heights.'), tube: f.list('A bent tube: [[x, y, z, radius], ...].'), figure: f.obj('A person: {"height": 1.8, "shirt": "red"}.'), size: f.vec3([20, 1, 20], 'How large the ground is.'), paint: f.list('Rows of letters that colour the ground.'), palette: f.obj('What the letters mean.'), segments: f.int(16, 'Sides of a profile.'), sides: f.int(12, 'Sides of a tube.'), bones: f.obj('Bones that bend it.'), ...MATERIAL };
const SPRITE = { rows: f.list('Pixel art, one text per row; "." is empty.'), frames: f.list('Several pictures, each a list of rows.'), palette: f.obj('Colour of each letter.'), pattern: f.str('', 'A seamless material, such as "wood".'), colors: f.list('Two colours of a pattern.'), cells: f.int(4, 'How often a pattern repeats.'), bumps: f.asset('sprites', '', 'Bumps made from another sprite.'), strength: f.num(1, 'How high the bumps are.'), smooth: f.bool(false, 'Blended when enlarged.') };
const STEP = { play: f.str('', 'Inputs, such as "right:30 jump wait:10".'), until: f.str('', 'Stop as soon as this is true, such as "w.outcome".'), expect: f.any(null, 'What must be true then; one or a list.'), ticks: f.int(0, 'Just wait this long.') };
const TEST = { scene: f.asset('scenes', '', 'Scene it starts in.'), seed: f.int(1, 'Random seed.'), saved: f.obj('What w.saved holds at the start.'), steps: f.list('Several steps, each with play, until and expect.'), ...STEP, note: f.str('', 'What this is for.') };
const CLIP = { length: f.num(1, 'Seconds.'), loop: f.bool(false, 'Starts again at the end.'), tracks: f.obj('{"self.pos": [[0, [0, 0, 0]], [0.5, [0, 1, 0], "inOut"]]}') };

function thing(path) {
  let p = path; while (p[0] === 'children' && p.length > 1) p = p.slice(2);
  if (!p.length) return ENTITY;
  return p.length === 1 ? own(COMPONENTS, p[0])?.fields : null;
}
/** The fields that can stand at a place in a file of a kind. */
function tableAt(dir, path) {
  const flat = { null: CONFIG, sounds: SOUND_FIELDS, sprites: SPRITE, clips: CLIP }[dir];
  if (flat) return path.length ? null : flat;
  if (dir === 'prefabs') return thing(path);
  if (dir === 'meshes') return !path.length ? MESH : path[0] === 'parts' && path.length === 2 ? PART_FIELDS : null;
  if (dir === 'tests') return !path.length ? TEST : path[0] === 'steps' && path.length === 2 ? STEP : null;
  if (dir !== 'scenes') return null;
  return !path.length ? SCENE : path[0] === 'settings' && path.length === 1 ? SETTINGS : path[0] === 'entities' && path.length > 1 ? thing(path.slice(2)) : null;
}
function choices(fd, bundle) {
  if (!fd) return [];
  if (fd.t === 'component') return [];
  if (fd.t === 'bool') return ['true', 'false'].map((s) => [s, '', s]);
  if (fd.t === 'ref') return everyEntity(bundle).map((s) => [s, '']);
  return (fd.t === 'one' ? fd.opts : fd.t === 'asset' ? [...Object.keys(bundle[fd.kind] || {}), ...(fd.extra || [])] : []).map((s) => [s, '']);
}
/** A component may be written as its main field alone: "mesh": "sphere". */
const MAIN = { sprite: 'image', mesh: 'shape', body: 'kind', animator: 'play', sound: 'play', nav: 'target', light: 'kind', zone: 'kind' };
function inData(text, at, dir, bundle) {
  const p = placeIn(text, at); if (p.outside) return null;
  const { typed, open } = p, closed = text[at] === '"';
  if (p.isKey) {
    const table = tableAt(dir, p.path); if (!table) return null;
    const there = open && closed && /^"\s*:/.test(text.slice(at, at + 40));
    return { typed, rows: fieldRows(table), insert: (s) => (there ? s : `${open ? '' : '"'}${s}": `), swallow: closed && !there ? 1 : 0 };
  }
  const table = tableAt(dir, p.path) || (p.list ? tableAt(dir, p.path.slice(0, -1)) : null), key = p.list ? p.path.at(-1) : p.key, fd = table && own(table, key);
  const main = fd?.t === 'component' && MAIN[key] ? COMPONENTS[key].fields[MAIN[key]] : fd, rows = choices(main, bundle);
  return { typed, rows: rows.filter((r) => !(open && r[2])), insert: (s) => (rows.find((r) => r[0] === s)?.[2] && !open ? s : `${open ? '' : '"'}${s}${closed ? '' : '"'}`) };
}

/**
 * Suggestions at a place in a text: {from, to, list: [{text, say, doc, back}]},
 * or null. back is how far before the end of the text the cursor goes. dir is the folder of the file, null for runback.json. Unless asked, a
 * guess about what a name could be is left out.
 */
export function suggestions(text, at, { dir, bundle, asked = false }) {
  const script = dir === 'scripts', x = script ? inScript(text.slice(text.lastIndexOf('\n', at - 1) + 1, at), bundle) : dir === 'texts' ? null : inData(text, at, dir, bundle);
  if (!x || (x.guess && !asked)) return null;
  const low = x.typed.toLowerCase(), starts = x.rows.filter(([s]) => s.toLowerCase().startsWith(low)), rest = low.length > 1 ? x.rows.filter(([s]) => !s.toLowerCase().startsWith(low) && nameLike(s).includes(low)) : [];
  const list = [...starts, ...rest].slice(0, MOST).map(([say, doc]) => ({ text: x.insert(say), say, doc, back: x.back || 0 }));
  return !list.length || (list.length === 1 && list[0].say === x.typed) ? null : { from: at - x.typed.length, to: at + (x.swallow || 0), list };
}
const nameLike = (say) => (/^[\w$/-]+/.exec(say)?.[0] || say).toLowerCase();
