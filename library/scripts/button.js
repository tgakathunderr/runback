// A plate to stand on or to put a crate on. Sends "open" to the entity named in opens, and "close" when it is free again.
// Everybody hears on.pressed(self, w, name) and on.released. Needs a trigger body and a child called "plate".
export const props = { opens: '', stays: false, sound: 'click' };
const set = (self, w, down) => {
  if (!!self.state.down === down) return;
  self.state.down = down; w.sound(self.props.sound, { pos: self, pitch: down ? 1 : 0.8 });
  w.tween(self.child('plate'), 'pos', [0, down ? 0.03 : 0.1, 0], 0.12);
  w.get(self.props.opens)?.send(down ? 'open' : 'close'); w.emit(down ? 'pressed' : 'released', self.name);
};
const presses = (e) => !!(e.character || (e.body && e.body.kind === 'dynamic'));
export function start(self) { self.state.n = 0; }
export function onEnter(self, w, other) { if (presses(other)) { self.state.n++; set(self, w, true); } }
export function onExit(self, w, other) { if (presses(other)) { self.state.n = Math.max(0, self.state.n - 1); if (!self.state.n && !self.props.stays) set(self, w, false); } }
