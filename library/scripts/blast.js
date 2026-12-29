// An explosion: throws and hurts what is near, shakes the camera, and is gone. much is the harm in the middle.
export const props = { reach: 5, push: 12, much: 2, shake: 0.5 };
export function start(self, w) {
  const { reach, push, much, shake } = self.props;
  for (const e of w.near(self.worldPos, reach)) {
    if (e.root !== e || e === self) continue;
    const way = v.sub(e.worldPos, self.worldPos), k = 1 - v.len(way) / reach, kick = v.add(v.scale(v.norm(way), push * k), [0, push * k * 0.5, 0]);
    if (e.body?.kind === 'dynamic') e.body.vel = v.add(e.body.vel, v.scale(kick, 1 / Math.max(0.5, e.body.mass)));
    if (e.character) e.character.vel = v.add(e.character.vel, kick);
    if (much) e.send('hurt', Math.max(1, Math.round(much * k)));
  }
  for (const c of w.all('camera')) c.camera.shake = Math.max(c.camera.shake, shake);
  const light = self.child('light'); if (light) w.tween(light, 'light.power', 0, 0.5, 'out');
}
