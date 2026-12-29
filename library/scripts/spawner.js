// Makes more of something: every so many seconds, at most so many at a time, total 0 for ever. area is the box they appear in.
export const props = { what: 'crate', every: 3, most: 5, total: 0, area: [4, 0, 4] };
export function start(self, w) { self.state.made = 0; self.state.next = w.time + 0.5; self.state.mine = []; }
export function update(self, w) {
  const { what, every, most, total, area } = self.props, s = self.state;
  if (w.time < s.next) return;
  s.next = w.time + every; s.mine = s.mine.filter(Boolean);
  if (s.mine.length >= most || (total && s.made >= total)) return;
  const made = w.spawn(what, { pos: v.add(self.worldPos, area.map((x) => w.range(-x / 2, x / 2))) }); s.mine.push(made); s.made++;
  if (made.sprite && !made.mesh && !made.sprite.billboard) made.pos = [made.pos[0], made.pos[1], self.pos[2]]; // in 2D everything stays in one plane
}
