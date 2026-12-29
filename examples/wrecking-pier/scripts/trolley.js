export const props = { speed: 7, reach: 7.5, reload: 2.5 };

export function update(self, w, dt) {
  const [x] = w.axis('move');
  self.pos[0] = clamp(self.pos[0] + x * self.props.speed * dt, -self.props.reach, self.props.reach);
  if (w.pressed('cut')) cut(self, w);
}

function cut(self, w) {
  const ball = w.all('ball').find((b) => b.joint);
  if (!ball) return;
  ball.remove('joint');
  w.vars.balls--;
  w.sound('cut');
  w.after(self.props.reload, 'reload');
}

export const on = {
  reload(self, w) {
    if (w.outcome) return;
    if (w.vars.balls <= 0) { w.lose('Out of wrecking balls'); w.vars.message = 'Out of wrecking balls'; return; }
    w.spawn('ball', { pos: [self.pos[0], self.pos[1] - 5, 0], joint: { kind: 'rope', to: 'hook' } });
  },
};
