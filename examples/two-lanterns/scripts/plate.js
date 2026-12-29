// Tells its gate how many people stand on it.
export const props = { opens: '' };

function change(self, w, by) {
  const n = (self.state.n = (self.state.n || 0) + by);
  if (n > 1 || (n === 1 && by < 0)) return;
  w.sound('plate', { pos: self });
  w.tween(self, 'pos', [self.pos[0], n ? -0.02 : 0.03, self.pos[2]], 0.1);
  self.mesh.glow = n ? 0.8 : 0;
  self.child('sign').light.power = n ? 1.1 : 0.5;
  w.get(self.props.opens)?.send('held', n ? 1 : -1);
}
export function onEnter(self, w, other) { if (other.is('person')) change(self, w, 1); }
export function onExit(self, w, other) { if (other.is('person')) change(self, w, -1); }
