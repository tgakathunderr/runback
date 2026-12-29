export function onEnter(self, w, other) {
  if (!other.is('player')) return;
  w.vars.embers++;
  w.sound('ember');
  w.spawn('puff', { pos: self.pos });
  self.destroy();
}
