// Walks back and forth around where it started.
export const props = { range: 2, speed: 1.5 };

export function start(self) { self.state.home = self.pos[0]; self.state.dir = -1; }

export function update(self, w, dt) {
  self.pos[0] += self.state.dir * self.props.speed * dt;
  if (Math.abs(self.pos[0] - self.state.home) >= self.props.range) self.state.dir = self.pos[0] > self.state.home ? -1 : 1;
  self.sprite.flip = self.state.dir < 0;
}
