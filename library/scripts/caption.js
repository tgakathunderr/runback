// Shows a text for some seconds: w.emit('say', 'Find the key!'). Also what a goal or a lock says is missing.
export const props = { seconds: 3, first: '' };
const show = (self, w, text) => { self.ui.text = String(text); self.ui.visible = true; self.state.until = w.time + self.props.seconds; };
export function start(self, w) { if (self.props.first) show(self, w, self.props.first); }
export function update(self, w) { if (self.ui.visible && w.time > (self.state.until || 0)) self.ui.visible = false; }
export const on = { say: show, missing(self, w, n) { show(self, w, `${n} more needed`); } };
