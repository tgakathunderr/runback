export function onEnter(self, w, other) {
  if (!other.is('player')) return;
  if (w.vars.cells >= w.vars.need) w.get('tower').send('light');
  else w.vars.message = `The lamp needs ${w.vars.need - w.vars.cells} more`;
}
