// Walks in all directions seen from above, in a 2D scene with gravity 0.
export const props = { speed: 4, player: 0 };
export function update(self, w) { const m = w.player(self.props.player || 1).axis('move'); self.body.vel = [m[0] * self.props.speed, m[1] * self.props.speed, 0]; if (m[0]) self.sprite.flip = m[0] < 0; self.sprite.fps = v.len([m[0], m[1], 0]) > 0.1 ? 8 : 0; }
