import { fillRect, drawText } from './soft-ui.js';

const INK = [1, 0.84, 0.04], BACK = [0.05, 0.05, 0.08], MAX = 24;
/** Outline and name what a picture shows, so an agent can match pixels to entities. */
export function annotate(img, boxes) {
  const taken = [];
  for (const [name, b] of [...boxes].sort((x, y) => y[1].c - x[1].c).slice(0, MAX)) {
    if ((b.x1 - b.x0) * (b.y1 - b.y0) > img.w * img.h * 0.6) continue;
    fillRect(img, b.x0, b.y0, b.x1 - b.x0 + 1, 1, INK); fillRect(img, b.x0, b.y1, b.x1 - b.x0 + 1, 1, INK);
    fillRect(img, b.x0, b.y0, 1, b.y1 - b.y0 + 1, INK); fillRect(img, b.x1, b.y0, 1, b.y1 - b.y0 + 1, INK);
    const w = Math.ceil(name.length * 9 * 0.62) + 4;
    let x = Math.max(0, Math.min(img.w - w, b.x0)), y = Math.max(0, b.y0 - 12);
    while (taken.some((t) => x < t[0] + t[2] && t[0] < x + w && Math.abs(y - t[1]) < 12) && y + 24 < img.h) y += 12;
    taken.push([x, y, w]);
    fillRect(img, x, y, w, 12, BACK, 0.8); drawText(img, name, x + 2, y + 2, 9, INK);
  }
  return img;
}
