import { PRESSABLE, change, readPress, shown } from '../core/controls.js';
import { RunbackError } from '../core/world.js';

/** What in w.saved is about the person in front of the screen and not about the game: how loud it is, and in which language. */
const PERSONAL = ['volume', 'music', 'language'];
const chosen = (saved) => Object.fromEntries(PERSONAL.filter((k) => saved[k] !== undefined).map((k) => [k, saved[k]]));

/**
 * What everybody sets for themselves in a game for several. The world is the same for all of them and must stay so,
 * so these few settings never get into it: they are kept on this device, and laid over w.saved only while a picture or sound is made.
 */
export class Own {
  /** keep is where this device keeps w.saved; what it knows from games played alone counts here, too. */
  constructor(keep) { this.keep = keep; this.set = chosen(keep.read()); }
  /** What fn returns while w.saved shows the settings of this person. */
  over(world, fn) {
    const { saved } = world;
    world.saved = { ...saved, ...this.set };
    try { return fn(); } finally { world.saved = saved; }
  }
  /** Takes a press of a control for one of these settings out of someone's inputs, and does it here. Returns what is left for the game to hear. */
  take(world, frame) {
    const press = readPress(frame.ui), e = press && world.get(press.name), key = e?.ui && this.settingOf(world, e.ui);
    if (!key || !shown(e)) return frame;
    const { ui, ...rest } = frame, { saved, vars } = world, mine = { saved: { ...saved, ...this.set }, vars };
    try { change(mine, e, press.raw); } catch (err) { if (!(err instanceof RunbackError)) throw err; return frame; } // the game says what is wrong with it
    this.set = chosen(mine.saved); this.keep.write({ ...this.keep.read(), ...this.set });
    return rest;
  }
  settingOf(world, { kind, value }) {
    const key = PRESSABLE.includes(kind) && kind !== 'button' && typeof value === 'string' && value.startsWith('saved.') && !Object.hasOwn(world.vars, 'saved') ? value.slice(6) : '';
    return PERSONAL.includes(key) ? key : '';
  }
}
