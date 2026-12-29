// Opens its child "lid" when the player stands near and presses use, or at once with byHand false. Then what is inside comes out.
export const props = { who: 'player', near: 1.8, holds: 'coin', many: 3, byHand: true, sound: 'chime' };
export function update(self, w) {
  const { who, near, byHand } = self.props;
  if (self.state.open || !w.near(self.worldPos, near, who).some((e) => !byHand || w.player(e.root.character?.player || 1).pressed('use'))) return;
  self.state.open = true; w.sound(self.props.sound, { pos: self }); w.tween(self.child('lid'), 'rot', [-105, 0, 0], 0.5, 'back');
  w.after(0.4, 'spill');
}
export const on = { spill(self, w) {
  const { holds, many } = self.props, f = self.forward; w.emit('opened', self.name);
  for (let i = 0; i < many; i++) { const s = (i - (many - 1) / 2) * 0.7; w.spawn(holds, { pos: [self.pos[0] + f[0] * 1.1 + f[2] * s, self.pos[1] + 0.1, self.pos[2] + f[2] * 1.1 - f[0] * s] }); }
} };
