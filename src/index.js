/** Runback engine core. Runs unchanged in Node and in browsers. */
export { Sim } from './core/sim.js';
export { World, Entity, RunbackError } from './core/world.js';
export { COMPONENTS, checkEntity, resolvePrefab } from './core/components.js';
export { parsePlan, formatPlan, DEFAULT_INPUTS } from './core/input.js';
export { Room } from './net/room.js';
export { Online } from './net/online.js';
export * as math from './core/math.js';
