// Walks to and fro in a 2D scene, turning at walls and edges. Hurts by touching; jump on its head to beat it. Needs a character with control: "script".
export const props = { who: 'player', much: 1, stomp: true, dir: -1 };
export function start(self) { self.state.dir = self.props.dir; }
export function update(self, w) {
  const { who, much, stomp } = self.props, s = self.state, c = self.character, r = c.radius, foot = [self.pos[0] + s.dir * (r + 0.1), self.pos[1], 0];
  const wall = w.raycast(self.pos, [s.dir, 0, 0], r + 0.15, { ignore: [self, who] }), floor = w.raycast(foot, [0, -1, 0], c.height / 2 + 0.6, { ignore: [self, who] });
  if (self.grounded && (wall || !floor)) s.dir *= -1;
  c.move = [s.dir, 0, 0];
  for (const e of w.near(self.pos, r + 0.8, who)) {
    const dx = Math.abs(e.pos[0] - self.pos[0]), dy = e.pos[1] - self.pos[1]; if (dx > r + 0.4 || Math.abs(dy) > c.height) continue;
    if (stomp && dy > c.height * 0.45 && e.vel[1] < 0) { self.send('hurt', 1); if (e.character) e.character.vel = [e.character.vel[0], 9, 0]; } else if (dy < c.height * 0.45) e.send('hurt', much);
  }
}
