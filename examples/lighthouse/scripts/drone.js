// Sleeps until the keeper comes near, then hunts by finding a path around the walls.
export function start(self) { self.pos[1] = 0.9; self.state.home = [...self.pos]; }

export function update(self, w) {
  const hero = w.get('hero');
  const near = hero && v.dist(hero.pos, self.pos) < self.nav.sight;
  self.nav.target = near ? 'hero' : self.state.home;
  self.child('eye').light.power = near ? 2.4 : 0.6;
}

export function onEnter(self, w, other) { if (other.is('player')) other.send('caught'); }
