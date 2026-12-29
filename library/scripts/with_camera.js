// Stays above the camera, so that rain and snow are wherever one looks.
export const props = { offset: [0, 8, -6] };
export function late(self, w) { const cam = w.all('camera')[0]; if (cam) self.pos = v.add(cam.worldPos, self.props.offset); }
