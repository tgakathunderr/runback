// For a weapon in a hand (attach). The action swings it, and everything with the tag in front of the hero is hurt.
export const props = { action: 'fire', who: 'enemy', much: 1, reach: 1.7, every: 0.45, move: 'slash', sound: 'swing' };
export function update(self, w) {
  const { action, reach, who, much, every, move, sound } = self.props, me = self.root;
  if (!w.player(self.root.character?.player || 1).pressed(action) || w.time < (self.state.next || 0)) return;
  self.state.next = w.time + every; w.sound(sound, { pos: me }); w.after(0.15, 'land');
  if (me.animator) { me.animator.over = ''; me.animator.over = move; }
}
export const on = { land(self, w) {
  const { reach, who, much } = self.props, me = self.root, f = me.forward;
  for (const e of w.near(v.add(me.pos, v.scale(f, reach * 0.6)), reach, who)) if (e.root !== me) { e.root.send('hurt', much); w.sound('hit', { pos: e }); }
} };
