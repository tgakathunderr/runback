import { RunbackError } from '../core/world.js';
import { makeHost } from './host.js';
import { proveChanges } from './prove.js';

const MOST = 200, TOGETHER_MS = 1200;
const keysOf = (changes) => JSON.stringify(changes.map((c) => [c.file, Object.keys(c.set || c.json || {})]));

/** Changes made by hand in the studio, so that they can be taken back. What the agent writes in between is never undone. */
export class History {
  constructor(project, clock = Date.now) { this.project = project; this.clock = clock; this.host = makeHost(); this.done = []; this.undone = []; }
  /** Nothing is written that keeps the game from starting. */
  proof(files) { return (bundle) => { proveChanges(this.project, bundle, files, this.host); }; }
  /** Apply changes like Project.edit. With together, quick steps on the same fields, such as those of a held arrow key, count as one. */
  edit(changes, { together = false } = {}) {
    const result = this.project.edit(changes, this.host, (bundle) => this.proof(changes.map((c) => c.file))(bundle)), files = result.files.map((f) => [f, result.was.get(f), this.project.texts.get(f)]);
    const last = this.done.at(-1), keys = keysOf(changes), at = this.clock();
    const more = together && last?.keys === keys && at - last.at < TOGETHER_MS && files.every(([f, was]) => last.files.some(([g, , now]) => f === g && was === now));
    const step = { keys, at, files: more ? files.map(([f, , now]) => [f, last.files.find(([g]) => g === f)[1], now]) : files };
    this.done = [...(more ? this.done.slice(0, -1) : this.done), step].slice(-MOST); this.undone = [];
    return result;
  }
  undo() { return this.move('done', 'undone', 1, 'undo'); }
  redo() { return this.move('undone', 'done', 2, 'redo'); }
  /** Put the files of the last step in one list to how they were (1) or became (2), and note it in the other. */
  move(from, to, which, word) {
    const step = this[from].at(-1);
    if (!step) throw new RunbackError(`there is nothing to ${word}`);
    this.project.refresh();
    const other = step.files.find(([f, ...texts]) => this.project.texts.get(f) !== texts[2 - which]);
    if (other) throw new RunbackError(`${other[0]} has changed since, so this step can't be ${word === 'undo' ? 'undone' : 'done again'} without losing that work`);
    const result = this.project.restore(step.files.map((x) => [x[0], x[which]]), this.host, this.proof(step.files.map(([f]) => f)));
    this[from] = this[from].slice(0, -1); this[to] = [...this[to], { ...step, at: -Infinity }];
    return result;
  }
}
