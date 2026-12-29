export const props = { next: '' };

export const on = {
  say(self, w, text) { w.vars.message = text; w.after(2.5, 'hush', text); },
  hush(self, w, text) { if (w.vars.message === text) w.vars.message = ''; },
  lit(self, w) {
    if (self.props.next) { w.vars.message = 'The hearth is lit.'; w.after(1.2, 'leave'); } else w.win('Every hearth is lit');
  },
  leave(self, w) { w.vars.message = ''; w.load(self.props.next); },
};
