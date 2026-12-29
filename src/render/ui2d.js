import { getSprite } from '../assets/sprite.js';
import { ADVANCE, cells } from './text.js';

/** Letters of equal width, so that every device breaks lines at the same places. */
export const FONT = 'ui-monospace, "Cascadia Mono", Consolas, Menlo, monospace';
const css = (c, a = 1) => `rgba(${c.map((x) => Math.round(x * 255)).join(',')},${a})`;
const images = new Map();
/** A script this much narrower than the letters of the font keeps its own width. */
const LOOSE = 1.15;
/** Interface layer, on a 2D canvas so text stays crisp. Same layout as the software renderer. */
export function drawUi2d(ctx, f, bundle, W, H) {
  const [dw, dh] = bundle.config.size || [960, 540], sx = W / dw, sy = H / dh, k = Math.min(sx, sy);
  ctx.clearRect(0, 0, W, H); ctx.textBaseline = 'top';
  for (const u of f.ui) {
    const x = u.x * sx, y = u.y * sy, w = u.w * sx, h = u.h * sy, round = (c, X, Y, w2, h2, r) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.roundRect(X, Y, Math.max(0, w2), h2, Math.max(0, r));
      ctx.fill();
    };
    if (u.kind === 'bar') {
      round(css(u.back || [0, 0, 0], u.back ? 1 : 0.55), x, y, w, h, 3 * k);
      round(css(u.color), x + 2 * k, y + 2 * k, (w - 4 * k) * u.fill, h - 4 * k, 2 * k);
    }
    else if (u.kind === 'image') {
      const s = getSprite(bundle, u.image);
      if (s) { ctx.imageSmoothingEnabled = false; ctx.drawImage(imageOf(u.image, s), 0, 0, s.w / s.frames, s.h, x, y, w, h); }
    }
    else if (u.back) round(css(u.back, u.kind === 'panel' ? 0.75 : 0.9), x, y, w, h, 4 * k);
    for (const s of u.shapes) {
      const box = [s.x * sx, s.y * sy, Math.max(0, s.w * sx), s.h * sy, Math.max(0, s.r * k)];
      if (!s.line) { round(css(s.color), ...box); continue; }
      ctx.strokeStyle = css(s.color); ctx.lineWidth = s.line * k; ctx.beginPath(); ctx.roundRect(...box); ctx.stroke();
    }
    const px = u.font * k;
    ctx.font = `600 ${px}px ${FONT}`; ctx.fillStyle = css(u.ink);
    for (const l of u.text) {
      ctx.save();
      ctx.translate(l.x * sx, l.y * sy);
      const room = cells(l.s) * px * ADVANCE, real = ctx.measureText(l.s).width, k2 = room / real;
      if (k2 > LOOSE) ctx.translate((room - real) * l.side, 0); else ctx.scale(k2, 1); // other scripts are often narrower; stretching them would look wrong
      ctx.fillText(l.s, 0, 0);
      ctx.restore();
    }
  }
}
function imageOf(name, s) {
  const hit = images.get(name);
  if (hit?.src === s) return hit.c;
  const c = document.createElement('canvas');
  c.width = s.w;
  c.height = s.h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(s.data), s.w, s.h), 0, 0);
  images.set(name, { src: s, c });
  return c;
}
