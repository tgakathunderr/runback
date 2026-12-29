// Explodes after some seconds, or as soon as somebody sends it "light" when seconds is 0. Being hurt sets it off, too.
export const props = { seconds: 3, effect: 'explosion' };
const bang = (self, w) => { if (self.state.gone) return; self.state.gone = true; w.spawn(self.props.effect, { pos: self.worldPos }); self.destroy(); };
export function start(self, w) { if (self.props.seconds) w.after(self.props.seconds, 'bang'); }
export function update(self, w) { if (self.mesh) self.mesh.glow = Math.max(0, Math.sin(w.time * 14)) * 0.5; }
export const on = { bang, light(self, w) { w.after(2, 'bang'); }, hurt(self, w) { w.after(0.12, 'bang'); } };
