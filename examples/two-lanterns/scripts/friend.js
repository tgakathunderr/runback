// Falling into the water costs time, not the game: back to the bank you came from.
const WATER = 15.2, BANKS = [12.8, 17.6];

export function update(self, w) {
  if (self.grounded) self.state.bank = self.pos[0] < WATER ? 0 : 1;
  if (self.pos[1] > -0.7) return;
  w.sound('splash', { pos: self });
  self.pos = [BANKS[self.state.bank], 1, 5];
  self.character.vel = [0, 0, 0];
}
