import { RunbackError } from '../core/world.js';
import { parseFile } from './project.js';
import { makeHost } from './host.js';

/** Trying out happens while somebody types, so a script that never ends must not hold it up for long. */
const TRIAL_MS = 700;
const isText = (file) => /\.(js|json)$/.test(file);
/** The files of a project for a person who writes them in the studio: reading, trying out, saving. */
export class Desk {
  /** history is where saved changes go, so that they can be taken back. */
  constructor(project, history) { Object.assign(this, { project, history, host: makeHost({ timeout: TRIAL_MS }) }); }

  /** Every file with its size in bytes and whether it can be written as text. */
  list() {
    this.project.refresh();
    return { files: [...this.project.texts].map(([file, text]) => ({ file, size: Buffer.byteLength(text), text: isText(file) })) };
  }
  read(file) {
    const f = parseFile(file).file; this.project.refresh();
    return isText(f) ? { file: f, text: this.project.read(f) } : { file: f, text: null, note: this.project.read(f) };
  }
  /** Everything that is wrong or odd in the project if this text were in the file. Nothing is saved. */
  trial({ file, text } = {}) { return this.project.trial([{ file: textFile(file), text: whole(text) }], this.host); }
  /** Save a text, and say how it stands in the file now. was is what the file said when the person opened it, null for a new one: work of others is never written over. */
  write({ file, text, was } = {}) { const f = this.same(textFile(file), was); return { ...this.history.edit([{ file: f, text: whole(text) }]), text: this.project.texts.get(f) }; }
  remove({ file, was } = {}) { return this.history.edit([{ file: this.same(textFile(file), was), delete: true }]); }

  same(file, was) {
    this.project.refresh(); const now = this.project.texts.get(file);
    if (was === null || was === undefined) { if (now !== undefined) throw new RunbackError(`${file} exists already; pick another name`); return file; }
    if (now === undefined) throw new RunbackError(`${file} isn't there any more. Copy your text if you need it, and make a new file`);
    if (now !== was) throw new RunbackError(`${file} was changed by somebody else since you opened it. Open it again to see how, and copy your text first if you need it`);
    return file;
  }
}
function textFile(file) {
  const f = parseFile(file ?? '').file;
  if (!isText(f)) throw new RunbackError(`${f} isn't text, so it can't be written here; copy the file into its folder instead`);
  return f;
}
function whole(text) { if (typeof text !== 'string') throw new RunbackError('expected {file, text}'); return text; }
