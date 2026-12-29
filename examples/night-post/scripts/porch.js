// A letter on the porch wakes the house: windows light up, the stove smokes, and it is warm there from now on.
export const props = { open: true };
export function onEnter(self, w, other) {
  if (!self.props.open || self.state.done || !other.is('hero')) return;
  self.state.done = true;
  const house = self.parent;
  house.tag('warm');
  w.tween(house.child('panes'), 'mesh.glow', 9, 1.2, 'out');
  house.child('smoke').particles.on = true;
  w.sound('knock', { pos: self });
  w.emit('delivered', self.area);
}
