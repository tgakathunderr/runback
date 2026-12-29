import { colour, shifted, broken, remarked, lineAt } from './ink.js';
import { Past } from './past.js';

const el = (tag, props = {}, ...kids) => { const x = Object.assign(document.createElement(tag), props); x.append(...kids); return x; };
const LINE = 20, AROUND = 6, PLAIN_FROM = 400000, LONG_LINE = 2000, SHOWN = 8;
const PAIRS = { '(': ')', '[': ']', '{': '}' };

/**
 * A text to write in, with colours, line numbers, marks for problems and
 * suggestions. The writing itself is an ordinary text box; the colours lie
 * under it, drawn only for the lines in sight.
 */
export class Paper {
  /** on: {change(text), save(), suggest(text, at, asked)}. */
  constructor(root, on) {
    Object.assign(this, { on, kind: '', lines: [[]], marks: new Map(), past: new Past(''), offer: null, leaving: false });
    this.box = el('textarea', { className: 'writing', spellcheck: false, wrap: 'off', autocomplete: 'off', autocapitalize: 'off' });
    this.ink = el('pre', { className: 'ink', ariaHidden: 'true' }); this.gutter = el('div', { className: 'gutter', ariaHidden: 'true' }); this.offers = el('ul', { className: 'offers', id: 'offers', hidden: true }); this.offers.setAttribute('role', 'listbox');
    this.sheet = el('div', { className: 'page' }, this.ink, this.box, this.offers); root.replaceChildren(this.gutter, this.sheet);
    this.box.setAttribute('aria-controls', 'offers'); this.box.setAttribute('aria-autocomplete', 'list');
    this.box.addEventListener('input', (e) => this.typed(e)); this.box.addEventListener('keydown', (e) => this.key(e)); this.box.addEventListener('scroll', () => { this.close(); this.draw(); });
    this.box.addEventListener('beforeinput', (e) => { if (e.inputType.startsWith('history')) { e.preventDefault(); this.travel(e.inputType === 'historyUndo' ? 'undo' : 'redo'); } });
    this.box.addEventListener('blur', () => { this.close(); this.leaving = false; }); this.box.addEventListener('pointerdown', () => this.close());
    new ResizeObserver(() => this.draw()).observe(this.sheet);
  }
  get text() { return this.box.value; }
  get state() { return { text: this.box.value, from: this.box.selectionStart, to: this.box.selectionEnd }; }

  /** Show another file. past is what was done to it before, so that undoing goes on where it stopped. */
  open(text, { kind = '', past = new Past(text), label = '', fixed = false } = {}) {
    Object.assign(this, { kind, past, marks: new Map() }); this.box.readOnly = fixed; this.box.setAttribute('aria-label', label);
    this.close(); this.box.value = text; this.box.setSelectionRange(0, 0); this.box.scrollTo(0, 0); this.read(); this.draw();
  }
  /** Another text from outside, such as a field or a handle; one step that can be undone. */
  put(text) { if (text === this.text) return; const at = Math.min(this.box.selectionStart, text.length); this.write({ text, from: at, to: at }, '', false); }
  write(state, kind = '', follow = true) {
    const { scrollTop, scrollLeft } = this.box;
    this.box.value = state.text; this.box.setSelectionRange(state.from, state.to); this.box.scrollTo(scrollLeft, scrollTop);
    this.past.note(state, kind); this.read(); if (follow) this.follow(); this.draw(); this.on.change(state.text);
  }
  read() { this.lines = colour(this.text, this.text.length < PLAIN_FROM ? this.kind : ''); }
  typed(e) {
    this.past.note(this.state, e.inputType === 'insertText' ? 'type' : /^delete/.test(e.inputType) ? 'rub' : ''); this.read(); this.draw(); this.on.change(this.text);
    if (!e.isComposing && e.inputType === 'insertText' && /[\w.'"/]/.test(e.data || '')) this.ask(false); else if (this.offer && /^delete/.test(e.inputType)) this.ask(false); else this.close();
  }
  travel(way) { const next = this.past[way](); if (!next) return; this.box.value = next.text; this.box.setSelectionRange(next.from, next.to); this.read(); this.follow(); this.draw(); this.on.change(next.text); }

  key(e) {
    if (e.isComposing) return;
    const act = this.offer ? this.choosing(e) : null, main = e.ctrlKey || e.metaKey;
    const run = act || (main && !e.altKey ? { s: () => this.on.save(), z: () => this.travel(e.shiftKey ? 'redo' : 'undo'), y: () => this.travel('redo'), ' ': () => this.ask(true), '/': () => { if (this.kind === 'js') this.write(remarked(this.state)); } }[e.key.toLowerCase()] : this.plainKey(e));
    if (run) { e.preventDefault(); e.stopPropagation(); if (!this.box.readOnly || e.key.toLowerCase() === 's') run(); }
  }
  plainKey(e) {
    if (e.key === 'Escape') { this.leaving = true; return null; } // after Escape, Tab leaves the text as it does everywhere else
    if (e.key === 'Tab') return this.leaving ? null : () => this.write(shifted(this.state, e.shiftKey));
    this.leaving = false; const { text, from, to } = this.state;
    if (e.key === 'Enter') return () => this.write(broken(this.state));
    if (PAIRS[e.key] && from !== to) return () => this.write({ text: text.slice(0, from) + e.key + text.slice(from, to) + PAIRS[e.key] + text.slice(to), from: from + 1, to: to + 1 });
    return null;
  }

  // --- suggestions ------------------------------------------------------------
  ask(asked) {
    const { from, to } = this.state, found = from === to && !this.box.readOnly ? this.on.suggest(this.text, from, asked) : null;
    if (!found) { this.close(); return; }
    this.offer = { ...found, at: 0 };
    this.offers.replaceChildren(...found.list.map((o, i) => { const li = el('li', { id: `offer-${i}` }, el('b', { textContent: o.say }), el('span', { textContent: o.doc })); li.setAttribute('role', 'option'); li.addEventListener('pointerdown', (e) => { e.preventDefault(); this.offer.at = i; this.take(); }); return li; }));
    this.offers.hidden = false; this.place(from); this.pick(0);
  }
  place(at) {
    const before = this.text.slice(0, at), row = before.split('\n').length - 1, col = at - before.lastIndexOf('\n') - 1, { clientWidth, clientHeight, scrollLeft, scrollTop } = this.box;
    const x = col * this.letter - scrollLeft, y = (row + 1) * LINE - scrollTop, high = Math.min(this.offers.offsetHeight, SHOWN * 24);
    Object.assign(this.offers.style, { left: `${Math.max(0, Math.min(x, clientWidth - this.offers.offsetWidth - 4))}px`, top: `${y + high > clientHeight && y - LINE - high > 0 ? y - LINE - high : y + 4}px` });
  }
  choosing(e) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], n = this.offer.list.length;
    if (step) return () => this.pick((this.offer.at + step + n) % n);
    return { Enter: () => this.take(), Tab: () => this.take(), Escape: () => this.close() }[e.key] || null;
  }
  pick(i) {
    this.offer.at = i; [...this.offers.children].forEach((li, k) => li.setAttribute('aria-selected', k === i));
    this.offers.children[i].scrollIntoView({ block: 'nearest' }); this.box.setAttribute('aria-activedescendant', `offer-${i}`);
  }
  take() {
    const { from, to, list, at } = this.offer, { text, back } = list[at], end = from + text.length - back; this.close();
    this.write({ text: this.text.slice(0, from) + text + this.text.slice(to), from: end, to: end }); if (/[:(]\s?$/.test(text)) this.ask(false);
  }
  close() { this.offer = null; this.offers.hidden = true; this.box.removeAttribute('aria-activedescendant'); }

  // --- drawing ------------------------------------------------------------------
  /** Width of one letter; all of them are as wide. */
  get letter() { if (!this.wide) { const g = document.createElement('canvas').getContext('2d'); g.font = getComputedStyle(this.box).font; this.wide = g.measureText('0'.repeat(100)).width / 100; } return this.wide; }
  /** Problems to show beside their lines: [{line, msg, level}]. */
  mark(list) { this.marks = new Map(); for (const p of list) if (p.line) { const m = this.marks.get(p.line); this.marks.set(p.line, { bad: m?.bad || p.level !== 'warn', msg: m ? `${m.msg}\n${p.msg}` : p.msg }); } this.draw(); }
  draw() {
    const { scrollTop, scrollLeft, clientHeight, clientWidth } = this.box, first = Math.max(0, Math.floor(scrollTop / LINE) - AROUND), last = Math.min(this.lines.length, Math.ceil((scrollTop + clientHeight) / LINE) + AROUND);
    const rows = this.lines.slice(first, last), place = `translate(${-scrollLeft}px, ${first * LINE - scrollTop}px)`, here = this.letter, side = [Math.floor(scrollLeft / here), Math.ceil((scrollLeft + clientWidth) / here)];
    this.ink.style.transform = place; this.gutter.style.setProperty('--shift', `${first * LINE - scrollTop}px`);
    this.ink.replaceChildren(...rows.map((l, i) => { const m = this.marks.get(first + i + 1); return el('span', { className: `line${m ? (m.bad ? ' bad' : ' odd') : ''}` }, ...this.words(l, side)); }));
    this.gutter.replaceChildren(...rows.map((_, i) => { const m = this.marks.get(first + i + 1); return el('span', { textContent: first + i + 1, className: m ? (m.bad ? 'bad' : 'odd') : '', title: m?.msg || '' }); }));
  }
  /** The coloured words of a line. Of a very long one only those in sight, with room for the rest. */
  words(line, [from, to]) {
    const long = line.reduce((n, [, s]) => n + s.length, 0) > LONG_LINE; let at = 0;
    const out = line.map(([className, s]) => { const start = at; at += s.length; const shown = long ? s.slice(Math.max(0, from - start), Math.max(0, to - start)) : s; return shown ? el('span', { className, textContent: shown }) : ''; }).filter(Boolean);
    return long ? [' '.repeat(from), ...out] : out;
  }
  /** Bring the cursor into sight. */
  follow() {
    const { text, from } = this.state, row = lineAt(text, from) - 1, x = (from - text.lastIndexOf('\n', from - 1) - 1) * this.letter, { scrollTop, scrollLeft, clientHeight, clientWidth } = this.box;
    if (row * LINE < scrollTop || (row + 2) * LINE > scrollTop + clientHeight) this.box.scrollTop = Math.max(0, row * LINE - clientHeight / 3);
    if (x < scrollLeft || x + 40 > scrollLeft + clientWidth) this.box.scrollLeft = Math.max(0, x - clientWidth / 2);
  }
  /** Put the cursor at the start of a line. */
  go(line) { const at = this.text.split('\n').slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0); this.box.focus(); this.box.setSelectionRange(at, at); this.follow(); this.draw(); }
  /** Choose the next place where these words stand; says whether there is one. */
  find(words) {
    const low = this.text.toLowerCase(), w = words.toLowerCase(), next = w ? low.indexOf(w, this.box.selectionEnd) : -1, at = next < 0 && w ? low.indexOf(w) : next;
    if (at < 0) return false;
    this.box.setSelectionRange(at, at + w.length); this.follow(); this.draw(); return true;
  }
}
