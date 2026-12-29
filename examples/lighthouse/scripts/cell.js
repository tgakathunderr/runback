export function start(self, w) { w.tween(self, 'scale', [1.12, 1.12, 1.12], 0.8, 'inOut', 'swell'); }

export const on = {
  swell(self, w) { const big = self.scale[0] > 1; w.tween(self, 'scale', big ? [0.94, 0.94, 0.94] : [1.12, 1.12, 1.12], 0.8, 'inOut', 'swell'); },
};

export function onEnter(self, w, other) {
  if (!other.is('player')) return;
  w.vars.cells++;
  w.vars.message = w.vars.cells < w.vars.need ? `${w.vars.need - w.vars.cells} more` : 'Now the lighthouse';
  w.sound('cell');
  self.destroy();
}
