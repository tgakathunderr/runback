// Flies on until it touches something, and hurts whoever has the tag. Give it a vel, or use the script shooter.
export const props = { who: 'enemy', much: 1, seconds: 3, effect: 'spark', by: '' };
export function start(self, w) { w.after(self.props.seconds, 'spent'); }
export function onEnter(self, w, other) {
  const e = other.root;
  if (self.state.spent || e.name === self.props.by || other.body?.trigger || other.zone) return;
  self.state.spent = true;
  if (e.is(self.props.who)) e.send('hurt', self.props.much);
  if (self.props.effect) w.spawn(self.props.effect, { pos: self.worldPos });
  self.destroy();
}
export const on = { spent(self) { self.destroy(); } };
