export const on = {
  caught(self, w) { w.sound('caught'); if (w.camera) w.camera.camera.shake = 0.4; w.lose('A drone caught you'); },
};
