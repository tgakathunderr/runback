// Strolls about near its home and stops now and then. follow: a tag to go after instead. Needs a character with control: "script".
export const props = { roam: 5, pace: 0.4, follow: '', near: 2.2 };
export function start(self, w) { self.state.home = [...self.pos]; self.state.to = [...self.pos]; self.state.until = w.range(0, 2); }
export function update(self, w) {
  const { roam, pace, follow, near } = self.props, s = self.state, friend = follow && w.near(self.pos, 40, follow)[0];
  if (s.still) { self.character.move = [0, 0, 0]; return; }
  if (friend) {
    const d = v.flat(friend.pos, self.pos), way = d > near ? w.path(self.pos, friend.pos) : null, to = way?.[1] || way?.[0] || friend.pos;
    self.character.move = d > near ? v.scale(v.norm([to[0] - self.pos[0], 0, to[2] - self.pos[2]]), clamp((d - near) / 2, 0.3, 1)) : [0, 0, 0]; return;
  }
  if (w.time > s.until) { s.until = w.time + w.range(3, 7); s.to = w.chance(0.3) ? [...self.pos] : v.add(s.home, [w.range(-roam, roam), 0, w.range(-roam, roam)]); }
  const way = [s.to[0] - self.pos[0], 0, s.to[2] - self.pos[2]]; self.character.move = v.len(way) > 0.4 ? v.scale(v.norm(way), pace) : [0, 0, 0];
}
export const on = { talking(self, w, yes) { self.state.still = yes; } };
