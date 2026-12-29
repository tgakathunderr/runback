import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RunbackError } from '../core/world.js';
import { hint } from '../core/schema.js';
import { normalizeScripts } from '../core/components.js';
import { Project } from './project.js';
import { showcase } from './showcase.js';
import { freshName } from '../web/source.js';

const LIBRARY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'library');
/** When a name stands for several things, the one people mean. */
const ORDER = ['prefabs', 'scenes', 'scripts', 'meshes', 'sprites', 'sounds', 'clips'], MOST_SHOWN = 24;
const dirOf = (file) => file.split('/')[0], nameOf = (file) => file.split('/')[1].replace(/\.\w+$/, '');

/**
 * Ready-made things for games: a Runback project that comes with the engine,
 * from which single things are copied into another project together with
 * whatever they need. library.json says what there is.
 */
export class Library {
  constructor(dir = LIBRARY) { this.dir = dir; this.shelf = null; }
  get project() { return this.open().project; }
  get items() { return this.open().items; }
  open() {
    if (this.shelf) return this.shelf;
    const project = new Project(this.dir), groups = JSON.parse(fs.readFileSync(path.join(this.dir, 'library.json'), 'utf8'));
    const file = (id) => [`${id}.json`, `${id}.js`].find((f) => project.texts.has(f)) || id;
    const items = Object.entries(groups).flatMap(([group, { flat = false, items: all }]) => Object.entries(all).map(([id, about]) => ({ id, file: file(id), dir: dirOf(id), name: nameOf(id), about, group, flat })));
    return (this.shelf = { project, groups, items });
  }

  /** Those whose name, group or description has every one of these words, best matches first. */
  find(words = '') {
    const all = words.toLowerCase().split(/[\s,]+/).filter(Boolean), score = (i) => all.reduce((n, w) => { const s = w.replace(/s$/, ''); return n + (i.name === w || i.name === s ? 4 : i.name.includes(s) ? 2 : `${i.group} ${i.dir} ${i.about}`.toLowerCase().includes(s) ? 1 : -1000); }, 0);
    return this.items.map((i) => [score(i), i]).filter(([n]) => n >= 0).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
  }
  /** One of them by name, such as "oak" or "sounds/coin". */
  get(name) {
    const clean = String(name).replace(/\.\w+$/, ''), found = this.items.filter((i) => i.id === clean || i.name === clean).sort((a, b) => ORDER.indexOf(a.dir) - ORDER.indexOf(b.dir))[0];
    if (!found) throw new RunbackError(`the library has no "${name}": ${hint(clean, this.items.map((i) => (clean.includes('/') ? i.id : i.name)))}`);
    return found;
  }

  /** The files something needs besides its own, wherever they are named. */
  needs(file, seen = new Set([file])) {
    for (const f of this.named(file)) if (!seen.has(f)) { seen.add(f); this.needs(f, seen); }
    return [...seen].filter((f) => f !== file);
  }
  named(file) {
    const { texts } = this.project, text = texts.get(file), out = new Set(), has = (dirs, name) => { for (const d of dirs) { const f = `${d}/${name}.${d === 'scripts' ? 'js' : 'json'}`; if (texts.has(f)) out.add(f); } };
    if (file.endsWith('.js')) {
      for (const [, name] of text.matchAll(/from '\.\/([\w-]+)\.js'/g)) has(['scripts'], name);
      for (const [, call, name] of text.matchAll(/w\.(sound|spawn)\(\s*'([\w-]+)'/g)) has([call === 'sound' ? 'sounds' : 'prefabs'], name);
      const props = /export const props = \{(.*?)\};/s.exec(text)?.[1] || '';
      for (const [, name] of props.matchAll(/'([\w-]+)'/g)) has(['sounds', 'prefabs'], name);
      return out;
    }
    const src = JSON.parse(text), bent = Object.keys(src.tracks || {}).filter((k) => k.startsWith('bone:')).map((k) => k.slice(5).split('.')[0]);
    if (bent.length) has(['meshes'], this.withBones(bent));
    walk(src, (key, x, above) => {
      if (key === 'script') for (const { use, ...props } of normalizeScripts(x)) { has(['scripts'], use); for (const p of Object.values(props)) if (typeof p === 'string') has(['sounds', 'prefabs'], p); }
      if (typeof x !== 'string') return;
      if (key === 'prefab') has(['prefabs'], x);
      if (key === 'mesh' || key === 'shape') has(['meshes'], x);
      if (['texture', 'normal', 'surface', 'glowMap', 'image', 'bumps', 'sprite'].includes(key)) has(['sprites'], x);
      if (key === 'sound' || (key === 'play' && above === 'sound')) has(['sounds'], x);
      if (key === 'play' || key === 'over') has(['clips'], x);
      if (key === 'scene') has(['scenes'], x);
    });
    return out;
  }

  /** A clip that moves bones comes with a model that has them. */
  withBones(names) { return Object.keys(this.project.bundle.meshes).find((m) => names.every((n) => this.project.bundle.meshes[m].bones?.[n])); }

  /** What to write into a project so that it has these. Files of its own that differ are kept. {changes, kept, items}. */
  plan(target, names, as) {
    if (!names.some(Boolean)) throw new RunbackError('say what to take, such as ["oak", "coin"]');
    if (as && !/^[\w-]+$/.test(as)) throw new RunbackError(`"${as}" can't be a name; use letters, digits, _ and -`);
    if (as && names.length > 1) throw new RunbackError('"as" gives one thing another name, so take that one by itself');
    const items = names.map((n) => this.get(n)), changes = new Map(), kept = [];
    const put = (file, to = file) => {
      const text = this.project.texts.get(file), now = target.texts.get(to);
      if (now === undefined) { changes.set(to, { file: to, text }); return true; }
      return now === text;
    };
    for (const i of items) {
      const to = as ? `${i.dir}/${as}${path.extname(i.file)}` : i.file;
      if (!put(i.file, to)) throw new RunbackError(`the project has another ${to} already; take it under a new name with as, such as "${i.name}_2"`);
      for (const f of this.needs(i.file)) if (!put(f)) kept.push(f);
    }
    return { items: items.map((i) => ({ ...i, name: as || i.name })), changes: [...changes.values()], kept: [...new Set(kept)] };
  }

  /** The same for one prefab that a person puts into a scene: if the project has another of that name, this one gets a new name. */
  planFor(target, name) {
    const item = this.get(name), own = target.texts.get(item.file), other = own !== undefined && own !== this.project.texts.get(item.file);
    if (item.dir !== 'prefabs') throw new RunbackError(`${item.id} can't stand in a scene by itself`);
    const text = this.project.texts.get(item.file), same = Object.keys(target.bundle.prefabs).find((n) => new RegExp(`^${item.name}_\\d+$`).test(n) && target.texts.get(`prefabs/${n}.json`) === text); // taken like this before
    return this.plan(target, [item.id], other ? same || freshName(target.bundle.prefabs, item.name) : undefined);
  }

  /** The list in words: everything by group, or what matches. */
  text(words) {
    if (!words) return `${Object.entries(this.open().groups).map(([group, { about }]) => `${group}: ${about}\n  ${this.items.filter((i) => i.group === group).map((i) => (i.dir === 'prefabs' ? i.name : i.id)).join(', ')}`).join('\n')}\n\nfind tells more about some of them, look shows them, take copies them into the project.`;
    const found = this.find(words);
    if (!found.length) return `Nothing in the library fits "${words}". Without find it lists everything. To copy something into the project, take it by name: take oak, or the tool library with take: ["oak"].`;
    return found.map((i) => `${i.id}  ${i.about}`).join('\n');
  }
  /** A picture of some of them, side by side, and what stands where. */
  picture(names) {
    const items = names.map((n) => this.get(n)).filter((i) => !['sounds', 'scripts', 'clips'].includes(i.dir));
    if (!items.length) throw new RunbackError('sounds, scripts and clips have nothing to look at');
    return { ...showcase(this.project.ready, items.slice(0, MOST_SHOWN)), left: items.length - MOST_SHOWN };
  }
}

/** Every value in a description with its key and the key around it. */
function walk(x, fn, key = '', above = '') {
  if (key) fn(key, x, above);
  if (Array.isArray(x)) { for (const y of x) if (y && typeof y === 'object') walk(y, fn, '', above); return; }
  if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) walk(y, fn, k, key || above);
}
/** How to put one of them into a scene. */
export function usage({ dir, name, flat }, bundle) {
  if (dir === 'prefabs' && bundle.prefabs[name]?.ui) return `"${name}": {"prefab": "${name}"}`; // it has its place on the screen
  if (dir === 'prefabs') { const h = bundle.prefabs[name]?.character?.height; return `"${name}": {"prefab": "${name}", "pos": ${JSON.stringify(flat ? [0, 0] : [0, h ? h / 2 : 0, 0])}}`; }
  return { meshes: `"mesh": "${name}"`, sprites: `"mesh": {"texture": "${name}"} or "sprite": "${name}"`, sounds: `w.sound('${name}') or "sound": "${name}"`, scripts: `"script": "${name}"`, clips: `"animator": {"play": "${name}"}`, scenes: `play it with scene "${name}", or copy its settings` }[dir];
}
