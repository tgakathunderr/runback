// Pressed while anything heavy, or the keeper, stands on it.
export const props = { opens: '' };

export function start(self) { self.state.load = 0; }

function changed(self, w, by) {
  const was = self.state.load > 0;
  self.state.load += by;
  const is = self.state.load > 0;
  if (was === is) return;
  self.mesh.color = is ? '#5fae5a' : '#c5442c';
  w.get(self.props.opens)?.send(is ? 'open' : 'close');
}
export function onEnter(self, w, other) { if (other.is('heavy') || other.is('player')) changed(self, w, 1); }
export function onExit(self, w, other) { if (other.is('heavy') || other.is('player')) changed(self, w, -1); }
