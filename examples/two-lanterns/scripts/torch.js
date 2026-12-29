export function update(self, w) {
  const t = w.time * 9 + self.id * 1.7;
  self.child('light').light.power = 2.3 + Math.sin(t) * 0.25 + Math.sin(t * 2.3) * 0.18;
}
