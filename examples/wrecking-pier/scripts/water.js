export function onEnter(self, w, other) {
  w.spawn('splash', { pos: [other.pos[0], -2.2, other.pos[2]] });
  w.sound('splash', { volume: 0.6 });
  if (other.is('block')) {
    w.vars.sunk++;
    if (w.vars.sunk >= w.vars.need && !w.outcome) { w.sound('done'); w.vars.message = 'Pier cleared'; w.win('Pier cleared'); }
  }
  other.destroy();
}
