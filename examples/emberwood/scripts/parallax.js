// Moves with the camera, but slower, so it looks far away.
export const props = { depth: 0.5 };

export function start(self) { self.state.x = self.pos[0]; }

export function late(self, w) { if (w.camera) self.pos[0] = self.state.x + (w.camera.pos[0] - self.state.x) * (1 - self.props.depth); }
