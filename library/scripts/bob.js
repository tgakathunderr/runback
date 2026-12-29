// Floats up and down and turns, so that one sees that it can be taken.
export const props = { height: 0.12, speed: 3, spin: 90 };
export function start(self) { self.state.y = self.pos[1]; }
export function update(self, w, dt) {
  const { height, speed, spin } = self.props; self.pos[1] = self.state.y + Math.sin(w.time * speed + self.pos[0]) * height;
  if (spin && !self.sprite) self.rot = [0, w.time * spin % 360, 0];
}
