// Can be hurt: other.send('hurt', 1), and healed: other.send('heal', 1).
// show: name in w.vars that follows it, for a bar. safe: seconds without harm after being hurt.
// end: 'lose' ends the game, 'back' returns to the last checkpoint, 'vanish' removes it. Everybody hears on.died(self, w, name).
export const props = { max: 3, show: '', safe: 0.8, end: 'vanish', sound: 'hurt', effect: 'puff', message: 'You lost' };
export function start(self, w) {
  self.state.hp = self.props.max; self.state.home = [...self.pos]; self.state.until = 0;
  tell(self, w);
}
function tell(self, w) { if (self.props.show) { w.vars[self.props.show] = self.state.hp; w.vars[`${self.props.show}_max`] = self.props.max; } }
function end(self, w) {
  const { end: how, effect, message } = self.props;
  if (effect) w.spawn(effect, { pos: self.worldPos });
  w.emit('died', self.name);
  if (how === 'lose') w.lose(message);
  else if (how === 'vanish') self.destroy();
  else {
    self.pos = [...self.state.home]; self.state.hp = self.props.max;
    if (self.character) self.character.vel = [0, 0, 0];
    if (self.body) self.body.vel = [0, 0, 0];
  }
}
export const on = {
  hurt(self, w, much = 1) {
    if (w.time < self.state.until || self.state.hp <= 0) return;
    self.state.until = w.time + self.props.safe; self.state.hp = Math.max(0, self.state.hp - much);
    if (self.props.sound) w.sound(self.props.sound, { pos: self });
    if (!self.state.hp) end(self, w);
    tell(self, w);
  },
  heal(self, w, much = 1) { self.state.hp = Math.min(self.props.max, self.state.hp + much); tell(self, w); },
  checkpoint(self, w, pos) { self.state.home = [...pos]; },
};
