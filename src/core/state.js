/**
 * Copying, comparing and fingerprinting world state. A rewound world has to
 * behave exactly like the original, so whatever a script can rely on (which
 * things are the same object, which references are gone) must survive a copy.
 */

/** Entities identify themselves with this, so state can hold references to them. */
export const ENTITY = Symbol('entity');
/** Names that would reach into JavaScript's own objects instead of game data. */
export const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

const OPEN = Symbol('open'), MAX_DEPTH = 100;
const refuse = (path, what) => { throw Object.assign(new Error(`${path} ${what}`), { state: true }); };

/**
 * Copy state into plain data. Entity references become {$e: id}. seen maps
 * originals to copies, so an object reachable by two paths is still one object.
 */
export function save(x, path, seen) {
  if (typeof x !== 'object' || x === null) {
    if (typeof x === 'function') refuse(path, 'holds a function. State must be plain data so it can be rewound; store a name and look the function up.');
    return x;
  }
  if (x[ENTITY]) return { $e: x.id };
  const done = seen.get(x);
  if (done) return done === OPEN ? refuse(path, 'contains itself. State must be a tree so it can be compared and saved; store an entity, an index or a name instead.') : done;
  if (Array.isArray(x)) return saveList(x, path, seen);
  const proto = Object.getPrototypeOf(x);
  if (proto !== Object.prototype && proto !== null) refuse(path, `holds a ${x.constructor?.name || 'special object'}. Use plain objects, lists, numbers and text so it can be rewound.`);
  return saveFields(x, path, seen);
}
function saveList(x, path, seen) {
  const o = new Array(x.length);
  seen.set(x, OPEN);
  for (let i = 0; i < x.length; i++) { const e = x[i]; o[i] = typeof e === 'number' ? e : save(e, `${path}[${i}]`, seen); }
  seen.set(x, o);
  return o;
}
/** Copy an object's own fields whatever its prototype; used directly for components. */
export function saveFields(x, path, seen) {
  const o = {};
  seen.set(x, OPEN);
  for (const k of Object.keys(x)) if (x[k] !== undefined) o[k] = typeof x[k] === 'number' ? x[k] : save(x[k], `${path}.${k}`, seen);
  seen.set(x, o);
  return o;
}

/** The inverse of save. seen maps copies to the live objects made from them. */
export function load(x, world, seen) {
  if (typeof x !== 'object' || x === null) return x;
  const done = seen.get(x);
  if (done) return done;
  if (Array.isArray(x)) {
    const o = new Array(x.length);
    seen.set(x, o);
    for (let i = 0; i < x.length; i++) { const e = x[i]; o[i] = typeof e === 'number' ? e : load(e, world, seen); }
    return o;
  }
  if ('$e' in x) return world.byId.get(x.$e) || null;
  return loadFields(x, {}, world, seen);
}
/** Fill an object that already exists, such as a component with its inherited defaults. */
export function loadFields(x, o, world, seen) {
  seen.set(x, o);
  for (const k of Object.keys(x)) o[k] = load(x[k], world, seen);
  return o;
}

/** Replace references to entities that are gone by null, in place. */
export function forget(x, isGone, seen = new Set()) {
  if (typeof x !== 'object' || x === null || seen.has(x)) return;
  seen.add(x);
  for (const k of Object.keys(x)) {
    const e = x[k];
    if (typeof e !== 'object' || e === null) continue;
    if (!e[ENTITY]) forget(e, isGone, seen);
    else if (isGone(e) && !Object.isFrozen(x)) x[k] = null;
  }
}

/** Where data holds something that JSON can't bring back, or null: an entity, a function, or a number such as NaN. */
export function strange(x, path, above = []) {
  if (typeof x === 'function' || (typeof x === 'number' && !Number.isFinite(x))) return `${path} (${typeof x === 'function' ? 'a function' : x})`;
  if (typeof x !== 'object' || x === null) return null;
  if (x[ENTITY]) return `${path} (the entity ${x.name})`;
  if (above.includes(x)) return `${path} (which contains itself)`;
  for (const k of Object.keys(x)) { const at = strange(x[k], Array.isArray(x) ? `${path}[${k}]` : `${path}.${k}`, [...above, x]); if (at) return at; }
  return null;
}

const fbuf = new Float64Array(1), ubuf = new Uint32Array(fbuf.buffer), PRIME = 0x01000193;
/** Mix a value into a running 32-bit fingerprint. Equal data gives equal results on every machine. */
export function hash(h, x, depth = 0) {
  if (typeof x === 'number') {
    fbuf[0] = x === 0 ? 0 : x;
    h = Math.imul(h ^ ubuf[0], PRIME);
    return Math.imul(h ^ ubuf[1] ^ (h >>> 13), PRIME);
  }
  if (typeof x === 'string') {
    for (let i = 0; i < x.length; i++) h = Math.imul(h ^ x.charCodeAt(i), PRIME);
    return Math.imul(h ^ 0x5f, PRIME);
  }
  if (typeof x === 'boolean') return Math.imul(h ^ (x ? 0x11 : 0x22), PRIME);
  if (x === null || x === undefined) return Math.imul(h ^ 0x33, PRIME);
  if (depth > MAX_DEPTH) refuse('state', `is nested more than ${MAX_DEPTH} levels deep, or contains itself`);
  if (Array.isArray(x)) { h = Math.imul(h ^ x.length ^ 0x44, PRIME); for (let i = 0; i < x.length; i++) h = hash(h, x[i], depth + 1); return h; }
  if (x[ENTITY]) return hash(h, x.id);
  for (const k of Object.keys(x)) if (x[k] !== undefined) h = hash(hash(h, k), x[k], depth + 1);
  return Math.imul(h ^ 0x55, PRIME);
}

/** Where two saved states first differ: {path, a, b}, or null. */
export function differ(a, b, path = '') {
  if (Object.is(a, b) || a === b) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return { path, a, b };
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const name = a[k]?.name || k, d = differ(a[k], b[k], path ? `${path}.${name}` : name);
    if (d) return d;
  }
  return null;
}
