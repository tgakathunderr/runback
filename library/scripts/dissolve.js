// Burns away with glowing edges and is removed: other.send('dissolve').
// time: seconds it takes. color: of the edges. grain: how many holes there are to a metre. now: starts by itself.
export const props = { time: 1.2, color: '#ff8a2a', grain: 4, now: false };
const parts = (e) => [...(e.mesh ? [e] : []), ...e.children.flatMap(parts)];
function begin(self, w) {
  const { time, color, grain } = self.props, at = `noise(x * ${grain}, y * ${grain}, z * ${grain})`;
  if (self.state.gone) return;
  self.state.gone = true;
  for (const e of parts(self)) {
    e.mesh.paint = { ...e.mesh.paint, k: 0, opacity: `${at} >= k`, glow: `4 * k * (${at} < k + 0.07)`, glowColor: color };
    w.tween(e, 'mesh.paint.k', 1.01, time);
  }
  w.after(time / 2, 'thin'); w.after(time, 'dissolved');
}
export function start(self, w) { if (self.props.now) begin(self, w); }
export const on = {
  dissolve(self, w) { begin(self, w); },
  thin(self) { for (const e of parts(self)) e.mesh.shadow = false; }, // its shadow would still be whole
  dissolved(self) { self.destroy(); }
};
