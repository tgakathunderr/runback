import { buildFrame } from '../render/frame.js';
import { renderSoft } from '../render/soft.js';

const WIDTH = 320, HEIGHT = 180;
/** What is seen at a place in a player's picture, found by drawing a small picture whose pixels are entity ids. Null for nothing. */
export function thingAt({ canvas, bundle, sim, view }, clientX, clientY) {
  const r = canvas.getBoundingClientRect(), { ids } = renderSoft(bundle, buildFrame(sim.world, { ui: false, view }), { width: WIDTH, height: HEIGHT, idsOnly: true });
  return sim.world.byId.get(ids[Math.floor((clientY - r.top) / r.height * HEIGHT) * WIDTH + Math.floor((clientX - r.left) / r.width * WIDTH)]) || null;
}
