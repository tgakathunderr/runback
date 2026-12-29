import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createProject } from '../src/node/create.js';
import { Project } from '../src/node/project.js';
import { Session } from '../src/node/session.js';

/** A throwaway folder, removed when the test ends. */
export function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runback-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}
export function tempProject(t, kind = '3d') { return createProject(path.join(tempDir(t), 'game'), kind); }
export function tempSession(t, kind) { return new Session(new Project(tempProject(t, kind))); }
