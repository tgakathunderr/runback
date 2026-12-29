// Floats straight at the player, through walls, once they are near. Hurts by touching.
export const props = { who: 'player', sight: 9, speed: 1.8, much: 1 };
export function start(self) { self.state.y = self.pos[1]; }
export function update(self, w, dt) {
  const { who, sight, speed, much } = self.props, goal = w.near(self.pos, sight, who)[0]; self.pos[1] = self.state.y + Math.sin(w.time * 2) * 0.15;
  if (!goal) return;
  const way = [goal.pos[0] - self.pos[0], 0, goal.pos[2] - self.pos[2]], d = v.len(way);
  if (d > 0.1) { self.pos = v.add(self.pos, v.scale(v.norm(way), Math.min(d, speed * dt))); self.lookAt([goal.pos[0], self.pos[1], goal.pos[2]]); }
  if (d < 0.8 && Math.abs(goal.pos[1] - self.pos[1]) < 1.5) goal.send('hurt', much);
}
