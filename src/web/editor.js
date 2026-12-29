import { v, quat } from '../core/math.js';
import { COMPONENTS, longForm, resolvePrefab } from '../core/components.js';
import { Hands, riseOf } from './arrange.js';
import { Fields } from './fields.js';
import { sourceOf, prefabOf, fieldChange, withoutChange, freshName, stillNamed, newThings } from './source.js';
import { outermost, once, isWhole, likewise, copiesOf } from './together.js';
import { Queue } from './queue.js';
import { groupsOf, sceneGroups, tidy } from './panel.js';

const $ = (id) => document.getElementById(id), TOOLS = { KeyW: 'move', KeyE: 'turn', KeyR: 'size', KeyB: 'paint' };
const ERASER = '.', NAME = /^[\w-]+$/;
const whole = (x) => (typeof x === 'number' ? [0, 0, x] : [...x, 0, 0, 0].slice(0, 3));
/** A place or a turn as a person would write it down. */
const seen = (key, x, flat) => (x && (key === 'pos' || key === 'rot') ? tidy(key, whole(x), flat) : x);
const fieldOf = (src, group, key) => { const x = (group ? longForm(group, src.def[group] || {}) : src.def)[key], d = (group ? COMPONENTS[group].fields[key]?.d : { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }[key]); return !group && x !== undefined && (key === 'pos' || key === 'rot') ? whole(x) : x ?? d; };
const found = (src) => { if (!src?.file) throw new Error(src?.why || 'It is not in the files any more.'); return src; };
const listed = (names) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '));
/** Whether a click or a key is meant to add to what is chosen. */
const adding = (e) => e.ctrlKey || e.metaKey || e.shiftKey;

/**
 * Arranging a scene by hand: joins the handles in the picture, the fields and
 * the tools to the project's files. Every change goes to the server, which
 * checks and saves it; the page then shows the files as they are.
 */
export class Editor {
  /** state is the studio's: {bench, bundle, picked, also}, where also are the names of further things that are chosen. post(path, data) asks the server, load() gets the files as they are, show() plays them, say(text, options) tells the person, choose(name, more) picks, open(scene) shows another scene. */
  constructor(state, { api, post, load, show, say, choose, pick, open }) {
    Object.assign(this, { state, api, post, load, say, choose, open, shelf: null, everywhere: false, held: null, queue: new Queue({ post, load, show, say, busy: () => !!this.hands.drag }) });
    this.hands = new Hands($('hands'), () => state.bench, { pick, choose, gather: (names) => this.gather(names), change: (moves, together) => this.placed(moves, together), paint: (rows) => this.change('tilemap', 'rows', rows), rest: () => this.queue.settle() });
    this.fields = new Fields($('fields'), {
      change: (group, key, value) => (this.ofScene ? this.changeScene(group, key, value) : this.change(group, key, value)),
      remove: (group) => this.takeAway(group), add: (component) => this.change('', component, {}), wrong: (text) => say(text, { bad: true }),
    }, (kind) => Object.keys(kind ? state.bundle[kind] : this.scene.entities || {}));
    this.wire();
  }
  get active() { return this.hands.active; }
  get sceneName() { return this.state.bench.line.scene; }
  get scene() { return this.state.bundle.scenes[this.sceneName]; }
  get flat() { return this.scene.settings?.mode === '2d'; }

  wire() {
    for (const b of $('tools').querySelectorAll('[data-tool]')) b.onclick = () => this.take(b.dataset.tool);
    $('grid').onchange = (e) => { this.hands.step = Number(e.target.value); };
    $('look').onchange = (e) => { this.hands.look(e.target.value); };
    $('scene').onchange = (e) => this.open(e.target.value);
    $('brush').onchange = (e) => { this.hands.brush = e.target.value; };
    $('add').onclick = () => this.offer().catch((e) => this.say(e.message, { bad: true })); $('copy').onclick = () => this.duplicate(); $('remove').onclick = () => this.remove();
    $('undo').onclick = () => this.back('undo'); $('redo').onclick = () => this.back('redo');
    $('here').onclick = () => this.reach(false); $('all').onclick = () => this.reach(true); $('reuse').onclick = () => this.makePrefab();
    $('name').onchange = (e) => this.rename(e.target.value.trim());
  }
  start() { $('tools').hidden = $('sheet').hidden = false; document.body.classList.add('arranging'); this.hands.start(); this.refresh(); }
  stop() { $('tools').hidden = $('sheet').hidden = true; document.body.classList.remove('arranging'); $('things').hidePopover(); this.hands.stop(); }

  // --- what is chosen, and where it is written down ---------------------------
  /** What is chosen right now, as far as it is still there; the last one leads. A change keeps this, because something else may be chosen by the time it is its turn. */
  chosen() {
    const { picked, also, bench } = this.state, all = [...also, picked].map((n) => n && bench.sim.world.get(n)).filter(Boolean);
    return { e: all.at(-1), all, scene: this.sceneName, flat: this.flat, everywhere: this.everywhere && all.length < 2 };
  }
  sources({ e, scene } = this.chosen()) { return e ? { e, here: sourceOf(this.state.bundle, scene, e), all: prefabOf(this.state.bundle, e) } : {}; }
  /** The entry that the fields change: the thing's own, or that of its prefab. One of several never stands for its prefab, because that would change others that nobody chose. */
  target(at = this.chosen()) { const { here, all } = this.sources(at); return all && at.all.length < 2 && (at.everywhere || !here.file) ? all : here?.file ? here : null; }
  /** The entry that moving it by hand changes. The place of a prefab as a whole is up to each thing made from it. */
  holding(at = this.chosen()) { const { here, all } = this.sources(at), part = at.all.length < 2 && all?.path.length ? all : null; return at.everywhere && part ? part : here?.file ? here : part; }
  /** The entries that a field changes when several things are chosen; the one whose fields are shown comes first. */
  targets(at) { return once([at.e, ...at.all.filter((e) => e !== at.e)].filter(Boolean).map((e) => this.target({ ...at, e })).filter(Boolean)); }
  /** Choose these things, as far as they have an entry of their own, besides what is chosen. */
  gather(names) {
    const { bundle, bench, picked, also } = this.state, own = names.filter((n) => sourceOf(bundle, this.sceneName, bench.sim.world.get(n)).file);
    if (!own.length) { this.say('Nothing in this frame can be arranged. It takes what lies in it whole.'); return; }
    const all = [...new Set([...also, ...(picked ? [picked] : []), ...own])]; this.pickNow(all); this.choose(all.at(-1), true, true);
  }
  /** Everything in the scene that has an entry, also what hangs on something else. */
  chooseAll() { this.gather(this.state.bench.sim.world.list.filter((x) => x.alive && isWhole(x)).map((x) => x.name)); }
  pickNow(names) { Object.assign(this.state, { picked: names.at(-1) || null, also: names.slice(0, -1) }); }
  reach(everywhere) { this.everywhere = everywhere; this.refresh(); }

  refresh() {
    if (!this.active || this.hands.drag) return;
    const at = this.chosen(), { e } = at, { here, all } = this.sources(at), src = this.target(at), many = at.all.length > 1;
    const other = this.hands.target !== (e?.name || null); this.ofScene = !e;
    Object.assign(this.hands, { target: e?.name || null, also: at.all.filter((x) => x !== e).map((x) => x.name), held: new Set(at.all.filter((x) => this.holding({ ...at, e: x })).map((x) => x.name)) });
    if (other) this.hands.reveal();
    if (e && !e.tilemap && this.hands.tool === 'paint') this.hands.tool = 'move';
    this.toolbar(e); if (many) this.headingOfMany(at); else this.heading(e, here, all, src);
    if (src) this.fields.show(groupsOf(src, { nested: src !== here || here.path.length > 2 }), { flat: this.flat });
    else if (e) this.fields.message(here.why, 'Change the tilemap or the script instead.');
    else this.fields.show({ groups: sceneGroups(this.scene) }, { flat: this.flat });
    this.hands.draw();
  }
  toolbar(e) {
    for (const b of $('tools').querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', b.dataset.tool === this.hands.tool);
    $('tool-paint').hidden = !e?.tilemap; $('copy').disabled = $('remove').disabled = !e;
    const painting = this.hands.tool === 'paint', chars = e?.tilemap ? [...Object.keys(e.tilemap.legend), ERASER] : [];
    $('brush-box').hidden = !painting;
    if (painting && !chars.includes(this.hands.brush)) this.hands.brush = chars[0];
    if (painting) $('brush').replaceChildren(...chars.map((c) => new Option(c === ERASER ? 'nothing' : `${c}  ${e.tilemap.legend[c].prefab || e.tilemap.legend[c].sprite || e.tilemap.legend[c].color || ''}`, c, false, c === this.hands.brush)));
    $('scene').replaceChildren(...Object.keys(this.state.bundle.scenes).map((s) => new Option(s, s, false, s === this.sceneName)));
  }
  heading(e, here, all, src) {
    const name = $('name'), own = here?.file && here.path.length === 2 && !e.home;
    name.value = e ? e.name : `The scene ${this.sceneName}`; name.readOnly = !own; name.title = own ? 'Type another name to rename it' : '';
    $('where').textContent = src ? `${src.file}${src.path.length ? ` / ${src.path.filter((_, i) => i % 2).join(' / ')}` : ''}` : e ? '' : `scenes/${this.sceneName}.json. Click something in the picture to change it instead.`;
    $('reach').hidden = !all || !here?.file; $('all').textContent = all ? `Every ${all.prefab}` : ''; $('here').setAttribute('aria-pressed', !this.everywhere); $('all').setAttribute('aria-pressed', this.everywhere);
    $('reuse').hidden = !own || !!here.raw?.prefab;
    $('parts').replaceChildren(...(e ? [...(e.parent ? [e.parent] : []), ...e.children] : []).map((x) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = x === e.parent ? `Up to ${x.name.split('/').at(-1)}` : x.name.split('/').at(-1); b.onclick = (click) => this.choose(x.name, adding(click)); return b; }));
  }
  headingOfMany(at) {
    const { e, all } = at, own = all.filter((x) => this.target({ ...at, e: x })).length, count = own < all.length ? `${own} of the ${all.length}, because a tilemap or a script made the rest` : all.length === 2 ? 'both' : `all ${all.length}`;
    const name = $('name'); name.value = `${all.length} things`; name.readOnly = true; name.title = all.map((x) => x.name).join(', ');
    $('where').textContent = `The fields show ${e.name}. What you change in them counts for ${count}.`;
    $('reach').hidden = $('reuse').hidden = true; $('parts').replaceChildren();
  }
  take(tool) { this.hands.tool = tool; this.refresh(); }

  // --- changes ----------------------------------------------------------------
  /** make(at) lists changes to files for what is chosen now. What it chooses instead is only right if the changes are saved. */
  async send(make, done, together = false) {
    const at = this.chosen(), { picked, also } = this.state; let other = false; this.held = null;
    const saved = await this.queue.ask('/api/edit', () => {
      const changes = make(at).filter(Boolean); other = this.state.picked !== picked;
      return changes.length ? { changes, together } : null;
    }, done);
    if (!saved && other) { Object.assign(this.state, { picked, also }); this.refresh(); }
  }
  back(word) { this.held = null; return this.queue.ask(`/api/${word}`, () => ({}), word === 'undo' ? 'Taken back.' : 'Done again.'); }
  /** What the handles did: places in the world, which an area writes down from its own corner. */
  placed(moves, together) {
    const picked = moves.map((m) => m.name).join();
    // A key that is held down moves things faster than files are saved: only the last place counts.
    if (together && this.held?.picked === picked) { this.held.moves = moves; return; }
    const held = { picked, moves };
    this.send((at) => {
      if (this.held === held) this.held = null;
      const lead = at.e?.name, all = [...held.moves.filter((m) => m.name === lead), ...held.moves.filter((m) => m.name !== lead)].map((m) => ({ ...m, src: found(this.holding({ ...at, e: at.all.find((e) => e.name === m.name) })) }));
      return once(all, (x) => x.src).flatMap(({ src, list }) => list.map(([group, key, x]) => (group ? fieldChange(src, group, key, x) : fieldChange(src, null, key, seen(key, key === 'pos' ? v.sub(whole(x), src.base) : x, at.flat)))));
    }, '', together);
    if (together) this.held = held;
  }
  /** Set one field of a component of all that is chosen, or of the things themselves without one. */
  change(group, key, value) {
    this.send((at) => {
      const [first, ...rest] = this.targets(at), was = fieldOf(found(first), group, key), adding = !group && Object.hasOwn(COMPONENTS, key);
      const set = (src, x) => fieldChange(src, group || null, key, group ? x : seen(key, x, at.flat));
      return [set(first, value), ...rest.filter((s) => (group ? s.def[group] : !adding || !s.def[key])).map((s) => set(s, likewise(was, value, fieldOf(s, group, key))))];
    });
  }
  /** Take a component away from all that is chosen. */
  takeAway(group) { return this.send((at) => this.targets(at).filter((s) => s.def[group]).map((s) => withoutChange(s, group))); }
  changeScene(group, key, value) {
    this.send(({ scene }) => {
      const file = `scenes/${scene}.json`, raw = this.state.bundle.scenes[scene];
      return [fieldChange(group === 'settings' ? { file, path: ['settings'], raw: raw.settings || {} } : { file, path: [], raw }, null, key, value)];
    });
  }
  async offer() {
    this.shelf ??= await this.api('/api/library');
    const menu = $('things'), own = newThings(this.state.bundle, this.flat), ready = this.shelf.filter((x) => x.group === 'screen' || x.flat === this.flat).map((x) => ({ ...x, group: `Library: ${x.group}`, ready: true }));
    const r = $('add').getBoundingClientRect(), put = (x) => { menu.hidePopover(); return x.ready ? this.fetch(x.name) : this.add(x); };
    menu.replaceChildren(...[...Map.groupBy([...own, ...ready], (x) => x.group)].flatMap(([group, list]) => {
      const h = document.createElement('h3'), box = document.createElement('div'); h.textContent = group;
      box.append(...list.map((x) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = x.name; b.title = x.about ?? ''; b.onclick = () => put(x); return b; }));
      return [h, box];
    }));
    menu.togglePopover(); menu.style.left = `${r.left}px`; menu.style.top = `${r.bottom + 4}px`; menu.querySelector('button')?.focus();
  }
  /** Copy something from the library into the project and put it into the scene. */
  async fetch(name) {
    await this.queue.idle();
    try {
      const got = await this.post('/api/take', { name }); await this.load();
      this.add({ name: got.name, def: { prefab: got.name } });
    } catch (e) { this.say(e.message, { bad: true, hold: true }); }
  }
  add({ name, def }) {
    const whole = resolvePrefab(def, this.state.bundle.prefabs), place = def.ui ? {} : { pos: tidy('pos', this.hands.spot(this.flat ? 0 : riseOf(whole, this.state.bundle)), this.flat) };
    let as = name;
    this.send(({ scene }) => {
      const { entities, areas } = this.state.bundle.scenes[scene]; as = freshName({ ...entities, ...areas }, name);
      this.pickNow([as]); this.everywhere = false;
      return [{ file: `scenes/${scene}.json`, set: { [`entities.${as}`]: { ...def, ...place } } }];
    }, () => `Added ${as}.`);
  }
  /** The own entries of what is chosen, without parts of one another, as [{e, src}]. */
  owned(at) { return once(outermost(at.all).map((e) => ({ e, src: found(this.sources({ ...at, e }).here) })), (x) => x.src); }
  /** The same without the things, or an explanation of why one has none. */
  entries() {
    const at = this.chosen(), all = outermost(at.all).map((e) => [e, this.sources({ ...at, e }).here]), odd = all.find(([, here]) => !here.file);
    if (odd) this.say(`${all.length > 1 ? `${odd[0].name}: ` : ''}${odd[1].why}`, { bad: true });
    return all.length && !odd ? once(all.map(([, here]) => here)) : null;
  }
  /** One copy after the other, so that each starts where the one before it is. */
  duplicate() { const next = () => this.copy(); this.copying = (this.copying ?? Promise.resolve()).then(next, next); return this.copying; }
  async copy() {
    await this.queue.idle(); if (!this.entries()) return;
    let made = [];
    await this.send((at) => {
      const { changes, names } = copiesOf(this.state.bundle, this.owned(at), { by: [this.hands.step || 1, 0, 0], flat: at.flat });
      made = names; this.pickNow(names); return changes;
    }, () => (made.length > 1 ? `Made ${listed(made)}.` : `Made ${made[0]}, a copy.`));
  }
  async remove() {
    await this.queue.idle(); const all = this.entries(); if (!all) return;
    const left = [...new Set(all.filter((s) => s.path.length === 2).flatMap((s) => stillNamed(this.state.bundle, s)))].filter((f) => all.length < 2 || !f.startsWith('scenes/')), names = outermost(this.chosen().all).map((e) => e.name), it = names.length > 1 ? 'them' : 'it';
    await this.send((at) => { this.pickNow([]); return this.owned(at).map((x) => withoutChange(x.src)); }, `Removed ${listed(names)}.${left.length ? ` ${listed(left)} still mention${left.length > 1 ? '' : 's'} ${it}.` : ''} Undo brings ${it} back.`);
  }
  rename(as) {
    const { e, here } = this.sources(); if (!e || !here.file || as === e.name) { this.refresh(); return; }
    if (!NAME.test(as) || Object.hasOwn(this.scene.entities, as)) { this.say(NAME.test(as) ? `There is already something called ${as}.` : 'Names use letters, digits, - and _.', { bad: true }); this.refresh(); return; }
    const left = stillNamed(this.state.bundle, here), old = e.name;
    this.send((at) => {
      const { raw, file } = found(this.sources(at).here); this.pickNow([as]);
      return [{ file, set: { [`entities.${as}`]: raw, [`entities.${old}`]: null } }];
    }, `${old} is now ${as}.${left.length ? ` ${listed(left)} still say${left.length > 1 ? '' : 's'} ${old}.` : ''}`);
  }
  /** Turn a thing into a prefab that more of the same can be made from. It stays where it is. */
  async makePrefab() {
    await this.queue.idle(); let prefab = '';
    this.send((at) => {
      const { raw, file, path } = found(this.sources(at).here), { pos, rot, parent, ...rest } = raw, place = Object.fromEntries(Object.entries({ pos, rot, parent }).filter(([, x]) => x !== undefined));
      prefab = freshName(this.state.bundle.prefabs, at.e.name);
      return [{ file: `prefabs/${prefab}.json`, json: rest }, { file, set: { [path.join('.')]: { prefab, ...place } } }];
    }, () => `${prefab} is a prefab now. Add makes more of it.`);
  }

  // --- the keyboard --------------------------------------------------------------
  /** Handles a key press while arranging; says whether it meant anything here. */
  key(e) {
    if ($('things').matches(':popover-open')) return false; // the keys belong to the open menu
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl) { const act = { KeyZ: () => this.back(e.shiftKey ? 'redo' : 'undo'), KeyY: () => this.back('redo'), KeyD: () => { if (!e.repeat) this.duplicate(); }, KeyA: () => this.chooseAll() }[e.code]; act?.(); return !!act; }
    if (TOOLS[e.code]) { if (e.code !== 'KeyB' || this.sources().e?.tilemap) this.take(TOOLS[e.code]); return true; }
    const by = this.chosen().e && this.arrow(e.code);
    if (by) { this.hands.nudge(by); return true; }
    const act = { Delete: () => this.remove(), Backspace: () => this.remove(), KeyF: () => this.hands.focus(), Escape: () => this.state.picked && this.choose(null) }[e.code];
    act?.(); return !!act;
  }
  /** Keys that would play or scrub mean nothing while things are being arranged. */
  keeps(e) { return e.code !== 'Space'; }
  /** Which way an arrow key points in the scene, as seen from here. */
  arrow(code) {
    const flat = this.flat, main = (d) => (Math.abs(d[0]) > Math.abs(d[2]) ? [Math.sign(d[0]), 0, 0] : [0, 0, Math.sign(d[2])]), { q } = this.hands.frame.cam;
    const right = flat ? [1, 0, 0] : main(quat.rotate(q, [1, 0, 0])), up = flat ? [0, 1, 0] : v.cross([0, 1, 0], right);
    return { ArrowRight: right, ArrowLeft: v.scale(right, -1), ArrowUp: up, ArrowDown: v.scale(up, -1), ...(flat ? {} : { PageUp: [0, 1, 0], PageDown: [0, -1, 0] }) }[code];
  }
}
