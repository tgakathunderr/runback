export const on = {
  swing(self, w) { self.state.t = 0; w.sound('bell'); if (w.camera) w.camera.camera.shake = 0.15; },
};
export function update(self, w, dt) {
  if (self.state.t === undefined) return;
  self.state.t += dt;
  self.rot = [Math.sin(self.state.t * 5) * 26 * Math.exp(-self.state.t * 0.5), 0, 0];
}
