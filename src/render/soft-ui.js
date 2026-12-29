import { getSprite } from '../assets/sprite.js';
import { glyph, GLYPH_W, WIDE_BOX } from './font.js';
import { ADVANCE, lettersOf, wideness } from './text.js';

/** The interface layer of the software renderer: panels, bars, images and text in a bitmap font. */
export function fillRect(img, x, y, w, h, c, alpha = 1) {
  const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y)), x1 = Math.min(img.w, Math.round(x + w)), y1 = Math.min(img.h, Math.round(y + h));
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
    const o = (j * img.w + i) * 4;
    for (let k = 0; k < 3; k++) img.data[o + k] += (c[k] * 255 - img.data[o + k]) * alpha;
  }
}
/** Text at a pixel height, using the bitmap font. */
export function drawText(img, text, x, y, px, c) {
  const slots = lettersOf(text.normalize('NFC')).flatMap((ch) => [[], [glyph(ch)], WIDE_BOX][wideness(ch)]), cell = px / 9, adv = px * ADVANCE, x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y)), x1 = Math.min(img.w, Math.ceil(x + slots.length * adv)), y1 = Math.min(img.h, Math.ceil(y + px));
  for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
    const row = Math.floor((j + 0.5 - y) / cell), n = Math.floor((i + 0.5 - x) / adv), col = Math.floor((i + 0.5 - x - n * adv) / (adv / 6));
    if (row < 0 || col < 0 || col >= GLYPH_W || n < 0 || n >= slots.length || !(slots[n][row] >> (GLYPH_W - 1 - col) & 1)) continue;
    const o = (j * img.w + i) * 4; img.data[o] = c[0] * 255; img.data[o + 1] = c[1] * 255; img.data[o + 2] = c[2] * 255;
  }
}
export function drawUi(img, f, bundle) {
  const [DW, DH] = bundle.config.size || [960, 540], k = Math.min(img.w / DW, img.h / DH), sx = img.w / DW, sy = img.h / DH;
  for (const u of f.ui) {
    const x = u.x * sx, y = u.y * sy, w = u.w * sx, h = u.h * sy;
    if (u.kind === 'bar') {
      fillRect(img, x, y, w, h, u.back || [0, 0, 0], u.back ? 1 : 0.55);
      fillRect(img, x + 2 * k, y + 2 * k, (w - 4 * k) * u.fill, h - 4 * k, u.color);
    }
    else if (u.kind === 'image') { const s = getSprite(bundle, u.image); if (s) blit(img, s, x, y, w, h); }
    else if (u.back) fillRect(img, x, y, w, h, u.back, u.kind === 'panel' ? 0.75 : 0.9);
    for (const s of u.shapes) drawShape(img, s, sx, sy, k);
    for (const l of u.text) drawText(img, l.s, l.x * sx, l.y * sy, u.font * k, u.ink);
  }
}
/** A part of a control: a filled box, or only the line around one. Its corners are round where the browser draws it. */
function drawShape(img, s, sx, sy, k) {
  const x = s.x * sx, y = s.y * sy, w = s.w * sx, h = s.h * sy, t = Math.max(1, (s.line || 0) * k);
  const boxes = s.line ? [[x, y, w, t], [x, y + h - t, w, t], [x, y + t, t, h - t * 2], [x + w - t, y + t, t, h - t * 2]] : [[x, y, w, h]];
  for (const b of boxes) fillRect(img, ...b, s.color);
}
function blit(img, s, x, y, w, h) {
  for (let j = Math.max(0, Math.floor(y)); j < Math.min(img.h, y + h); j++) for (let i = Math.max(0, Math.floor(x)); i < Math.min(img.w, x + w); i++) {
    const p = (Math.min(s.h - 1, Math.floor((j - y) / h * s.h)) * s.w + Math.min(s.w - 1, Math.floor((i - x) / w * s.w / s.frames))) * 4;
    if (p >= 0 && s.data[p + 3] > 127) { const o = (j * img.w + i) * 4; for (let k = 0; k < 3; k++) img.data[o + k] = s.data[p + k]; }
  }
}
