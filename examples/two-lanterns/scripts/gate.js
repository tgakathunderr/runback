// Rises while enough plates are held. It never comes down on anybody.
export const props = { needs: 1, stays: false };
const RISE = 2.35, DOOR = 1.1;

export function start(self) { Object.assign(self.state, { held: 0, up: false, y: self.pos[1] }); }
function move(self, w, up) {
  self.state.up = up;
  if (up && self.props.stays) w.vars.opened++;
  w.sound('gate', { pos: self });
  w.tween(self, 'pos', [self.pos[0], self.state.y + (up ? RISE : 0), self.pos[2]], up ? 0.7 : 0.45, 'inOut');
}
export function update(self, w) {
  const { held, up, y } = self.state, wanted = held >= self.props.needs || (up && self.props.stays);
  if (wanted === up) return;
  if (up && w.overlap([self.pos[0], y - 0.4, self.pos[2]], DOOR, 'person').length) return;
  move(self, w, wanted);
}
export const on = { held(self, w, by) { self.state.held += by; } };
