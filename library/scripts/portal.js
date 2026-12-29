// Takes whoever enters to the entity named in to, which can be another portal. Needs a trigger body.
export const props = { to: '', who: 'player', sound: 'magic' };
export function onEnter(self, w, other) {
  const e = other.root, goal = w.get(self.props.to);
  if (!goal || !e.is(self.props.who) || w.time < (self.state.rest || 0)) return;
  goal.state.rest = w.time + 1.5; e.pos = [goal.worldPos[0], goal.worldPos[1] + (e.character ? e.character.height / 2 : 0.5), goal.worldPos[2]];
  w.sound(self.props.sound, { pos: goal }); w.spawn('sparkle', { pos: e.pos });
}
