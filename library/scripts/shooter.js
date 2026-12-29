// Put it on the hero: shoots to where the pointer is, or straight ahead without one, while the action is held.
// In a game for several people it listens to the player of its hero; player sets another.
export const props = { player: 0, shot: 'bolt', action: 'fire', every: 0.25, speed: 18, who: 'enemy', from: [0, 0.3, 0.7], sound: 'shoot' };
export function update(self, w) {
  const { shot, action, every, speed, who, from, sound } = self.props;
  const pad = w.player(self.props.player || self.root.character?.player || 1);
  if (!pad.held(action) || w.time < (self.state.next || 0)) return;
  self.state.next = w.time + every;
  const flat = !self.mesh && !!self.sprite, to = pad.aim(self.pos[1]), way = to ? v.sub(to, self.pos) : null, side = self.sprite?.flip ? -1 : 1;
  const dir = way && v.len(way) > 0.3 ? v.norm(way) : flat ? [side, 0, 0] : self.forward;
  if (!flat && way) self.rot = [0, Math.atan2(dir[0], dir[2]) * 180 / Math.PI, 0];
  const pos = v.add(self.pos, v.add(v.scale(dir, from[2]), [0, from[1], 0]));
  w.spawn(shot, { pos, rot: flat ? [0, 0, Math.atan2(dir[1], dir[0]) * 180 / Math.PI] : [0, Math.atan2(dir[0], dir[2]) * 180 / Math.PI, 0], body: { vel: v.scale(dir, speed) }, script: { use: 'shot', who, by: self.name } });
  if (sound) w.sound(sound, { pos: self });
}
