// Floats over the van and points to the next gate, and to the ferry after the last one.
export function late(self, w) {
  const van = w.get('van'), next = w.all('gate').filter((g) => !g.state.done).sort((a, b) => (a.name < b.name ? -1 : 1))[0] || w.get('ferry');
  const way = v.sub(next.pos, van.pos);
  self.pos = v.add(van.pos, [0, 2.5 + 0.12 * Math.sin(w.time * 5), 0]);
  self.rot = [18, Math.atan2(way[0], way[2]) * 180 / Math.PI, 0]; // tipped, so that its shape shows from behind
}
