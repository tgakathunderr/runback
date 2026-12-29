export function start(self) { self.state.y = self.pos[1]; self.body.kind = 'kinematic'; }

export const on = {
  open(self, w) { w.sound('gate'); w.tween(self, 'pos', [self.pos[0], self.state.y - 1.55, self.pos[2]], 0.6); },
  close(self, w) { w.sound('gate'); w.tween(self, 'pos', [self.pos[0], self.state.y, self.pos[2]], 0.6); },
};
