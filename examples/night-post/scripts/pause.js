// Escape, P or the start button of a gamepad stops the cold for a while. The sliders set what every visit remembers.
const show = (self, w, on) => { w.paused = on; self.ui.visible = on; };

export function update(self, w) { if (w.pressed('pause') && !w.outcome) show(self, w, true); }
export function paused(self, w) { if (w.pressed('pause')) show(self, w, false); }
export const on = {
  resume(self, w) { show(self, w, false); },
  again(self, w) { w.load('valley'); },
};
