export const on = {
  light(self, w) {
    if (self.state.lit) return;
    self.state.lit = true;
    w.sound('lamp');
    self.child('lamp').mesh.glow = 2;
    self.child('beam').light.power = 6;
    w.vars.message = 'The ships can see again';
    w.win('The lighthouse is lit');
  },
};
