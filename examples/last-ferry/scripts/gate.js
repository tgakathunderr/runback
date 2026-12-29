// A farm gate: the first time the van drives through, a parcel drops and its light turns green.
export function onEnter(self, w, other) {
  if (self.state.done || !other.root.is('van') || w.outcome) return;
  self.state.done = true;
  const ring = self.child('ring');
  ring.mesh.color = '#58d68d';
  w.tween(ring, 'mesh.glow', 0.6, 0.8, 'out');
  w.spawn('parcel', { pos: v.add(other.root.pos, [0, 2.1, 0]), body: { vel: v.add(v.scale(other.root.vel, 0.35), [0, 3, 0]) } });
  w.sound('chime');
  w.emit('delivered', self.name);
}
