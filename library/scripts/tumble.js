// Flies on and turns, hurts whoever it meets, and is gone once it is far out.
export const props = { who: 'player', much: 1, vel: [-3, 0], spin: 60, far: 20 };
export function update(self, w, dt) { const { vel, spin, far } = self.props; self.pos = [self.pos[0] + vel[0] * dt, self.pos[1] + vel[1] * dt, 0]; self.rot = [0, 0, self.rot[2] + spin * dt]; if (Math.abs(self.pos[0]) > far || Math.abs(self.pos[1]) > far) self.destroy(); }
export function onEnter(self, w, other) { if (other.root.is(self.props.who)) { other.root.send('hurt', self.props.much); self.send('hurt', 9); } }
