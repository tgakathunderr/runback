// Walks between where it stands and patrol, sees the player in front of it, chases and hurts. Needs a character with control: "script".
export const props = { who: 'player', patrol: [0, 0, 4], sight: 9, angle: 60, reach: 1.3, much: 1, every: 1, walk: 0.35, forget: 3 };
export function start(self) { self.state.a = [...self.pos]; self.state.b = v.add(self.pos, self.props.patrol); self.state.to = 'b'; self.state.seen = -99; self.state.next = 0; }
function sees(self, w, goal) {
  const { sight, angle } = self.props, way = v.sub(goal.pos, self.pos), d = v.len(way);
  if (d > sight || (d > 2 && v.dot(v.norm([way[0], 0, way[2]]), self.forward) < Math.cos(angle * Math.PI / 180))) return false;
  const hit = w.raycast(v.add(self.pos, [0, 0.5, 0]), v.norm(way), d, { ignore: [self] }); return !hit || hit.entity.root === goal;
}
const steer = (self, to, pace) => { const way = [to[0] - self.pos[0], 0, to[2] - self.pos[2]]; self.character.move = v.len(way) > 0.3 ? v.scale(v.norm(way), pace) : [0, 0, 0]; return v.len(way) <= 0.3; };
export function update(self, w) {
  const { who, reach, much, every, walk, forget, sight } = self.props, s = self.state, goal = w.near(self.pos, sight * 1.5, who)[0];
  if (goal && sees(self, w, goal)) { if (w.time - s.seen > forget) w.emit('noticed', self.name); s.seen = w.time; s.last = [...goal.pos]; }
  if (w.time - s.seen > forget) { if (steer(self, s[s.to], walk)) s.to = s.to === 'a' ? 'b' : 'a'; return; }
  const close = goal && v.dist(goal.pos, self.pos) < reach;
  if (!close) { const way = w.path(self.pos, s.last); steer(self, way?.[1] || way?.[0] || s.last, 1); return; }
  self.character.move = [0, 0, 0]; self.lookAt([goal.pos[0], self.pos[1], goal.pos[2]]);
  if (w.time >= s.next) { s.next = w.time + every; goal.send('hurt', much); w.sound('hit', { pos: self }); if (self.animator) { self.animator.over = ''; self.animator.over = 'punch'; } }
}
