// Flies a ship in 2D without gravity, held inside the picture. Combine it with shooter.
export const props = { speed: 7, edge: [7.5, 4.2], player: 0 };
export function update(self, w, dt) {
  const { speed, edge, player } = self.props, m = w.player(player || 1).axis('move'); self.pos = [clamp(self.pos[0] + m[0] * speed * dt, -edge[0], edge[0]), clamp(self.pos[1] + m[1] * speed * dt, -edge[1], edge[1]), 0];
}
