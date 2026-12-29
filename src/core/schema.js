/** Schema engine: validates authored data and turns mistakes into fixes an agent can act on. */

export const COLORS = {
  white: '#ffffff', black: '#000000', gray: '#808080', grey: '#808080', silver: '#c0c0c0', red: '#e5484d', orange: '#f76b15',
  yellow: '#ffd60a', gold: '#ffb224', lime: '#99d52a', green: '#30a46c', teal: '#12a594', cyan: '#00c2d7', sky: '#7ce2fe',
  blue: '#0090ff', navy: '#1c2a5e', purple: '#8e4ec6', violet: '#6e56cf', pink: '#e93d82', magenta: '#d6409f', brown: '#8d5a3a', tan: '#d2b48c',
};
const colorCache = new Map();
/** Parse '#rgb', '#rrggbb', a name, or [r,g,b] (0..1) to [r,g,b] in 0..1. Returns null when invalid. */
export function parseColor(c) {
  if (Array.isArray(c)) return c.length >= 3 && c.every(Number.isFinite) ? c.slice(0, 3) : null;
  if (typeof c !== 'string') return null;
  const hit = colorCache.get(c);
  if (hit !== undefined) return hit;
  let h = COLORS[c.toLowerCase()] || c, out = null;
  if (/^#[0-9a-f]{3}$/i.test(h)) h = '#' + [...h.slice(1)].map((x) => x + x).join('');
  if (/^#[0-9a-f]{6}$/i.test(h)) out = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  if (colorCache.size < 4096) colorCache.set(c, out);
  return out;
}

const F = (t, d, doc, extra) => ({ t, d, doc, ...extra });
export const f = {
  num: (d, doc, x) => F('num', d, doc, x),
  int: (d, doc, x) => F('int', d, doc, x),
  bool: (d, doc) => F('bool', d, doc),
  str: (d, doc) => F('str', d, doc),
  vec3: (d, doc) => F('vec3', d, doc),
  vec2: (d, doc) => F('vec2', d, doc),
  color: (d, doc, x) => F('color', d, doc, x),
  one: (opts, d, doc) => F('one', d, doc, { opts }),
  many: (opts, doc) => F('many', [], doc, { opts }),
  list: (doc) => F('list', [], doc),
  obj: (doc) => F('obj', {}, doc),
  ref: (doc) => F('ref', '', doc),
  asset: (kind, d, doc) => F('asset', d, doc, { kind }),
  any: (d, doc) => F('any', d, doc),
};

/** What other engines call things. Saves an agent one failed round trip per habit. */
const ALIASES = {
  position: 'pos', translation: 'pos', location: 'pos', rotation: 'rot', angle: 'rot', eulerangles: 'rot', transform: 'pos',
  rigidbody: 'body', rigidbody2d: 'body', collider: 'body', boxcollider: 'body', physics: 'body', charactercontroller: 'character',
  velocity: 'vel', angularvelocity: 'spin', restitution: 'bounce', bounciness: 'bounce', type: 'kind', istrigger: 'trigger', sensor: 'trigger',
  isstatic: 'kind', geometry: 'mesh', model: 'mesh', renderer: 'mesh', meshrenderer: 'mesh', material: 'mesh', spriterenderer: 'sprite',
  roughness: 'rough', metalness: 'metal', metallic: 'metal', transparent: 'opacity', alpha: 'opacity', intensity: 'power', damping: 'drag',
  lineardamping: 'drag', angulardamping: 'spinDrag', gravityscale: 'gravity', behaviour: 'script', behavior: 'script', scripts: 'script', components: 'script',
  texture: 'image', animation: 'animator', navagent: 'nav', agent: 'nav', emitter: 'particles', audio: 'sound', jumpforce: 'jump', jumpheight: 'jump',
  buoyancy: 'zone', water: 'zone', wind: 'zone', windzone: 'zone', forcefield: 'zone', gravityzone: 'zone', areaeffector2d: 'zone', buoyancyeffector2d: 'zone', wheelcollider: 'wheel', vehicle: 'car', trailrenderer: 'trail', linerenderer: 'trail', ribbon: 'trail',
  maxspeed: 'speed', orthographicsize: 'ortho', target: 'follow', tag: 'tags', label: 'ui', text: 'ui', fontsize: 'font', lifetime: 'life', width: 'size', height: 'size',
};

/** Typing mistakes between two words; swapping neighbouring letters counts once. */
function editDistance(a, b) {
  let older = null, prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (older && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], older[j - 2] + 1);
    }
    older = prev; prev = row;
  }
  return prev[b.length];
}
const MAX_WORD = 100;
/** Best correction for a misspelt or foreign name, or null. */
export function suggest(word, options) {
  const w = String(word).toLowerCase(), opts = [...options];
  if (w.length > MAX_WORD) return null; // no typing mistake, and comparing it takes long
  const exact = opts.find((o) => o.toLowerCase() === w);
  if (exact) return exact;
  const alias = ALIASES[w.replace(/[^a-z0-9]/g, '')];
  if (alias && opts.includes(alias)) return alias;
  let best = null, score = Math.max(1, Math.floor(w.length / 3)) + 0.5;
  for (const o of opts) { const d = editDistance(w, o.toLowerCase()); if (d < score) { score = d; best = o; } }
  return best || opts.find((o) => w.length > 2 && (o.toLowerCase().includes(w) || w.includes(o.toLowerCase()) && o.length > 2)) || null;
}
export const hint = (word, options) => {
  const s = suggest(word, options), all = [...options];
  if (s) return `did you mean "${s}"?`;
  return all.length ? `use one of: ${all.slice(0, 24).join(', ')}${all.length > 24 ? ', ...' : ''}` : 'none are defined yet';
};

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const show = (x) => { const s = JSON.stringify(x); return s === undefined ? String(x) : s.length > 60 ? s.slice(0, 57) + '...' : s; };

/**
 * Check one value against a field. Returns the normalised value, and pushes
 * {path, msg} onto errors when it can't be used.
 */
export function checkField(field, value, path, errors, ctx = {}) {
  const bad = (msg) => { errors.push({ path, msg }); return field.d; };
  switch (field.t) {
    case 'num': case 'int': {
      if (!isNum(value)) return bad(`expected a number, got ${show(value)}`);
      if (field.t === 'int' && !Number.isInteger(value)) return bad(`expected a whole number, got ${value}`);
      if (field.min !== undefined && value < field.min) return bad(`must be at least ${field.min}, got ${value}`);
      if (field.max !== undefined && value > field.max) return bad(`must be at most ${field.max}, got ${value}`);
      return value;
    }
    case 'bool': return typeof value === 'boolean' ? value : bad(`expected true or false, got ${show(value)}`);
    case 'str': return typeof value === 'string' ? value : isNum(value) ? String(value) : bad(`expected text, got ${show(value)}`);
    case 'vec3':
      if (isNum(value)) return field.spread === false ? bad('expected [x, y, z]') : [value, value, value];
      if (Array.isArray(value) && (value.length === 3 || value.length === 2) && value.every(isNum)) return value.length === 2 ? [value[0], value[1], field.d?.[2] ?? 0] : [...value];
      if (value && isNum(value.x) && isNum(value.y)) return [value.x, value.y, value.z || 0];
      return bad(`expected [x, y, z], got ${show(value)}`);
    case 'vec2':
      if (isNum(value)) return [value, value];
      return Array.isArray(value) && value.length === 2 && value.every(isNum) ? [...value] : bad(`expected [x, y], got ${show(value)}`);
    case 'color': return parseColor(value) || (field.none && value === '') ? value : bad(`expected a color like "#ff8800" or a name (${Object.keys(COLORS).slice(0, 8).join(', ')}...), got ${show(value)}`);
    case 'one': return field.opts.includes(value) ? value : bad(`${show(value)} is not valid: ${hint(value, field.opts)}`);
    case 'many': {
      const list = typeof value === 'string' ? value.split(/[\s,]+/).filter(Boolean) : value;
      if (!Array.isArray(list)) return bad(`expected a list, got ${show(value)}`);
      const wrong = field.opts && list.find((x) => !field.opts.includes(x));
      return wrong !== undefined && wrong !== false && field.opts ? bad(`${show(wrong)} is not valid: ${hint(wrong, field.opts)}`) : [...list];
    }
    case 'list': return Array.isArray(value) ? value : bad(`expected a list, got ${show(value)}`);
    case 'obj': return value && typeof value === 'object' && !Array.isArray(value) ? value : bad(`expected an object, got ${show(value)}`);
    case 'ref': case 'asset': {
      if (field.t === 'ref' && Array.isArray(value) && value.length >= 2 && value.every(isNum)) return [value[0], value[1], value[2] || 0];
      if (typeof value !== 'string') return bad(`expected a name, got ${show(value)}`);
      if (field.t === 'asset' && value && ctx.assets) {
        const names = [...(field.extra || []), ...Object.keys(ctx.assets[field.kind] || {})];
        if (!names.includes(value)) return bad(`no ${field.kind.replace(/e?s$/, '')} called "${value}": ${hint(value, names)}`);
      }
      return value;
    }
    default: return value;
  }
}
