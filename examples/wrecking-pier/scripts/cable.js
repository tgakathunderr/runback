// Stretches between the hook and the ball while they are tied together.
export function late(self, w) {
  const hook = w.get('hook'), ball = w.all('ball').find((b) => b.joint);
  self.mesh.opacity = ball ? 1 : 0;
  if (!ball) return;
  const d = v.sub(ball.pos, hook.pos);
  self.pos = v.lerp(hook.pos, ball.pos, 0.5);
  self.scale = [1, Math.max(0.01, v.len(d)), 1];
  self.rot = [Math.atan2(d[2], -d[1]) * -57.29578, 0, Math.atan2(d[0], -d[1]) * 57.29578];
}
