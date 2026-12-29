// The bell is too heavy for one.
export function start(self) { self.state.n = 0; }
export function onEnter(self, w, other) {
  if (!other.is('person') || w.outcome) return;
  self.state.n++;
  if (self.state.n < 2) { w.vars.hint = 'The bell is too heavy for one'; return; }
  w.get('bell').send('swing');
  w.emit('rung');
}
export function onExit(self, w, other) { if (other.is('person')) self.state.n--; }
