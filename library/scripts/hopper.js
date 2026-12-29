// Hops about near its home, and towards the player once it sees them. Hurts by touching. Needs a character with control: "script".
export const props = { who: 'player', sight: 7, much: 1, every: 1.1, roam: 3 };
export function start(self, w) { self.state.home = [...self.pos]; self.state.next = w.time + w.range(0, 1); }
export function update(self, w) {
  const { who, sight, much, every, roam } = self.props, s = self.state, goal = w.near(self.pos, sight, who)[0], c = self.character;
  if (goal && v.dist(goal.pos, self.pos) < c.radius + 0.75) goal.send('hurt', much);
  if (self.grounded && w.time > s.next) {
    s.next = w.time + every * w.range(0.8, 1.3); const to = goal ? goal.pos : v.add(s.home, [w.range(-roam, roam), 0, w.range(-roam, roam)]);
    s.dir = v.norm([to[0] - self.pos[0], 0, to[2] - self.pos[2]]); c.want = true; w.sound('step', { pos: self, pitch: 0.7, range: 10 });
  }
  c.move = self.grounded && !c.want ? [0, 0, 0] : s.dir || [0, 0, 0];
  const k = self.grounded ? 1 + Math.sin(w.time * 6) * 0.05 : clamp(1 + self.vel[1] * 0.04, 0.8, 1.25); self.scale = [1 / Math.sqrt(k), k, 1 / Math.sqrt(k)];
}
