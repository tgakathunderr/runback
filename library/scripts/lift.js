// Slides its child "bars" up on.open and down on.close, for example from a button.
export const props = { height: 2.4, seconds: 1.2, sound: 'door' };
const slide = (self, w, y) => { w.sound(self.props.sound, { pos: self, pitch: 0.7 }); w.tween(self.child('bars'), 'pos', [0, y, 0], self.props.seconds, 'inOut'); };
export const on = { open(self, w) { slide(self, w, self.props.height); }, close(self, w) { slide(self, w, 0); } };
