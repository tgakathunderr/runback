import { COLORS, parseColor, hint } from '../core/schema.js';
import { sin, cos, exp, pow } from '../core/math.js';

/**
 * Surfaces written as formulas. Each is translated twice: into a function for
 * the software renderer and into shader code for graphics cards, so both show
 * the same. A formula gives a number or a colour (three numbers).
 */
const NUMBER = 'float', COLOUR = 'vec3', MOST_SIGNS = 1000, MOST_DEEP = 40;
/** Graphics cards can't hold larger numbers. */
const LARGEST = 1e30;
/** What a formula can say about a surface, and what each has to give. */
export const PAINT = {
  color: { gives: COLOUR, doc: 'the colour; c is what it would be without this' },
  opacity: { gives: NUMBER, doc: 'multiplies the opacity. Below 0.5 there is a hole, unless the thing is see-through or 2D' },
  rough: { gives: NUMBER, doc: '0 mirror .. 1 matte' },
  metal: { gives: NUMBER, doc: '0 plastic .. 1 metal' },
  glow: { gives: NUMBER, doc: 'how strongly it glows' },
  glowColor: { gives: COLOUR, doc: 'the colour of the glow; the colour itself without it' },
  bump: { gives: NUMBER, doc: 'height of the surface in metres, for the light only' },
  move: { gives: COLOUR, doc: 'moves each corner of the shape by vec(x, y, z) metres' },
};
const EVERYWHERE = ['x', 'y', 'z', 'wx', 'wy', 'wz', 'u', 'v', 'nx', 'ny', 'nz', 't', 'k'], ON_SURFACE = [...EVERYWHERE, 'c', 'edge', 'away'];

// --- noise, in both languages ----------------------------------------------------------------
const cell = (x, y, z) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const mix = (a, b, k) => a + (b - a) * k;
function noise(x, y = 0, z = 0) {
  const i = Math.floor(x), j = Math.floor(y), l = Math.floor(z), ease = (f) => f * f * (3 - 2 * f), a = ease(x - i), b = ease(y - j), c = ease(z - l);
  const layer = (n) => mix(mix(cell(i, j, n), cell(i + 1, j, n), a), mix(cell(i, j + 1, n), cell(i + 1, j + 1, n), a), b);
  return c ? mix(layer(l), layer(l + 1), c) : layer(l);
}
function clouds(x, y = 0, z = 0) {
  let sum = 0;
  for (let i = 0, k = 0.5; i < 4; i++, k /= 2) { sum += noise(x, y, z) * k; x = x * 2.03 + 17; y = y * 2.03 + 17; z = z * 2.03 + 17; }
  return sum / 0.9375;
}
function cells(x, y = 0, z = 0) {
  const i = Math.floor(x), j = Math.floor(y), l = Math.floor(z); let near = 9;
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (let c = l - 1; c <= l + 1; c++) {
    const p = a + cell(a, b, c) - x, q = b + cell(a + 57, b, c) - y, r = c + cell(a, b + 113, c) - z; near = Math.min(near, p * p + q * q + r * r);
  }
  return Math.min(1, Math.sqrt(near));
}
const NOISE = `
float cellAt(ivec3 p){ uint h = uint(p.x)*374761393u+uint(p.y)*668265263u+uint(p.z)*1440662683u; h = (h^(h>>13u))*1274126177u; return float(h^(h>>16u))/4294967296.; }
float noise(vec3 p){ vec3 i = floor(p), f = p-i; f = f*f*(3.-2.*f); ivec3 q = ivec3(i); ivec2 e = ivec2(0,1);
 return mix(mix(mix(cellAt(q),cellAt(q+e.yxx),f.x),mix(cellAt(q+e.xyx),cellAt(q+e.yyx),f.x),f.y),mix(mix(cellAt(q+e.xxy),cellAt(q+e.yxy),f.x),mix(cellAt(q+e.xyy),cellAt(q+e.yyy),f.x),f.y),f.z); }
float clouds(vec3 p){ float s = 0., k = .5; for(int i=0;i<4;i++){ s += noise(p)*k; p = p*2.03+17.; k *= .5; } return s/.9375; }
float cells(vec3 p){ vec3 i = floor(p); float d = 9.; for(int a=-1;a<=1;a++) for(int b=-1;b<=1;b++) for(int c=-1;c<=1;c++){ ivec3 q = ivec3(i)+ivec3(a,b,c); vec3 r = vec3(q)+vec3(cellAt(q),cellAt(q+ivec3(57,0,0)),cellAt(q+ivec3(0,113,0)))-p; d = min(d,dot(r,r)); } return min(1.,sqrt(d)); }
float smoother(float a, float b, float x){ float t = clamp((x-a)/(b-a),0.,1.); return t*t*(3.-2.*t); }
vec3 smoother(vec3 a, vec3 b, vec3 x){ vec3 t = clamp((x-a)/(b-a),0.,1.); return t*t*(3.-2.*t); }
float sane(float x){ return isnan(x) || isinf(x) ? 0. : x; }
vec3 sane(vec3 x){ return vec3(sane(x.x),sane(x.y),sane(x.z)); }`;

// --- the words of the language -----------------------------------------------------------------
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const called = (name) => (...a) => `${name}(${a.join(',')})`, inSpace = (name) => (...a) => `${name}(vec3(${[...a, '0.', '0.'].slice(0, 3)}))`;
/** Work on numbers and on colours, part by part. [least and most arguments, function, shader code]. */
const EACH = {
  sin: [1, 1, sin, called('sin')], cos: [1, 1, cos, called('cos')], abs: [1, 1, Math.abs, called('abs')], floor: [1, 1, Math.floor, called('floor')], fract: [1, 1, (x) => x - Math.floor(x), called('fract')],
  sqrt: [1, 1, (x) => Math.sqrt(Math.max(0, x)), (x) => `sqrt(max(${x},0.))`], exp: [1, 1, exp, called('exp')], pow: [2, 2, (a, b) => pow(Math.max(0, a), b), (a, b) => `pow(max(${a},0.),${b})`],
  min: [2, 2, Math.min, called('min')], max: [2, 2, Math.max, called('max')], step: [2, 2, (a, x) => (x < a ? 0 : 1), called('step')],
  clamp: [1, 3, (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), (x, a = '0.', b = '1.') => `min(max(${x},${a}),${b})`], mix: [3, 3, mix, called('mix')], smooth: [3, 3, smooth, called('smoother')],
};
/** Take numbers only. */
const PLAIN_ONES = {
  noise: [1, 3, noise, inSpace('noise')], clouds: [1, 3, clouds, inSpace('clouds')], cells: [1, 3, cells, inSpace('cells')],
  len: [2, 3, (x, y, z = 0) => Math.sqrt(x * x + y * y + z * z), inSpace('length')], vec: [3, 3, (x, y, z) => [x, y, z], called('vec3'), COLOUR],
};
const FUNCTIONS = [...Object.keys(EACH), ...Object.keys(PLAIN_ONES), 'grey'];
const TOKEN = /\s*(?:(\d*\.?\d+(?:e[+-]?\d+)?|\d+\.)|(#[0-9a-f]+)|([a-z_]\w*)|(<=|>=|==|!=|&&|\|\||[-+*/%()<>?:,!]))/iy;
const literal = (x) => (/[.e]/.test(String(x)) ? String(x) : `${x}.`);
const wide = (n) => (n.gives === COLOUR ? n : { gives: COLOUR, js: (s) => { const x = n.js(s); return [x, x, x]; }, gl: `vec3(${n.gl})` });
/** A function of up to three values, called without making lists: it runs for every point of a picture. */
const calling = (fn, [a, b, c]) => (c ? (s) => fn(a.js(s), b.js(s), c.js(s)) : b ? (s) => fn(a.js(s), b.js(s)) : (s) => fn(a.js(s)));
const callingWide = (fn, [a, b, c]) => {
  if (c) return (s) => { const x = a.js(s), y = b.js(s), z = c.js(s); return [fn(x[0], y[0], z[0]), fn(x[1], y[1], z[1]), fn(x[2], y[2], z[2])]; };
  if (b) return (s) => { const x = a.js(s), y = b.js(s); return [fn(x[0], y[0]), fn(x[1], y[1]), fn(x[2], y[2])]; };
  return (s) => { const x = a.js(s); return [fn(x[0]), fn(x[1]), fn(x[2])]; };
};
/** Apply a function of numbers to each part of its arguments. */
function each(fn, code, args) {
  if (args.every((a) => a.gives === NUMBER)) return { gives: NUMBER, js: calling(fn, args), gl: code(...args.map((a) => a.gl)) };
  const all = args.map(wide);
  return { gives: COLOUR, js: callingWide(fn, all), gl: code(...all.map((a) => a.gl)) };
}
const between = (sign) => (a, b) => `(${a}${sign}${b})`, truth = (sign) => (a, b) => `(${a}${sign}${b}?1.:0.)`;
const SIGNS = {
  '+': [(a, b) => a + b, between('+')], '-': [(a, b) => a - b, between('-')], '*': [(a, b) => a * b, between('*')], '/': [(a, b) => a / b, between('/')], '%': [(a, b) => a - b * Math.floor(a / b), called('mod')],
  '<': [(a, b) => +(a < b), truth('<')], '>': [(a, b) => +(a > b), truth('>')], '<=': [(a, b) => +(a <= b), truth('<=')], '>=': [(a, b) => +(a >= b), truth('>=')], '==': [(a, b) => +(a === b), truth('==')], '!=': [(a, b) => +(a !== b), truth('!=')],
  '&&': [(a, b) => +(!!a && !!b), (a, b) => `(${a}!=0.&&${b}!=0.?1.:0.)`], '||': [(a, b) => +(!!a || !!b), (a, b) => `(${a}!=0.||${b}!=0.?1.:0.)`],
};
/** From loosest to tightest. */
const LEVELS = [['||'], ['&&'], ['<', '>', '<=', '>=', '==', '!='], ['+', '-'], ['*', '/', '%']];

class Formula {
  constructor(text, names) { Object.assign(this, { text, names, deep: 0, tokens: this.split(text), at: 0 }); }
  fail(why) { throw new Error(`${why}, in "${this.text.length > 80 ? `${this.text.slice(0, 77)}...` : this.text}"`); }
  split(text) {
    const out = [];
    for (TOKEN.lastIndex = 0; TOKEN.lastIndex < text.trimEnd().length;) {
      const from = TOKEN.lastIndex, m = TOKEN.exec(text);
      if (!m) { this.text = text; this.fail(`a formula can't have "${text.slice(from).trim()[0]}"`); }
      out.push({ number: m[1], colour: m[2], name: m[3], sign: m[4], word: m[0].trim() });
    }
    return out;
  }
  get next() { return this.tokens[this.at]; }
  takes(sign) { if (this.next?.sign !== sign) return false; this.at++; return true; }
  needs(sign) { if (!this.takes(sign)) this.fail(`expected "${sign}" ${this.next ? `before "${this.next.word}"` : 'at the end'}`); }
  read() { const n = this.choice(); if (this.next) this.fail(`didn't expect "${this.next.word}"`); return n; }
  number(n, what) { if (n.gives !== NUMBER) this.fail(`${what} needs numbers, not a colour; grey(...) makes a number of one`); return n; }

  choice() {
    if (++this.deep > MOST_DEEP) this.fail('this is nested too deeply');
    const on = this.level(0); let out = on;
    if (this.takes('?')) {
      this.number(on, '"?"'); let a = this.choice(); this.needs(':'); let b = this.choice();
      if (a.gives !== b.gives) [a, b] = [wide(a), wide(b)];
      out = { gives: a.gives, js: (s) => (on.js(s) ? a.js(s) : b.js(s)), gl: `(${on.gl}!=0.?${a.gl}:${b.gl})` };
    }
    this.deep--; return out;
  }
  level(i) {
    if (i === LEVELS.length) return this.one();
    let left = this.level(i + 1);
    while (LEVELS[i].includes(this.next?.sign)) {
      const { sign } = this.tokens[this.at++], right = this.level(i + 1);
      if (i < 3) { this.number(left, `"${sign}"`); this.number(right, `"${sign}"`); }
      left = each(...SIGNS[sign], [left, right]);
    }
    return left;
  }
  one() {
    const k = this.next; this.at++;
    if (!k) return this.fail('something is missing at the end');
    if (k.number) { const x = Number(k.number); if (!(x <= LARGEST)) this.fail(`${k.number} is too large a number`); return { gives: NUMBER, js: () => x, gl: literal(x) }; }
    if (k.colour) return this.colour(k.colour) || this.fail(`"${k.colour}" isn't a colour; write one like "#ff8800"`);
    if (k.sign === '-') { const n = this.inner(); return each((x) => -x, (x) => `(-${x})`, [n]); }
    if (k.sign === '!') { const n = this.number(this.inner(), '"!"'); return { gives: NUMBER, js: (s) => +!n.js(s), gl: `(${n.gl}==0.?1.:0.)` }; }
    if (k.sign === '(') { const n = this.choice(); this.needs(')'); return n; }
    if (!k.name) return this.fail(`didn't expect "${k.word}"`);
    return this.takes('(') ? this.call(k.name) : this.value(k.name);
  }
  inner() { if (++this.deep > MOST_DEEP) this.fail('this is nested too deeply'); const n = this.one(); this.deep--; return n; }
  colour(word) { const c = parseColor(word); return c && { gives: COLOUR, js: () => c, gl: `vec3(${c.map(literal)})` }; }
  value(name) {
    if (this.names.includes(name)) return { gives: name === 'c' ? COLOUR : NUMBER, js: (s) => s[name], gl: `p_${name}` };
    if (Object.hasOwn(COLORS, name)) return this.colour(name);
    if (FUNCTIONS.includes(name)) this.fail(`${name} needs its values in brackets: ${name}(...)`);
    if (ON_SURFACE.includes(name)) this.fail(`"${name}" can't be used to move corners; use ${this.names.join(', ')}`);
    return this.fail(`"${name}" isn't known here: ${hint(name, [...this.names, ...Object.keys(COLORS)])}. A formula knows ${this.names.join(', ')}, colours and ${FUNCTIONS.join(', ')}`);
  }
  call(name) {
    const args = []; if (!this.takes(')')) { do args.push(this.choice()); while (this.takes(',')); this.needs(')'); }
    const own = Object.hasOwn(EACH, name), [least, most, fn, code, gives = NUMBER] = name === 'grey' ? [1, 1] : own ? EACH[name] : Object.hasOwn(PLAIN_ONES, name) ? PLAIN_ONES[name] : this.fail(`there is no ${name}(): ${hint(name, FUNCTIONS)}`);
    if (args.length < least || args.length > most) this.fail(`${name}() takes ${least === most ? least : `${least} to ${most}`} value${most > 1 ? 's' : ''}, not ${args.length}`);
    if (name === 'grey') { const n = wide(args[0]); return { gives: NUMBER, js: (s) => { const [r, g, b] = n.js(s); return r * 0.3 + g * 0.59 + b * 0.11; }, gl: `dot(${n.gl},vec3(.3,.59,.11))` }; }
    if (own) return each(fn, code, args);
    for (const a of args) this.number(a, `${name}()`);
    return { gives, js: calling(fn, args), gl: code(...args.map((a) => a.gl)) };
  }
}
function translate(field, text) {
  if (typeof text !== 'string' && typeof text !== 'number') throw new Error(`expected a formula such as "mix(#224466, #ffffff, noise(x, y, z))", not ${JSON.stringify(text)}`);
  if (String(text).length > MOST_SIGNS) throw new Error(`a formula has at most ${MOST_SIGNS} characters, and this one has ${text.length}`);
  const { gives } = PAINT[field], n = new Formula(String(text), field === 'move' ? EVERYWHERE : ON_SURFACE).read();
  if (gives === NUMBER && n.gives !== NUMBER) throw new Error(`${field} is one number, and "${text}" gives a colour; grey(...) makes a number of one`);
  return gives === n.gives ? n : wide(n);
}

// --- for the renderers ----------------------------------------------------------------------------
const TAKES = 'vec3 L, vec3 W, vec2 U, vec3 M, vec3 p_c, float p_edge, float p_away, float p_k';
const NAMES = 'float p_x = L.x, p_y = L.y, p_z = L.z, p_wx = W.x, p_wy = W.y, p_wz = W.z, p_u = U.x, p_v = U.y, p_nx = M.x, p_ny = M.y, p_nz = M.z, p_t = uTime;';
const finite = (x) => (Number.isFinite(x) ? x : 0);
const known = new Map(), MOST_KNOWN = 512;
/** The translated formulas of a paint: {key, js: {color(s), ...}, gl: shader functions}. Null without any. */
export function readPaint(paint) {
  if (!paint) return null;
  const fields = Object.keys(PAINT).filter((n) => paint[n] !== undefined && paint[n] !== null), key = fields.map((n) => `${n}=${paint[n]}`).join(';');
  if (!fields.length) return null;
  const hit = known.get(key); if (hit) return hit;
  const js = {}, code = [];
  for (const n of fields) {
    const { js: run, gl } = translate(n, paint[n]), { gives } = PAINT[n];
    js[n] = gives === NUMBER ? (s) => finite(run(s)) : (s) => run(s).map(finite);
    code.push(`${gives} ${n}Of(${TAKES}){ ${NAMES} return sane(${gl}); }`);
  }
  if (known.size >= MOST_KNOWN) known.clear();
  const out = { key, js, gl: `uniform float uTime;${NOISE}\n${code.join('\n')}` };
  known.set(key, out); return out;
}
/** Every different paint in the scenes and prefabs of a game, with a mesh or sprite that has it. */
export function paintsOf({ scenes, prefabs }) {
  const found = new Map(), look = (x) => {
    if (!x || typeof x !== 'object') return;
    for (const part of [x.mesh, x.sprite]) { const paint = part?.paint && readPaint(part.paint); if (paint && !found.has(paint.key)) found.set(paint.key, { part, paint }); }
    Object.values(x).forEach(look);
  };
  look(scenes); look(prefabs);
  return [...found.values()];
}
/** Report what is wrong with a paint. */
export function checkPaint(paint, path, errors) {
  if (typeof paint !== 'object' || Array.isArray(paint)) { errors.push({ path, msg: 'paint is a table of formulas, such as {"color": "mix(c, #ffffff, smooth(0.4, 0.6, noise(x, y, z)))"}' }); return; }
  const all = [...Object.keys(PAINT), 'k'];
  for (const [n, text] of Object.entries(paint)) {
    if (n === 'k') { if (typeof text !== 'number') errors.push({ path: `${path}.k`, msg: 'k is a number that the formulas can use, and that scripts change: self.mesh.paint.k = 0.5' }); continue; }
    if (!Object.hasOwn(PAINT, n)) { errors.push({ path: `${path}.${n}`, msg: `paint has no "${n}": ${hint(n, all)}` }); continue; }
    try { translate(n, text); } catch (e) { errors.push({ path: `${path}.${n}`, msg: e.message }); }
  }
}
