import { showValue, readValue, hexOf } from './panel.js';

/** Draws the groups of fields from panel.js and reports what a person changes in them. */

const el = (tag, props = {}, ...kids) => { const x = Object.assign(document.createElement(tag), props); x.append(...kids); return x; };
const LONG = new Set(['list', 'obj', 'any']);
/** About as many characters fit on a line of a box. */
const PER_LINE = 26;

export class Fields {
  /** on: {change(group, key, value), remove(group), add(component), wrong(message)}. names(kind) lists assets, or entities without a kind. */
  constructor(root, on, names) { Object.assign(this, { root, on, names, open: new Set(['', 'mesh', 'sprite', 'settings']) }); }

  /** Show groups of fields. What is being typed right now and what is folded open stay as they are. */
  show({ groups, more = [] }, about) {
    const typing = this.typing(), top = this.root.scrollTop;
    this.root.replaceChildren(...groups.map((g) => this.group(g, about)), ...(more.length ? [this.adder(more)] : []), el('datalist', { id: 'entity-names' }, ...this.names().map((value) => el('option', { value }))));
    this.root.scrollTop = top;
    if (typing) this.resume(typing);
  }
  message(...lines) { this.root.replaceChildren(...lines.map((textContent) => el('p', { className: 'hint', textContent }))); }

  typing() {
    const at = document.activeElement;
    if (!this.root.contains(at) || !at.dataset.at) return null;
    return { at: at.dataset.at, text: at.value, fresh: 'defaultValue' in at && at.type !== 'checkbox' && at.value !== at.defaultValue };
  }
  resume({ at, text, fresh }) {
    const again = [...this.root.querySelectorAll('[data-at]')].find((x) => x.dataset.at === at);
    if (!again) return;
    if (fresh) again.value = text;
    again.focus({ preventScroll: true });
  }

  group(g, about) {
    const shown = g.rows.filter((r) => r.set), rest = g.rows.filter((r) => !r.set), id = `${g.key}:${g.title}`;
    const box = this.folding(id, g.title, g.doc, this.open.has(g.key) || this.open.has(id));
    box.className = 'group';
    if (g.removable) {
      const b = el('button', { type: 'button', className: 'drop', textContent: 'Remove', title: `Take ${g.title} away` });
      b.addEventListener('click', () => this.on.remove(g.key)); box.append(b);
    }
    box.append(...shown.map((r) => this.row(g.key, r, about)));
    if (rest.length) {
      const all = this.folding(`${id}+`, shown.length ? `${rest.length} more` : `${rest.length} settings`, 'Settings that have their usual value', this.open.has(`${id}+`));
      all.className = 'rest'; all.append(...rest.map((r) => this.row(g.key, r, about))); box.append(all);
    }
    return box;
  }
  folding(id, title, doc, open) {
    const d = el('details', { open }, el('summary', { textContent: title, title: doc }));
    d.addEventListener('toggle', () => { if (d.open) this.open.add(id); else { this.open.delete(id); this.open.delete(id.split(':')[0]); } });
    return d;
  }
  adder(more) {
    const pick = el('select', { ariaLabel: 'Component to add' }, ...more.map((value) => el('option', { value, textContent: value }))), b = el('button', { type: 'button', textContent: 'Add it' });
    b.addEventListener('click', () => { this.open.add(pick.value); this.on.add(pick.value); });
    return el('div', { className: 'adder' }, el('span', { textContent: 'Give it' }), pick, b);
  }

  row(group, r, about) {
    const { key, field, value, own } = r, name = `${group}.${key}`, id = `f-${name.replace(/\W/g, '-')}`;
    const send = (x) => this.on.change(group, key, x), attempt = (fn) => () => { try { send(fn()); } catch (e) { this.on.wrong(`${key}: ${e.message}`); } };
    const controls = this.controls({ field, value, id, name, attempt, own, about }), label = el('label', { htmlFor: id, textContent: key, title: field.doc });
    const row = el('div', { className: `row${own ? ' own' : ''}${LONG.has(field.t) ? ' tall' : ''}` }, label, el('div', { className: 'value' }, ...controls));
    if (own) {
      const back = el('button', { type: 'button', className: 'back', title: `Back to what ${key} is without this`, ariaLabel: `Reset ${key}`, textContent: '×' });
      back.addEventListener('click', () => send(null)); row.append(back);
    }
    return row;
  }
  /** The boxes for one value. Every one of them carries data-at, so that the cursor finds its way back after a change. */
  controls({ field, value, id, name, attempt, about }) {
    const box = (props, part = 0) => { const x = el('input', { ...props, ...(part ? {} : { id }), title: field.doc }); x.defaultValue = x.value; x.dataset.at = `${name}.${part}`; return x; };
    const select = (options) => {
      const s = el('select', { id, title: field.doc }, ...options.map((o) => el('option', { value: o, textContent: o || '(none)', selected: o === value })));
      s.dataset.at = `${name}.0`; s.addEventListener('change', attempt(() => s.value || null)); return [s];
    };
    if (field.t === 'bool') { const c = box({ type: 'checkbox', checked: !!value }); c.addEventListener('change', attempt(() => c.checked)); return [c]; }
    if (field.t === 'vec3' || field.t === 'vec2') return this.vector({ field, value, box, attempt, name, flat: about?.flat });
    if (field.t === 'one') return select(field.opts);
    if (field.t === 'asset') { const all = [...(field.extra || []), ...this.names(field.kind)]; return select([...new Set(['', ...(value && !all.includes(value) ? [value] : []), ...all])]); }
    if (LONG.has(field.t)) return this.writing({ field, value, id, name, attempt });
    const text = box({ type: field.t === 'num' || field.t === 'int' ? 'number' : 'text', value: showValue(field, value), step: field.t === 'int' ? 1 : 'any', autocomplete: 'off', spellcheck: false });
    if (field.min !== undefined) text.min = field.min;
    if (field.max !== undefined) text.max = field.max;
    if (field.t === 'ref') text.setAttribute('list', 'entity-names');
    text.addEventListener('change', attempt(() => readValue(field, text.value, value)));
    if (field.t !== 'color') return [text];
    const swatch = el('input', { type: 'color', value: hexOf(value), ariaLabel: 'Choose a colour' });
    swatch.addEventListener('change', attempt(() => swatch.value)); return [swatch, text];
  }
  vector({ field, value, box, attempt, name, flat }) {
    const parts = field.t === 'vec2' ? 2 : 3, x = Array.isArray(value) ? value : Array(parts).fill(value ?? 0), one = flat && name === '.rot' ? [2] : flat && name === '.pos' && !x[2] ? [0, 1] : [...x.keys()].slice(0, parts);
    const inputs = one.map((k, i) => { const b = box({ type: 'number', step: 'any', value: String(x[k] ?? 0) }, i); b.setAttribute('aria-label', `${name.split('.').pop()} ${'xyz'[k]}`); return b; });
    // All boxes are read, because another one may have changed since these were drawn.
    const all = () => Array.from({ length: parts }, (_, k) => (one.includes(k) ? readValue({ t: 'num' }, inputs[one.indexOf(k)].value) ?? field.d?.[k] ?? 0 : x[k] ?? 0));
    for (const b of inputs) b.addEventListener('change', attempt(() => all()));
    return inputs;
  }
  writing({ field, value, id, name, attempt }) {
    const text = showValue(field, value), lines = field.t === 'list' && !text.startsWith('['), t = el('textarea', { id, value: text, className: lines ? 'lines' : '', rows: Math.min(12, lines ? text.split('\n').length : Math.ceil(text.length / PER_LINE) || 1), spellcheck: false, title: field.doc });
    t.defaultValue = text; t.dataset.at = `${name}.0`; t.addEventListener('change', attempt(() => readValue(field, t.value, value)));
    return [t];
  }
}
