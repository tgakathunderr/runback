// Counts down in w.vars.time. At the end the game is lost, or with end: 'win' won, or everybody hears on.time_up(self, w).
export const props = { seconds: 60, end: 'lose', message: 'Time is up' };
export function start(self, w) { self.state.end = w.time + self.props.seconds; w.vars.time = self.props.seconds; }
export function update(self, w) {
  if (self.state.done || w.outcome) return;
  const left = Math.max(0, self.state.end - w.time); w.vars.time = Math.ceil(left);
  if (left > 0) return;
  self.state.done = true; w.emit('time_up'); if (self.props.end === 'lose') w.lose(self.props.message); if (self.props.end === 'win') w.win(self.props.message);
}
