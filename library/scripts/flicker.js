// A light that burns restlessly.
export const props = { much: 0.25, speed: 11 };
export function start(self) { self.state.power = self.light.power; }
export function update(self, w) { const t = w.time * self.props.speed + self.id; self.light.power = self.state.power * (1 + self.props.much * (Math.sin(t) * 0.5 + Math.sin(t * 2.7) * 0.3 + Math.sin(t * 0.43) * 0.2)); }
