// Waits at the pier and then sails out to sea, with whatever stands on it.
export const props = { speed: 5, gain: 0.9 };
export const on = {
  sail(self, w) {
    if (self.state.away) return;
    self.state.away = true;
    w.sound('horn', { pos: self, range: 90 });
    for (const side of ['wake_l', 'wake_r']) self.child(side).trail.on = true;
  },
};
export function start(self) { self.state.pace = 0; }
export function update(self, w, dt) {
  if (!self.state.away) return;
  self.state.pace = Math.min(self.props.speed, self.state.pace + self.props.gain * dt);
  self.pos[2] += self.state.pace * dt;
}
