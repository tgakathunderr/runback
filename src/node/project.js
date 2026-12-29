import fs from 'node:fs';
import path from 'node:path';
import { RunbackError, formatErrors } from '../core/world.js';
import { KINDS, checkProject, emptyBundle, pretty } from '../core/project.js';
import { hint } from '../core/schema.js';
import { UNSAFE_KEYS } from '../core/state.js';
import { decodePng, pngSize } from './png.js';
import { within, writeFiles } from './files.js';
import { RECORDINGS, checkRecording, describeRecording } from './audio.js';

const MAX_BYTES = 16 * 1024 * 1024, MAX_NAME = 80, MAX_PIXELS = 48e6, MAX_DEPTH = 60, TRIES = 3;
const DEVICE = /^(con|prn|aux|nul|(com|lpt)\d)$/i;
const DIRS = Object.fromEntries(Object.values(KINDS).map((k) => [k.dir, k.ext || '.json']));
/** Files that aren't text, and the folders they belong in. */
const BINARY = { sprites: ['.png'], sounds: RECORDINGS };
const FILE = /^(?:(runback)\.json|([a-z]+)\/([\w-]+)(\.[a-z0-9]+))$/, isBinary = (file) => !/\.(json|js)$/.test(file);

/** Split "scenes/main.json" into its parts, refusing anything that isn't a project file. */
export function parseFile(file) {
  const clean = String(file).replaceAll('\\', '/').replace(/^\.\//, ''), m = FILE.exec(clean);
  const fail = (why) => { throw new RunbackError(`"${file}" isn't a project file: ${why}`); };
  if (!m) return fail(`use runback.json or <folder>/<name>, with a folder from ${Object.keys(DIRS).join(', ')} and a name of letters, digits, - and _`);
  const [, config, dir, name, ext] = m;
  if (config) return { file: clean, dir: null, name: 'config', ext: '.json' };
  if (!Object.hasOwn(DIRS, dir)) return fail(hint(dir, Object.keys(DIRS)));
  if (UNSAFE_KEYS.has(name)) return fail(`"${name}" can't be used as a name`);
  if (DEVICE.test(name)) return fail(`Windows keeps that name for itself; use another, such as ${name}_1`);
  if (name.length > MAX_NAME) return fail(`names have at most ${MAX_NAME} characters`);
  if (ext !== DIRS[dir] && !BINARY[dir]?.includes(ext)) return fail(`files in ${dir}/ end in ${[DIRS[dir], ...(BINARY[dir] || [])].join(', ')}`);
  return { file: clean, dir, name, ext };
}

/** Whether a change leaves the rest of its file as it is. */
const isPartial = (c) => c.set !== undefined || c.off !== undefined || c.find !== undefined;
/** A project folder on disk, and the bundle the engine runs. */
export class Project {
  constructor(root) {
    this.root = path.resolve(root);
    if (!fs.existsSync(path.join(this.root, 'runback.json'))) throw new RunbackError(`no runback.json in ${this.root}; create a project with: runback new <folder>`);
    this.load();
  }
  /** Find the project containing a folder, looking upward. */
  static find(from) {
    for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
      if (fs.existsSync(path.join(dir, 'runback.json'))) return new Project(dir);
      if (path.dirname(dir) === dir) throw new RunbackError(`no runback.json in ${path.resolve(from)} or above it; create a project with: runback new <folder>`);
    }
  }
  /** Absolute path of a project file. Links that lead outside the project are refused. */
  at(file) { return within(this.root, parseFile(file).file); }
  /** Windows and macOS keep one file for names that differ only in capitals, so two would overwrite each other. */
  sameName(file, texts) {
    const twin = [...texts.keys()].find((k) => k !== file && k.toLowerCase() === file.toLowerCase());
    if (twin) throw new RunbackError(`${file} differs only in capitals from ${twin}, which many computers treat as the same file; use another name`);
  }
  /** Every project file with its size and time; changes to this string mean the files changed. */
  scan() {
    const files = ['runback.json'], stray = [];
    for (const dir of Object.keys(DIRS)) {
      const at = path.join(this.root, dir);
      if (!fs.existsSync(at)) continue;
      for (const n of fs.readdirSync(at).sort()) {
        const f = `${dir}/${n}`;
        if (/^\.|~$|\.(md|tmp)$/.test(n)) continue;
        try { parseFile(f); files.push(f); } catch (e) { stray.push({ path: f, msg: e.message }); }
      }
    }
    const marks = new Map(files.map((f) => { const s = fs.statSync(path.join(this.root, f)); return [f, `${s.size}:${s.mtimeMs}`]; }));
    return { files, stray, marks, stamp: [...marks].join('\n') };
  }
  /** Read the project. Files with the size and time they had before are not read again. */
  load() {
    const { files, stray, marks, stamp } = this.scan(), texts = new Map();
    for (const f of files) {
      if (this.marks?.get(f) === marks.get(f)) { texts.set(f, this.texts.get(f)); continue; }
      if (fs.statSync(this.at(f)).size > MAX_BYTES) throw new RunbackError(`${f} is over ${MAX_BYTES / 1048576} MB`);
      texts.set(f, fs.readFileSync(this.at(f), isBinary(f) ? null : 'utf8'));
    }
    Object.assign(this, { stamp, marks, texts, stray, ...assemble(texts) });
    return this;
  }
  /** Reload if anything on disk changed, including edits made with other tools. */
  refresh() { if (this.scan().stamp === this.stamp) return false; this.load(); return true; }

  /** The bundle, or an error listing files that can't be read. */
  get ready() {
    if (this.problems.length) throw new RunbackError(`some project files can't be read:\n${formatErrors(this.problems)}`, this.problems);
    return this.bundle;
  }
  check(host) {
    const r = checkProject(this.bundle, host);
    return { errors: [...this.problems, ...r.errors], warnings: [...this.stray, ...r.warnings] };
  }

  /**
   * Apply changes as one transaction: either all of them land and introduce no
   * new errors, or nothing is written. prove(bundle), if given, may throw to
   * refuse the result. images are PNG files made by the engine itself: [[file, data]].
   * If another program saves one of the files in the meantime, changes to parts of it are made to what it saved.
   * Changes that replace or remove a whole file are refused then, as they would undo the work of others.
   */
  edit(changes, host, prove, images = [], tries = 1) {
    if (!Array.isArray(changes) || !changes.length) throw new RunbackError('changes must be a list such as [{file: "scenes/main.json", set: {"entities.hero.pos": [0, 1, 0]}}]');
    this.refresh();
    const { texts, touched } = this.applied(changes, images);
    return this.commit(texts, [...touched], host, prove, tries < TRIES && changes.every(isPartial) && (() => this.edit(changes, host, prove, images, tries + 1)));
  }
  /** The files with changes made to them: {texts, touched}. Nothing is written. */
  applied(changes, images = []) {
    const texts = new Map(this.texts), touched = new Set();
    for (const c of changes) {
      const f = parseFile(c?.file ?? '').file;
      this.sameName(f, texts);
      texts.set(f, applyChange(f, texts.get(f), c));
      touched.add(f);
    }
    for (const [name, data] of images) { const f = parseFile(name).file; this.sameName(f, texts); texts.set(f, data); touched.add(f); }
    for (const f of touched) if (texts.get(f) === null) texts.delete(f);
    return { texts, touched };
  }
  /** What a check would find after changes that are not made: {errors, warnings}. */
  trial(changes, host) {
    this.refresh();
    const next = assemble(this.applied(changes).texts), r = checkProject(next.bundle, host);
    return { errors: [...next.problems, ...r.errors], warnings: r.warnings };
  }
  /** Put files back to earlier contents, [[file, text]], where no text removes them. Checked like any other edit. */
  restore(files, host, prove) {
    this.refresh();
    const texts = new Map(this.texts);
    for (const [f, text] of files) if (text === undefined) texts.delete(f); else texts.set(f, text);
    return this.commit(texts, files.map(([f]) => f), host, prove);
  }
  /** Whether a file on disk still holds what was read from it. */
  asRead(f) {
    const at = this.at(f), known = this.texts.get(f);
    if (!fs.existsSync(at)) return known === undefined;
    return known !== undefined && fs.readFileSync(at).equals(Buffer.from(known));
  }
  /** Write the touched files of texts, unless that would break something that works now. was, in the result, holds what they were before. */
  commit(texts, touched, host, prove, again = null) {
    const big = touched.find((f) => Buffer.byteLength(texts.get(f) ?? '') > MAX_BYTES);
    if (big) throw new RunbackError(`nothing was changed, because ${big} would be over ${MAX_BYTES / 1048576} MB`);
    const next = assemble(texts), before = new Set(this.check(host).errors.map((e) => e.msg + e.path)), found = checkProject(next.bundle, host);
    const fresh = [...next.problems, ...found.errors].filter((e) => !before.has(e.msg + e.path));
    if (fresh.length) throw new RunbackError(`nothing was changed, because this would break:\n${formatErrors(fresh.slice(0, 20))}`, fresh);
    try { prove?.(next.bundle); } catch (e) {
      throw e instanceof RunbackError ? new RunbackError(`nothing was changed, because this would break: ${e.message}`, e.details) : e;
    }
    const other = touched.find((f) => !this.asRead(f)), was = new Map(touched.map((f) => [f, this.texts.get(f)]));
    if (other && again) return again();
    if (other) throw new RunbackError(`nothing was changed, because ${other} is being changed by another program; try again in a moment`);
    writeFiles(this.root, touched.map((f) => [f, texts.get(f)]));
    this.load();
    return { files: touched, was, warnings: found.warnings.filter((w) => touched.some((f) => w.path.startsWith(f))) };
  }
  read(file, at) {
    const f = parseFile(file).file, text = this.texts.get(f);
    if (text === undefined) throw new RunbackError(`no file ${f}: ${hint(f, [...this.texts.keys()])}`);
    if (f.endsWith('.png')) { const s = this.bundle.sprites[parseFile(f).name]; return `${f}: PNG ${s?.decoded?.w}x${s?.decoded?.h}`; }
    if (isBinary(f)) return `${f}: ${describeRecording(text, parseFile(f).ext)}`;
    if (!at) return text;
    if (!f.endsWith('.json')) throw new RunbackError('"at" only works on JSON files');
    let x = JSON.parse(text);
    for (const k of splitPath(at)) {
      if (x === null || typeof x !== 'object' || !(k in x)) throw new RunbackError(`${f} has nothing at "${k}" in "${at}"${x && typeof x === 'object' ? `: ${hint(k, Object.keys(x))}` : ''}`);
      x = x[k];
    }
    return pretty(x);
  }
}

/** Pixels by the contents of the file they came from, so that an edit elsewhere doesn't decode every image again. */
const pictures = new WeakMap();
function decoded(data) {
  if (!pictures.has(data)) pictures.set(data, decodePng(data));
  return pictures.get(data);
}
/** Turn file contents into a bundle. Unreadable files are reported, not thrown. */
function assemble(texts) {
  const bundle = emptyBundle(), problems = [];
  for (const [file, text] of texts) {
    const p = parseFile(file);
    try {
      if (p.ext === '.js') bundle.scripts[p.name] = text;
      else if (p.ext === '.png') bundle.sprites[p.name] = { ...bundle.sprites[p.name], png: text.toString('base64') };
      else if (isBinary(file)) {
        checkRecording(text, p.ext);
        if (bundle.sounds[p.name]?.audio) throw new Error(`there is already another recording called "${p.name}"`);
        bundle.sounds[p.name] = { ...bundle.sounds[p.name], audio: text.toString('base64') };
      } else {
        const x = JSON.parse(text);
        if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('must contain a JSON object');
        if (isDeep(x)) throw new Error(TOO_DEEP);
        if (!p.dir) bundle.config = x; else bundle[p.dir][p.name] = { ...bundle[p.dir][p.name], ...x };
      }
    } catch (e) { problems.push({ path: file, msg: e.message }); }
  }
  let pixels = 0;
  for (const [n, s] of Object.entries(bundle.sprites)) if (s.png) try {
    const data = texts.get(`sprites/${n}.png`) ?? Buffer.from(s.png, 'base64'), [w, h] = pngSize(data);
    if ((pixels += w * h) > MAX_PIXELS) throw new Error(`all images together have more than ${MAX_PIXELS / 1e6} million pixels; use smaller ones`);
    bundle.sprites[n] = { ...s, decoded: { frames: Number.isInteger(s.frames) ? s.frames : 1, ...decoded(data) } };
  } catch (e) { problems.push({ path: `sprites/${n}.png`, msg: e.message }); delete bundle.sprites[n]; }
  return { bundle, problems };
}

const splitPath = (at) => {
  const keys = [...String(at).matchAll(/\["([^"]+)"\]|\[(\d+)\]|([^.[\]]+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
  if (!keys.length) throw new RunbackError('empty path');
  const bad = keys.find((k) => UNSAFE_KEYS.has(k));
  if (bad) throw new RunbackError(`"${bad}" can't be used as a name`);
  return keys;
};
const CHANGES = ['set', 'off', 'json', 'text', 'find', 'delete'], TOO_DEEP = `values are nested more than ${MAX_DEPTH} deep`;
const isTable = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isDeep = (x, left = MAX_DEPTH) => x !== null && typeof x === 'object' && (left === 0 || Object.values(x).some((y) => isDeep(y, left - 1)));
const written = (x, file) => { if (isDeep(x)) throw new RunbackError(`${file}: ${TOO_DEEP}`); return `${pretty(x)}\n`; };
function applyChange(file, text, c) {
  const unknown = Object.keys(c).find((k) => !['file', 'replace', ...CHANGES].includes(k)), kinds = CHANGES.filter((k) => c[k] !== undefined);
  if (unknown) throw new RunbackError(`${file}: a change has no "${unknown}": ${hint(unknown, CHANGES)}`);
  if (kinds.length !== 1) throw new RunbackError(`${file}: give exactly one of ${CHANGES.join(', ')}`);
  if (isBinary(file) && !c.delete) throw new RunbackError(`${file}: ${file.endsWith('.png') ? "PNG files can't be written here; draw pixel art as JSON rows, or copy the image into sprites/" : "recordings can't be written here; describe the sound as JSON, or copy the file into sounds/"}`);
  if (c.delete) {
    if (text === undefined || text === null) throw new RunbackError(`${file} doesn't exist`);
    if (file === 'runback.json') throw new RunbackError("runback.json can't be deleted");
    return null;
  }
  if (c.json !== undefined) {
    if (file.endsWith('.js')) throw new RunbackError(`${file}: scripts take "text", not "json"`);
    return written(typeof c.json === 'string' ? parse(c.json, file) : c.json, file);
  }
  if (c.text !== undefined) return String(c.text).endsWith('\n') ? String(c.text) : `${c.text}\n`;
  if (c.find !== undefined) {
    if (typeof c.find !== 'string' || typeof (c.replace ?? '') !== 'string') throw new RunbackError(`${file}: "find" and "replace" are text`);
    if (typeof text !== 'string') throw new RunbackError(`${file} doesn't exist yet; write it with "text"`);
    // Files written on Windows may end lines with \r\n; match as if they didn't, and keep them that way.
    const crlf = text.includes('\r\n'), lf = (s) => (crlf ? s.replaceAll('\r\n', '\n') : s), body = lf(text), n = body.split(lf(c.find)).length - 1;
    if (!c.find || n !== 1) throw new RunbackError(`${file}: "find" must match exactly once, but it matches ${c.find ? n : 'everywhere'}${n ? '; include more of the surrounding text' : ''}`);
    const out = body.replace(lf(c.find), () => lf(c.replace ?? ''));
    return crlf ? out.replaceAll('\n', '\r\n') : out;
  }
  if (!file.endsWith('.json')) throw new RunbackError(`${file}: "${kinds[0]}" only works on JSON files; use "find" and "replace"`);
  if (c.off !== undefined && !(Array.isArray(c.off) && c.off.length && c.off.every((at) => typeof at === 'string'))) throw new RunbackError(`${file}: "off" is a list of paths, such as ["entities.guard.children.hat"]`);
  if (c.set !== undefined && !isTable(c.set)) throw new RunbackError(`${file}: "set" is a table of paths and values, such as {"entities.hero.pos": [0, 1, 0]}`);
  const root = typeof text === 'string' ? parse(text, file) : {}, all = c.off ? c.off.map((at) => [at, NOTHING]) : Object.entries(c.set);
  return written(all.reduce((x, [at, value]) => put(x, splitPath(at), value, file, at), root), file);
}
const parse = (text, file) => { try { return JSON.parse(text); } catch (e) { throw new RunbackError(`${file} isn't valid JSON: ${e.message}`); } };
/** Stands for a null that is written down: it takes away what a prefab brings. */
const NOTHING = Symbol('null');
/** Copy-on-write assignment; null removes. */
function put(x, [k, ...rest], value, file, at) {
  if (x !== undefined && (x === null || typeof x !== 'object')) throw new RunbackError(`${file}: "${at}" goes through ${JSON.stringify(x)}, which has no parts; set the whole value instead`);
  const own = value === NOTHING ? null : value;
  if (!rest.length && value === null && !Object.hasOwn(x || {}, k)) throw new RunbackError(`${file}: nothing to remove at "${at}": ${hint(k, Object.keys(x || {}))}. If a prefab brings it, use "off": ["${at}"]`);
  if (Array.isArray(x)) {
    const i = Number(k);
    if (!Number.isInteger(i) || i < 0 || i > x.length) throw new RunbackError(`${file}: "${k}" in "${at}" isn't an index of a list of ${x.length}`);
    return rest.length || value !== null ? Object.assign([...x], { [i]: rest.length ? put(x[i], rest, value, file, at) : own }) : x.filter((_, j) => j !== i);
  }
  if (!rest.length && value === null) { const { [k]: _, ...others } = x || {}; return others; }
  return { ...x, [k]: rest.length ? put(x?.[k], rest, value, file, at) : own };
}
