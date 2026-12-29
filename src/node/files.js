import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { RunbackError } from '../core/world.js';

const inside = (root, p) => p === root || p.startsWith(root + path.sep);

/** Absolute path of something in a project. Anything that really leads elsewhere, also through links, is refused. */
export function within(root, rel) {
  const full = path.resolve(root, rel);
  if (!inside(path.resolve(root), full)) throw new RunbackError(`"${rel}" is not inside the project`);
  let real = full;
  while (!fs.existsSync(real) && !isLink(real)) real = path.dirname(real);
  if (isLink(real) && !fs.existsSync(real) || !inside(fs.realpathSync(root), fs.realpathSync(real))) throw new RunbackError(`${rel} is a link that leads outside the project`);
  return full;
}
const isLink = (p) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };

/**
 * Write several files of a project as one step. changes is a list of
 * [relative path, contents], where undefined contents delete the file. If
 * anything fails, every file is put back as it was.
 */
export function writeFiles(root, changes) {
  const tag = randomBytes(4).toString('hex'), staged = [], done = [];
  let now = '';
  try {
    for (const [rel, data] of changes) {
      now = rel;
      const full = within(root, rel), temp = data === undefined ? null : `${full}.${tag}.tmp`;
      if (temp) { fs.mkdirSync(path.dirname(full), { recursive: true }); within(root, rel); fs.writeFileSync(temp, data, { flag: 'wx' }); }
      staged.push({ rel, full, temp, old: fs.existsSync(full) ? fs.readFileSync(full) : null });
    }
    for (const s of staged) {
      done.push(s); now = s.rel;
      if (s.temp) fs.renameSync(s.temp, s.full); else fs.rmSync(s.full, { force: true });
    }
  } catch (e) {
    for (const s of done) if (s.old) fs.writeFileSync(s.full, s.old); else fs.rmSync(s.full, { force: true });
    for (const s of staged) if (s.temp) fs.rmSync(s.temp, { force: true });
    if (e instanceof RunbackError) throw e;
    throw new RunbackError(`nothing was changed, because ${now.replaceAll('\\', '/')} couldn't be written (${e.code || e.message})`);
  }
}
/** Write one file; returns its absolute path. */
export function writeFile(root, rel, data) { writeFiles(root, [[rel, data]]); return path.resolve(root, rel); }
