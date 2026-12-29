import { Paper } from './paper.js';
import { Past } from './past.js';
import { Showing } from './showing.js';
import { onLines } from './ink.js';
import { suggestions } from './words.js';
import { withDraft, folderOf, nameIn, kindOf, freshText } from './sample.js';
import { getSprite } from '../assets/sprite.js';
import { pretty } from '../core/project.js';

const $ = (id) => document.getElementById(id), el = (tag, props = {}, ...kids) => { const x = Object.assign(document.createElement(tag), props); x.append(...kids); return x; };
const FOLDERS = ['scenes', 'prefabs', 'scripts', 'meshes', 'sprites', 'sounds', 'clips', 'texts', 'tests'], ORDER = [null, ...FOLDERS], NAME = /^[\w-]+$/, TRY_MS = 450, SHOW_MS = 120;
const typeOf = (file) => file.split('.').pop();

/**
 * Writing the files of a project by hand. A draft stays in the page until it
 * is saved; while it is being written the server says what would be wrong
 * with it, and the preview shows it.
 */
export class Files {
  /** state is the studio's. on: {api(path), post(path, data), load(), say(text, options), watch(test), run() gives the current run for a new test}. */
  constructor(state, on) {
    Object.assign(this, { state, on, active: false, file: '', list: [], drafts: new Map(), problems: [], turn: 0 });
    this.paper = new Paper($('paper'), { change: (text) => this.changed(text), save: () => this.save(), suggest: (text, at, asked) => suggestions(text, at, { dir: folderOf(this.file), bundle: this.bundle, asked }) });
    this.showing = new Showing($('sample'), { alter: (change) => this.alter(change), watch: (test) => on.watch(test), wrong: (text) => on.say(text, { bad: true }), pixels: getSprite });
    this.wire();
  }
  get draft() { return this.drafts.get(this.file) || null; }
  /** The game with the open draft in it, as far as that can be read. */
  get bundle() { return (this.draft && withDraft(this.state.bundle, this.file, this.draft.text)) || this.state.bundle; }
  isDirty(file) { const d = this.drafts.get(file); return !!d && d.text !== d.was; }
  get anyDirty() { return [...this.drafts.keys()].some((f) => this.isDirty(f)); }

  wire() {
    const guarded = (fn) => async (...a) => { try { await fn(...a); } catch (e) { this.on.say(e.message, { bad: true, hold: true }); } };
    this.openFile = guarded((f) => this.open(f)); $('save').onclick = () => this.save(); $('unsave').onclick = guarded(() => this.unsave()); $('reopen').onclick = guarded(() => this.again()); $('drop').onclick = guarded(() => this.remove());
    $('sift').oninput = () => this.drawList(); $('fresh').onsubmit = guarded((e) => { e.preventDefault(); return this.make($('kind').value, $('fresh-name').value.trim()); });
    $('kind').replaceChildren(...FOLDERS.map((f) => new Option(f, f, false, f === 'scripts'))); $('seek').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!this.paper.find(e.target.value)) this.on.say(`"${e.target.value}" isn't in this file.`); } };
    addEventListener('beforeunload', (e) => { if (this.anyDirty) e.preventDefault(); });
  }
  async start() { this.active = true; $('desk').hidden = false; document.body.classList.add('filing'); await this.refresh(); if (!this.file) await this.open(this.first()); else this.look(); }
  stop() { this.active = false; clearTimeout(this.trying); this.showing.clear(); $('desk').hidden = $('sample').hidden = true; document.body.classList.remove('filing'); }
  first() { return ['scripts', 'scenes', 'prefabs'].map((d) => this.list.find((f) => folderOf(f.file) === d)).find(Boolean)?.file || 'runback.json'; }

  /** The files on disk may be others than before. */
  async refresh() {
    this.list = (await this.on.api('/api/files')).files; const { file } = this;
    if (file && !this.list.some((f) => f.file === file) && !this.isDirty(file)) { this.drafts.delete(file); this.file = ''; await this.open(this.first()); return; }
    if (file && this.draft) await this.compare(file);
    this.drawList();
  }
  /** Take over what somebody else wrote, unless there is a draft that would be lost. */
  async compare(file) {
    if (!this.list.some((f) => f.file === file)) return;
    const { text } = await this.on.api(`/api/file?name=${encodeURIComponent(file)}`), d = this.drafts.get(file); if (!d || text === d.was || file !== this.file) return;
    if (this.isDirty(file)) { d.other = true; this.head(); return; }
    this.drafts.set(file, { text, was: text, past: new Past(text) }); this.display();
  }

  // --- the list ------------------------------------------------------------------------
  drawList() {
    const words = $('sift').value.trim().toLowerCase(), names = [...this.list.map((f) => f.file), ...[...this.drafts].filter(([f, d]) => d.was === null && !this.list.some((x) => x.file === f)).map(([f]) => f)].filter((f) => f.toLowerCase().includes(words));
    const at = $('drawer').scrollTop;
    $('drawer').replaceChildren(...ORDER.map((dir) => [dir, names.filter((f) => folderOf(f) === dir).sort()]).filter(([, all]) => all.length).map(([dir, all]) => el('section', {}, el('h3', { textContent: dir || 'project' }), el('ul', {}, ...all.map((f) => {
      const b = el('button', { type: 'button', textContent: dir ? nameIn(f) + (/\.(js|json)$/.test(f) ? '' : `.${typeOf(f)}`) : f, title: f, onclick: () => this.openFile(f) }); if (f === this.file) b.setAttribute('aria-current', 'true'); if (this.isDirty(f)) b.classList.add('dirty'); return el('li', {}, b);
    })))));
    $('drawer').scrollTop = at;
  }

  // --- one file ---------------------------------------------------------------------------
  async open(file) {
    const turn = this.opening = (this.opening || 0) + 1, known = this.drafts.get(file);
    if (!known || (known.was !== null && !this.isDirty(file))) { // without a draft of our own, show what the file says now
      const { text, note } = await this.on.api(`/api/file?name=${encodeURIComponent(file)}`);
      if (!known || known.was !== text) this.drafts.set(file, { text, was: text, past: new Past(text ?? ''), note });
      if (turn !== this.opening) return; // another one was opened meanwhile
    }
    this.file = file; this.problems = []; this.display(); this.drawList();
  }
  display() {
    const d = this.draft; if (!d) return;
    this.paper.open(d.text ?? d.note, { kind: d.text === null ? '' : typeOf(this.file), past: d.past, label: this.file, fixed: d.text === null });
    this.head(); this.look(); this.tryOut();
  }
  head() {
    const d = this.draft, dirty = this.isDirty(this.file); $('file').textContent = this.file + (dirty ? ' (unsaved)' : '');
    $('save').disabled = !dirty; $('drop').disabled = this.file === 'runback.json' || !d; $('reopen').hidden = !d?.other; $('reopen').title = 'Somebody else saved this file since you opened it. This drops your draft and shows theirs';
  }
  changed(text) {
    const d = this.draft; if (!d || d.text === null) return;
    d.text = text; this.head(); this.mark(); clearTimeout(this.trying); this.trying = setTimeout(() => this.tryOut(), TRY_MS); clearTimeout(this.looking); this.looking = setTimeout(() => this.look(), SHOW_MS);
  }
  mark() { const b = [...$('drawer').querySelectorAll('button')].find((x) => x.title === this.file); b?.classList.toggle('dirty', this.isDirty(this.file)); }
  /** Change what the open file describes, as a field or a hand asks for it. */
  alter(change) {
    const d = this.draft; let src = null;
    try { src = d.text === null ? null : JSON.parse(d.text); } catch { this.on.say('The text has to be readable JSON before it can be changed this way.', { bad: true }); }
    if (!src) return;
    this.paper.put(`${pretty(change(src))}\n`); this.look();
  }
  /** Show the draft, as far as it makes sense already. */
  look() {
    clearTimeout(this.looking); if (!this.active) return;
    const bundle = this.draft && (this.draft.text === null ? this.state.bundle : withDraft(this.state.bundle, this.file, this.draft.text)); if (!bundle) return;
    $('sample').hidden = !kindOf(this.file);
    try { $('sample').hidden = !this.showing.show(this.file, bundle); } catch (e) { this.showing.clear(); $('sample').hidden = true; this.problems = this.problems.length ? this.problems : [{ path: this.file, msg: e.message, level: 'error' }]; this.tell(); }
  }

  // --- what is wrong with it -----------------------------------------------------------------
  async tryOut() {
    clearTimeout(this.trying); const turn = ++this.turn, { file } = this, d = this.draft; if (!d || d.text === null) { this.problems = []; this.tell(); return; }
    let found = null;
    try { found = await this.on.post('/api/try', { file, text: d.text }); } catch (e) { found = { errors: [{ path: file, msg: e.message }], warnings: [] }; }
    if (turn !== this.turn || file !== this.file) return;
    const known = (x) => x.path.startsWith(file) || !x.path; this.problems = [...found.errors.map((x) => ({ ...x, level: 'error' })), ...found.warnings.map((x) => ({ ...x, level: 'warn' })).filter(known)]; this.tell();
  }
  tell() {
    const all = onLines(this.file, this.draft?.text || '', this.problems); this.paper.mark(all);
    $('troubles').replaceChildren(...all.map((p) => el('li', { className: p.level === 'warn' ? 'odd' : 'bad' }, el('button', { type: 'button', textContent: `${p.line ? `Line ${p.line}: ` : `${p.path}: `}${p.msg}`, onclick: () => { if (p.line) this.paper.go(p.line); } }))));
  }

  // --- saving -----------------------------------------------------------------------------------
  async save() {
    const { file } = this, d = this.draft; if (!d || !this.isDirty(file) || this.saving) return;
    this.saving = true; const { text } = d;
    try {
      const now = (await this.on.post('/api/write', { file, text, was: d.was })).text;
      d.was = now; if (d.text === text && now !== text) { d.text = now; if (file === this.file) this.paper.put(now); } // a last line break may have been added
      await this.on.load(); this.on.say(`Saved ${file}.`);
    } catch (e) { this.on.say(e.message, { bad: true, hold: true }); if (file === this.file) await this.compare(file).catch(() => {}); } finally { this.saving = false; }
    this.head(); this.drawList();
  }
  /** Take back what was saved last, whichever file that was. */
  async unsave() { const { files } = await this.on.post('/api/undo', {}); await this.on.load(); await this.refresh(); this.on.say(`Took back the last change to ${files.join(', ')}.`); }
  async again() { this.drafts.delete(this.file); await this.open(this.file); this.on.say('This is what the file says now.'); }
  async remove() {
    const { file } = this, d = this.draft; this.list = (await this.on.api('/api/files')).files;
    const saved = d.was !== null && this.list.some((f) => f.file === file); // somebody else may have removed it already
    if (d.text === null) throw new Error(`${file} isn't text; remove it from its folder.`);
    if (saved) await this.on.post('/api/remove', { file, was: d.was });
    this.drafts.delete(file); this.file = ''; if (saved) await this.on.load();
    await this.refresh(); await this.open(this.first()); this.on.say(saved ? `Removed ${file}. "Undo save" brings it back.` : `Dropped the draft of ${file}.`);
  }
  async make(dir, name) {
    const file = `${dir}/${name}.${dir === 'scripts' ? 'js' : 'json'}`;
    if (!NAME.test(name)) throw new Error('A name has letters, digits, - and _.');
    if (this.drafts.has(file) || this.list.some((f) => f.file === file)) throw new Error(`${file} exists already.`);
    const fresh = freshText(dir, this.on.run()), text = typeof fresh === 'string' ? fresh : `${pretty(fresh)}\n`;
    this.drafts.set(file, { text, was: null, past: new Past(text) }); $('fresh-name').value = ''; await this.open(file); this.on.say(`${file} is a draft until you save it.`);
  }
}
