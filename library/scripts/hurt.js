// Hurts whoever touches it, again and again while they stay. Needs a trigger body.
export const props = { who: 'player', much: 1 };
export function start(self) { self.state.inside = []; }
export function onEnter(self, w, other) { const e = other.root; if (e.is(self.props.who) && !self.state.inside.includes(e)) self.state.inside.push(e); }
export function onExit(self, w, other) { self.state.inside = self.state.inside.filter((e) => e && e !== other.root); }
export function update(self) { for (const e of self.state.inside) e?.send('hurt', self.props.much); }
