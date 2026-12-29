// Lets the child motor sound as fast as the car goes. Raises it onto its wheels when it lies on its back.
export const props = { deep: 0.7, high: 12, patience: 2 };
export function start(self) { self.state.lost = 0; }
export function update(self, w, dt) {
  const speed = v.len(self.vel), motor = self.child('motor'); if (motor) motor.sound.pitch = Math.min(3, self.props.deep + speed / self.props.high);
  self.state.lost = quat.rotate(self.q, [0, 1, 0])[1] < 0.3 && speed < 1 ? self.state.lost + dt : 0;
  if (self.state.lost < self.props.patience) return;
  self.state.lost = 0; self.pos = v.add(self.pos, [0, 1, 0]); self.rot = [0, self.rot[1], 0]; self.body.vel = [0, 0, 0]; self.body.spin = [0, 0, 0];
}
