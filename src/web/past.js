const MOST = 300, TOGETHER_MS = 900;
/** Steps back and forth through a text that is being written. Quick typing is one step; anything else is one each. States are {text, from, to}. */
export class Past {
  constructor(text) { this.now = { text, from: 0, to: 0 }; this.done = []; this.undone = []; this.last = { kind: '', at: -Infinity }; }
  /** The text is now this. kind says how it came about: "type" and "rub" join with more of the same. */
  note(state, kind = '', at = Date.now()) {
    if (state.text === this.now.text) { this.now = state; return; }
    const joins = kind && kind === this.last.kind && at - this.last.at < TOGETHER_MS && !/\n/.test(state.text.slice(state.from - 1, state.from));
    if (!joins) this.done = [...this.done, this.now].slice(-MOST);
    Object.assign(this, { now: state, undone: [], last: { kind, at } });
  }
  undo() { return this.step('done', 'undone'); }
  redo() { return this.step('undone', 'done'); }
  step(from, to) {
    const next = this[from].at(-1); if (!next) return null;
    this[to] = [...this[to], this.now]; this[from] = this[from].slice(0, -1);
    Object.assign(this, { now: next, last: { kind: '', at: -Infinity } });
    return next;
  }
}
