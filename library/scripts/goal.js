// Wins the game when the player comes, once enough of something has been collected. Needs a trigger body.
// next: a scene to go on with instead of winning.
export const props = { who: 'player', count: '', need: 0, message: 'You did it!', next: '', sound: 'win' };
export function onEnter(self, w, other) {
  const { who, count, need, message, next, sound } = self.props;
  if (!other.root.is(who) || w.outcome) return;
  if (count && (w.vars[count] || 0) < need) { w.emit('missing', need - (w.vars[count] || 0)); return; }
  if (sound) w.sound(sound);
  if (next) w.load(next); else w.win(message);
}
