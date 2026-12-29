// Knows which houses wait for a letter, also while they are too far away to exist, and points to the nearest.
export const props = { homes: [] };
const MIDDLE = 12, SIDE = 40, WINDS = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'];

const place = (home) => { const [, c, r] = home.split('_').map(Number); return [(c - MIDDLE) * SIDE, 0, (r - MIDDLE) * SIDE]; };
export function start(self) { self.state.left = [...self.props.homes]; }
export function update(self, w) {
  const hero = w.get('hero');
  if (!hero || w.outcome) return;
  const [next] = self.state.left.map(place).sort((a, b) => v.flat(a, hero.pos) - v.flat(b, hero.pos)), way = v.sub(next, hero.pos);
  const wind = WINDS[Math.round(Math.atan2(-way[2], way[0]) / (Math.PI / 4) + 8) % 8];
  w.vars.hint = w.vars.warmth < 0.35 ? 'You are freezing. Find a fire or a lit house' : `Next house: ${Math.round(v.flat(next, hero.pos))} m ${wind}`;
}
export const on = {
  delivered(self, w, home) {
    self.state.left = self.state.left.filter((x) => x !== home);
    w.vars.letters = self.state.left.length;
    w.sound('chime');
    if (!w.vars.letters) { w.vars.hint = 'Every letter has arrived'; w.win('Every window in the valley is lit'); }
  },
};
