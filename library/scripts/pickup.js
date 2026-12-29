// Something to collect. Needs a trigger body: "body": {"trigger": true}.
// count and add: which number in w.vars goes up, and by how much. heal: health that whoever takes it gets back.
export const props = { who: 'player', count: 'coins', add: 1, heal: 0, sound: 'coin', effect: 'sparkle' };
export function onEnter(self, w, other) {
  const { who, count, add, heal, sound, effect } = self.props, taker = other.root;
  if (self.state.taken || !taker.is(who)) return;
  self.state.taken = true;
  if (count) w.vars[count] = (w.vars[count] || 0) + add;
  if (heal) taker.send('heal', heal);
  if (sound) w.sound(sound, { pos: self });
  if (effect) w.spawn(effect, { pos: self.worldPos });
  w.emit('taken', { what: count || self.name, by: taker.name });
  self.destroy();
}
