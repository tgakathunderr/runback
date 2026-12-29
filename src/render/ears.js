import { v, quat, clamp } from '../core/math.js';

const SIDE = 0.85, WIDE = 2;
/** How low and how high a sound can be played, compared to how it was made. */
export const LOWEST = 0.1;
export const HIGHEST = 8;
/** The pitch that a sound is played at. A script can write anything into a component, and speakers refuse what is no number. */
export const pitchOf = ({ pitch }) => (Number.isFinite(pitch) ? clamp(pitch, LOWEST, HIGHEST) : 1);
/** Where a player listens from: the thing their camera follows, facing the way the camera does. Null without a camera. */
export function earOf(world, player = 1) {
  const cam = world.camera(player);
  if (!cam) return null;
  const t = world.xform(cam), who = cam.camera.follow && world.get(cam.camera.follow, cam);
  return { at: who ? world.xform(who).p : t.p, right: quat.rotate(t.q, [1, 0, 0]), flat: world.flat };
}
/** How a sound from a place arrives: {volume, pan} with pan from -1 (left) to 1. Without a range it is the same everywhere. */
export function heard(ear, { pos, range, volume = 1 }) {
  if (!Number.isFinite(volume)) return { volume: 0, pan: 0 };
  if (!ear || !pos || !range) return { volume, pan: 0 };
  const d = v.sub(pos, ear.at), far = v.len(ear.flat ? [d[0], d[1], 0] : d);
  return { volume: volume * Math.max(0, 1 - far / range) ** 2, pan: SIDE * v.dot(ear.right, d) / (far + WIDE) };
}
/** How loud this person wants it, in w.saved: {all, music} from 0 to 1. music is for what repeats and comes from nowhere in particular. */
export const levels = ({ saved }) => ({ all: level(saved?.volume), music: level(saved?.music) });
const level = (x) => (Number.isFinite(x) ? clamp(x, 0, 1) : 1);
/** The repeating sounds of a moment, from scripts and from entities, as {key: {sound, volume, pitch, pos, range}}. The same music in the next scene has the same key, so it plays on. In a pause only those without a place do. */
export function humming(world) {
  const still = ({ range }) => world.paused && range, out = new Map(Object.entries(world.tunes).filter(([, l]) => !still(l)));
  for (const e of world.list) {
    const s = e.sound;
    if (!s?.play || !e.alive || still(s) || !(s.loop || world.bundle.sounds[s.play]?.loop)) continue;
    out.set(s.range ? `${e.id}:${s.play}` : s.play, { sound: s.play, volume: s.volume, ...(s.pitch === 1 ? {} : { pitch: s.pitch }), range: s.range, pos: s.range ? world.xform(e).p : null });
  }
  return out;
}
