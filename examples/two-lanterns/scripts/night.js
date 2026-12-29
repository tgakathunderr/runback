// Brings people in as they arrive, keeps the time and remembers the best one.
const COATS = ['ada', 'ben'], ALONE = 'This takes two. Wait for somebody to join';
const show = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function start(self, w) {
  self.state.t = 0;
  if (w.saved.best) w.vars.best = `Best ${show(w.saved.best)}`;
}
export function update(self, w, dt) {
  if (w.outcome || w.players.length < 2) return;
  self.state.t += dt;
  w.vars.clock = show(self.state.t);
}
export const on = {
  joined(self, w, n) {
    w.spawn('friend', { pos: [2.5, 0.9, 3 + n * 1.4], mesh: COATS[n - 1], character: { player: n } }, `friend${n}`);
    self.state.hint ??= w.vars.hint;
    w.vars.hint = w.players.length < 2 ? ALONE : self.state.hint;
  },
  left(self, w, n) { w.destroy(`friend${n}`); w.vars.hint = ALONE; },
  rung(self, w) {
    const t = self.state.t, first = !w.saved.best, better = first || t < w.saved.best;
    if (better) w.saved.best = Math.round(t * 100) / 100;
    w.vars.best = `Best ${show(w.saved.best)}`;
    w.vars.hint = better && !first ? `Your fastest yet: ${show(t)}` : 'The valley hears you both';
    w.win(`The bell rang after ${show(t)}`);
  },
};
