// A title screen: start loads the scene in opens.
export const props = { opens: 'main' };
export const on = { begin(self, w) { w.sound('confirm'); w.load(self.props.opens); } };
