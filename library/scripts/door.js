// Turns its child "leaf" open when somebody comes near, or on.open and on.close from elsewhere, such as a button.
// key: a number in w.vars that has to be above 0, and goes down by one.
export const props = { who: 'player', near: 2.4, key: '', angle: 100, stays: false, byHand: true, sound: 'door' };
const swing = (self, w, open) => {
  if (!!self.state.open === open) return;
  self.state.open = open; w.sound(self.props.sound, { pos: self });
  w.tween(self.child('leaf'), 'rot', [0, open ? self.props.angle : 0, 0], 0.6, 'inOut');
};
export function update(self, w) {
  const { who, near, key, stays, byHand } = self.props;
  if (!byHand) return;
  const here = w.near(self.worldPos, near, who).length > 0;
  if (here && !self.state.open) {
    if (key && !self.state.free) { if (!w.vars[key]) return; w.vars[key]--; self.state.free = true; }
    swing(self, w, true);
    self.state.came = true;
  } else if (!here && !stays && self.state.came) { self.state.came = false; swing(self, w, false); } // what a button opened is the button's to close
}
export const on = { open(self, w) { self.state.came = false; swing(self, w, true); }, close(self, w) { swing(self, w, false); } };
