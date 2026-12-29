// Says its lines, one at a time, when the player is near and presses use. Needs a child called "says" with a ui.
export const props = { who: 'player', near: 2.6, lines: ['Hello!', 'Nice day, isn\'t it?'], hint: 'E: talk' };
export function start(self) { self.state.line = -1; self.child('says').ui.follow = self.name; }
export function update(self, w) {
  const { who, near, lines, hint } = self.props, s = self.state, box = self.child('says').ui, all = w.near(self.pos, near, who), asks = all.find((e) => w.player(e.root.character?.player || 1).pressed('use')), other = asks || all[0];
  if (!other) { if (s.line >= 0) self.send('talking', false); s.line = -1; box.visible = false; return; }
  if (asks) {
    s.line = s.line + 1 < lines.length ? s.line + 1 : -1; w.sound('click', { pos: self }); self.send('talking', s.line >= 0);
    if (s.line < 0) w.emit('talked', self.name);
  }
  box.visible = true; box.text = s.line < 0 ? hint : lines[s.line];
  if (s.line >= 0) self.lookAt([other.pos[0], self.pos[1], other.pos[2]]);
}
