// Ends the run on touch. A stompable one can be squashed from above instead.
export const props = { stompable: false };

export function onEnter(self, w, other) {
  if (!other.is('player')) return;
  const above = other.pos[1] - self.pos[1] > 0.45 && other.vel[1] < 0;
  if (!self.props.stompable || !above) { other.send('hurt', `${self.from} got you`); return; }
  other.vel = [other.vel[0], 9, 0];
  w.sound('stomp');
  w.spawn('puff', { pos: self.pos });
  self.destroy();
}
