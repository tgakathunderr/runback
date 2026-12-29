// Shows its menu while the game is paused.
import { remember, restart } from './restart.js';
const show = (self, w, on) => { w.paused = on; self.ui.visible = on; }, asked = (w) => w.players.some((n) => w.player(n).pressed('pause'));
export function start(self, w) { remember(self, w); }
export function update(self, w) { if (!w.outcome && asked(w)) show(self, w, true); }
export function paused(self, w) { if (asked(w)) show(self, w, false); }
export const on = { resume(self, w) { show(self, w, false); }, again(self, w) { show(self, w, false); restart(self, w); } };
