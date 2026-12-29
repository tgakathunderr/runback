export function start(self, w) { w.after(1.2, 'gone'); }
export const on = { gone(self) { self.destroy(); } };
