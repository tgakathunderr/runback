// Whoever touches it comes back here when their health script says end: 'back'. Needs a trigger body.
export const props = { who: 'player', sound: 'chime' };
export function onEnter(self, w, other) {
  const been = self.state.been || [], hero = other.root;
  if (!hero.is(self.props.who) || been.includes(hero.id)) return;
  self.state.been = [...been, hero.id]; hero.send('checkpoint', hero.pos); w.sound(self.props.sound, { pos: self });
  const light = self.child('light'); if (light) light.light.power = 2;
  const flame = self.child('flame'); if (flame) flame.particles.on = true;
}
