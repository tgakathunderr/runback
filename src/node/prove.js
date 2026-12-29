import { Timeline } from '../agent/timeline.js';
import { parseFile } from './project.js';

/**
 * Make sure changed files still give a game that starts and runs: start every
 * scene they touch, and replay(bundle) whatever else must go on working. Its
 * result comes back, or null. A project that was already stuck may be edited freely.
 */
export function proveChanges(project, bundle, files, host, replay = () => null) {
  const scenes = new Set([bundle.config.main || 'main', ...files.map(parseFile).filter((f) => f.dir === 'scenes').map((f) => f.name)]);
  const attempt = (b) => {
    const next = replay(b);
    for (const scene of scenes) if (b.scenes[scene]) new Timeline(b, { scene, host }).play('wait:1', { stopOnError: false });
    return next || null;
  };
  try { return attempt(bundle); } catch (e) {
    try { attempt(project.ready); } catch { return null; }
    throw e;
  }
}
