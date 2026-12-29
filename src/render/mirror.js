import { getSprite } from '../assets/sprite.js';

/**
 * Reflections of what is in the picture. A smooth surface follows its mirrored
 * line of sight through the finished picture and shows what it meets there; what
 * the picture doesn't show, such as the back of things, stays a reflection of the sky.
 * Where a surface curves away within a few pixels, its reflection would only sparkle, so it fades there.
 * soft-mirror.js and glsl.js follow the same steps.
 */

export const STEPS = 32;
export const REFINE = 5;
/** Metres a ray goes. Its steps start small and grow. */
export const LONG = 40;
/** From this roughness on nothing is reflected, and below the other one everything. */
export const DULL = 0.5;
export const SMOOTH = 0.2;
/** Things in the picture count as this thick. */
export const THICK = 0.3;
export const EDGE = 10;
export const SLACK = 0.45;
export const CURVED = [0.05, 0.15];

const least = new WeakMap();
/** The smoothest spot of a surface picture, whose green says how rough each place is. */
function smoothest(bundle, name) {
  const img = getSprite(bundle, name);
  if (!img) return 1;
  if (!least.has(img)) { let low = 255; for (let i = 1; i < img.data.length; i += 4) low = Math.min(low, img.data[i]); least.set(img, low / 255); }
  return least.get(img);
}
/** Whether a draw is smooth enough somewhere to show its surroundings. */
export const isMirror = (bundle, d) => d.lit && (!!d.paint?.js.rough || d.rough * (d.surface ? smoothest(bundle, d.surface) : 1) < DULL);
