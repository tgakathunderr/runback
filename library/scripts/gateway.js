// A 2D door: a wall until somebody with a key (a number in w.vars above 0) comes near, or until on.open. key: '' needs none.
export const props = { who: 'player', near: 1.6, key: 'keys', sound: 'door' };
const open = (self, w) => { if (self.state.open) return; self.state.open = true; self.body.trigger = true; self.sprite.frame = 1; w.sound(self.props.sound, { pos: self }); w.emit('opened', self.name); };
export function update(self, w) {
  const { who, near, key } = self.props;
  if (self.state.open || !w.near(self.pos, near, who).length || (key && !w.vars[key])) return;
  if (key) w.vars[key]--;
  open(self, w);
}
export const on = { open };
