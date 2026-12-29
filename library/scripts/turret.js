// Turns its child "head" to the nearest target it can see, and shoots at it.
export const props = { who: 'player', sight: 12, every: 1.4, speed: 11, shot: 'bolt', sound: 'shoot' };
export function update(self, w, dt) {
  const { who, sight, every, speed, shot, sound } = self.props, head = self.child('head'), eye = v.add(self.worldPos, [0, 0.9, 0]);
  const goal = w.near(eye, sight, who)[0], way = goal && v.sub(goal.worldPos, eye), seen = goal && w.raycast(eye, v.norm(way), sight, { ignore: [self] })?.entity.root === goal;
  if (!seen) { head.rot = [0, head.rot[1] + 30 * dt, 0]; self.state.next = w.time + 0.6; return; }
  head.rot = [0, Math.atan2(way[0], way[2]) * 180 / Math.PI - self.rot[1], 0];
  if (w.time < (self.state.next || 0)) return;
  self.state.next = w.time + every; const dir = v.norm(way);
  w.spawn(shot, { pos: v.add(eye, v.scale(dir, 0.8)), rot: [0, Math.atan2(dir[0], dir[2]) * 180 / Math.PI, 0], body: { vel: v.scale(dir, speed) }, script: { use: 'shot', who, by: self.name } });
  if (sound) w.sound(sound, { pos: self });
}
