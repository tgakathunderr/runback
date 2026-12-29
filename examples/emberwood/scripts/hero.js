export function start(self, w) { self.state.born = w.tick; }

export const on = {
  hurt(self, w, why) { w.sound('hurt'); w.lose(why); },
};
