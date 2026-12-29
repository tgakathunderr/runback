// The cold wears the courier down; fires and lit houses warm. Steps crunch in the snow.
export const props = { lasts: 32, thaws: 3 };
const REACH = 6.5, STRIDE = 0.31;

export function start(self) { self.state.step = 0; }
export function update(self, w, dt) {
  if (w.outcome) return;
  const warm = w.near(self.pos, REACH, 'warm').length > 0;
  w.vars.warmth = clamp(w.vars.warmth + (warm ? dt / self.props.thaws : -dt / self.props.lasts), 0, 1);
  if (w.vars.warmth === 0) { w.lose('The cold was faster than the mail'); return; }
  self.state.step = self.grounded && v.len(self.vel) > 2 ? self.state.step + dt : 0;
  if (self.state.step > STRIDE) { self.state.step -= STRIDE; w.sound('step'); }
}
