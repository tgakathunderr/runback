// Puts the van back on the road when it ends up in the sea or on its side, and lets it be heard.
export const props = { lowest: 0.35, patience: 1.4 };
const FAST = 6;

const place = (self) => ({ pos: v.add(self.pos, [0, 0.4, 0]), rot: self.rot });
export function start(self) { self.state.back = place(self); self.state.lost = 0; }
export function update(self, w, dt) {
  const speed = v.len(self.vel), wet = self.pos[1] < self.props.lowest, stuck = !self.grounded && speed < 0.6;
  self.child('motor').sound.pitch = 0.7 + speed / 9;
  self.child('dust').particles.on = self.grounded && speed > FAST;
  for (const side of ['track_l', 'track_r']) self.child(side).trail.on = self.grounded && !wet;
  if (wet && !self.state.lost) { w.sound('splash'); w.vars.hint = '@hint.wet'; }
  self.state.lost = wet || stuck ? self.state.lost + dt : 0;
  if (self.state.lost < self.props.patience || w.outcome) return;
  Object.assign(self, { pos: [...self.state.back.pos], rot: [...self.state.back.rot] });
  self.body.vel = [0, 0, 0]; self.body.spin = [0, 0, 0]; self.state.lost = 0;
  w.emit('rescued');
}
export const on = {
  // From here on it goes on from the last gate instead of the depot.
  delivered(self) { self.state.back = place(self); },
};
