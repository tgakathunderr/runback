// The way out: needs enough embers to light.
export function onEnter(self, w, other) {
  if (!other.is('player') || self.state.lit) return;
  const missing = w.vars.need - w.vars.embers;
  if (missing > 0) { w.emit('say', `The hearth is cold. ${missing} more ${missing === 1 ? 'ember' : 'embers'}.`); return; }
  self.state.lit = true;
  self.child('fire').particles.rate = 60;
  w.sound('lit');
  w.emit('lit');
}
