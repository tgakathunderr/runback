// The camera follows a point between the two, and moves back when they part.
const NEAR = [8, 8.2], FAR = 0.62;
export function late(self, w) {
  const all = w.all('person');
  if (!all.length) return;
  const at = all.map((p) => p.pos[0]), lo = Math.min(...at), hi = Math.max(...at), apart = Math.max(0, hi - lo - 7);
  self.pos = [(lo + hi) / 2, 0.8, 5.1];
  w.camera.camera.offset = [0, NEAR[0] + apart * FAR, NEAR[1] + apart * FAR];
}
