// Shows itself when the game is won or lost, and starts again.
import { remember, restart } from './restart.js';
export function start(self, w) { remember(self, w); }
export function update(self, w) { if (!w.outcome || self.ui.visible) return; self.ui.visible = true; self.child('what').ui.text = w.message || (w.outcome === 'win' ? 'You won!' : 'Game over'); self.child('what').ui.color = w.outcome === 'win' ? '#ffd23d' : '#ff8a73'; }
export const on = { again(self, w) { restart(self, w); } };
