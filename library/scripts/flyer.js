// Flies to and fro in a wave, in 2D. Hurts by touching.
export const props = { who: 'player', much: 1, range: 3, speed: 2, wave: 0.6 };
export function start(self) { self.state.home = [...self.pos]; self.state.t = 0; }
export function update(self, w, dt) {
  const { who, much, range, speed, wave } = self.props, s = self.state; s.t += dt * speed / range; const x = Math.sin(s.t) * range, dx = x + s.home[0] - self.pos[0];
  self.pos = [s.home[0] + x, s.home[1] + Math.sin(s.t * 4) * wave, 0]; if (Math.abs(dx) > 1e-4) self.sprite.flip = dx < 0;
  for (const e of w.near(self.pos, 0.75, who)) e.send('hurt', much);
}
