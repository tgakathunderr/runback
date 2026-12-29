// The clock and the count of parcels. The ferry leaves on time, with or without the van.
export const props = { seconds: 45 };
const guide = (w) => { w.vars.hint = w.vars.left ? '@hint.farms' : '@hint.ferry'; };
export function start(self, w) { w.sound('tune'); }
export function update(self, w) {
  if (w.outcome) return;
  w.vars.time = Math.max(0, Math.ceil(self.props.seconds - w.time));
  if (w.vars.time > 0) return;
  w.emit('sail');
  w.vars.hint = '@late';
  w.lose('The ferry has left without the van');
}
export const on = {
  delivered(self, w) {
    w.vars.left -= 1;
    guide(w);
  },
  rescued(self, w) { guide(w); },
  // Watch from the shore how the ferry leaves.
  farewell(self, w) { w.get('cam').camera.active = false; w.get('shore').camera.active = true; },
  aboard(self, w) {
    if (w.outcome) return;
    if (w.vars.left) { w.vars.hint = '@hint.more'; return; }
    w.saved.best = Math.max(w.saved.best ?? 0, w.vars.time);
    w.vars.hint = '@won';
    for (const name of ['arrow', 'clock', 'parcels']) w.destroy(w.get(name));
    w.emit('sail');
    w.after(2.5, 'farewell');
    w.win('Three parcels delivered, and the van is on board');
  },
};
