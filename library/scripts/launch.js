// Throws up whatever lands on it. Needs a trigger body.
export const props = { power: 14, sound: 'spring' };
export function onEnter(self, w, other) {
  const e = other.root, mover = e.character || (e.body?.kind === 'dynamic' ? e.body : null);
  if (!mover) return;
  mover.vel = [mover.vel[0], self.props.power, mover.vel[2]]; w.sound(self.props.sound, { pos: self });
  const pad = self.child('pad'); if (pad) { pad.scale = [1, 0.4, 1]; w.tween(pad, 'scale', [1, 1, 1], 0.5, 'bounce'); }
}
