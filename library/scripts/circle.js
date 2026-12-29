// Flies round and round where it was put.
export const props = { radius: 5, speed: 4, sway: 0.6 };
export function start(self, w) { self.state.home = [...self.pos]; self.state.a = w.range(0, 6.28); }
export function update(self, w, dt) {
  const { radius, speed, sway } = self.props, s = self.state; s.a += speed / radius * dt;
  self.pos = [s.home[0] + Math.cos(s.a) * radius, s.home[1] + Math.sin(s.a * 2.3) * sway, s.home[2] - Math.sin(s.a) * radius]; self.rot = [0, s.a * 180 / Math.PI + 180, -18];
}
