// Gives a number in w.vars its start, so that a display shows it before anything was collected.
export const props = { count: 'coins', from: 0 };
export function start(self, w) { w.vars[self.props.count] ??= self.props.from; }
