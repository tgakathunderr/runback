/** Changes to pixel art that is written as rows of letters. Every function gives a new description; nothing here touches the page. */
export const EMPTY = '.', MOST_PIXELS = 256;
const LETTERS = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'];

/** Whether a sprite is made of letters, as opposed to patterns and images. */
export const isDrawn = (src) => !!src && !src.png && [src.rows, ...(Array.isArray(src.frames) ? src.frames : [])].some((r) => Array.isArray(r) && r.every((x) => typeof x === 'string'));
export const framesOf = (src) => (Array.isArray(src.frames) ? src.frames : [src.rows || []]);
export const sizeOf = (src) => ({ w: Math.max(1, ...framesOf(src).flat().map((r) => [...r].length)), h: Math.max(1, ...framesOf(src).map((f) => f.length)) });
const withFrames = (src, frames) => { const { rows: _, frames: __, ...rest } = src; return Array.isArray(src.frames) || frames.length > 1 ? { ...rest, frames } : { ...rest, rows: frames[0] }; };
const inFrame = (src, n, fn) => withFrames(src, framesOf(src).map((f, i) => (i === n ? fn(f) : f)));
export const letterAt = (src, n, x, y) => { const c = [...(framesOf(src)[n]?.[y] || '')][x]; return !c || c === ' ' ? EMPTY : c; };

/** One pixel in another colour. */
export function dotted(src, n, x, y, letter) {
  const { w, h } = sizeOf(src);
  if (x < 0 || y < 0 || x >= w || y >= h || letterAt(src, n, x, y) === letter) return src;
  return inFrame(src, n, (rows) => Array.from({ length: h }, (_, j) => { const row = [...(rows[j] || '').padEnd(j === y ? w : 0, EMPTY)]; if (j === y) row[x] = letter; return row.join(''); }));
}
/** Every pixel on a line between two, so that a quick hand leaves no gaps. */
export function stroked(src, n, [x0, y0], [x1, y1], letter) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  return Array.from({ length: steps + 1 }, (_, i) => [Math.round(x0 + (x1 - x0) * i / steps), Math.round(y0 + (y1 - y0) * i / steps)]).reduce((s, [x, y]) => dotted(s, n, x, y, letter), src);
}
/** The whole patch of one colour in another. */
export function filled(src, n, x, y, letter) {
  const { w, h } = sizeOf(src), was = letterAt(src, n, x, y);
  if (was === letter || x < 0 || y < 0 || x >= w || y >= h) return src;
  const grid = Array.from({ length: h }, (_, j) => Array.from({ length: w }, (__, i) => letterAt(src, n, i, j))), todo = [[x, y]];
  while (todo.length) {
    const [i, j] = todo.pop(); if (grid[j]?.[i] !== was) continue;
    grid[j][i] = letter; todo.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  return inFrame(src, n, () => grid.map((r) => r.join('')));
}
/** Another size, kept in the top left corner. */
export function cropped(src, w, h) {
  const [W, H] = [w, h].map((x) => Math.max(1, Math.min(MOST_PIXELS, Math.round(x) || 1)));
  return withFrames(src, framesOf(src).map((f) => Array.from({ length: H }, (_, j) => [...(f[j] || '').padEnd(W, EMPTY)].slice(0, W).join(''))));
}
/** One picture more, the same as this one, right after it. */
export const doubled = (src, n) => withFrames(src, framesOf(src).flatMap((f, i) => (i === n ? [f, [...f]] : [f])));
export const without = (src, n) => (framesOf(src).length < 2 ? src : withFrames(src, framesOf(src).filter((_, i) => i !== n)));
/** Another colour for a letter, or a new letter for a colour: [description, letter]. */
export function tinted(src, letter, color) {
  const used = new Set([...Object.keys(src.palette || {}), ...framesOf(src).flat().join('')]), own = letter || LETTERS.find((c) => !used.has(c));
  return own ? [{ ...src, palette: { ...src.palette, [own]: color } }, own] : [src, null];
}
