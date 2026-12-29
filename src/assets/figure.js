import { f, checkField, hint } from '../core/schema.js';

/** What can be chosen about a figure. */
export const FIGURE = {
  height: f.num(1.8, 'Head to toe in units. It is centred on pos, so it fits a character of the same height.', { min: 0.1, max: 100 }),
  build: f.num(1, '0.75 slim .. 1.4 heavy.', { min: 0.4, max: 2.5 }),
  head: f.num(1, 'Head size: 1 is lifelike, 1.6 is a cartoon.', { min: 0.5, max: 3 }),
  skin: f.color('#c98f6b', 'Skin.'), hair: f.color('#33241c', 'Hair; empty for none.', { none: true }), shirt: f.color('#3d6fa8', 'Top.'),
  sleeves: f.color('', 'Forearms; empty leaves them bare.', { none: true }), trousers: f.color('#30363f', 'Legs.'), shoes: f.color('#211d1b', 'Shoes.'), belt: f.color('#1f1a17', 'Belt.'), eyes: f.color('#14161a', 'Eyes.'),
};
/** Joints of a 1.8 unit tall figure, measured from the floor. The left side is +x, because it faces +z. */
const HIGH = 1.8, JOINTS = {
  hips: ['', 0, 0.98, 0], spine: ['hips', 0, 1.1, 0], chest: ['spine', 0, 1.26, 0], neck: ['chest', 0, 1.49, -0.01], head: ['neck', 0, 1.57, 0.005],
  arm_l: ['chest', 0.185, 1.43, -0.01], forearm_l: ['arm_l', 0.215, 1.15, -0.01], hand_l: ['forearm_l', 0.225, 0.9, 0], leg_l: ['hips', 0.095, 0.94, 0], shin_l: ['leg_l', 0.1, 0.51, 0], foot_l: ['shin_l', 0.105, 0.09, -0.02],
};
const right = (n) => n.replace(/_l$/, '_r');
const SKELETON = Object.fromEntries(Object.entries(JOINTS).flatMap(([n, [p, x, y, z]]) => (n.endsWith('_l') ? [[n, [p, x, y, z]], [right(n), [right(p), -x, y, z]]] : [[n, [p, x, y, z]]])));
export const FIGURE_BONES = Object.keys(SKELETON);
/** Bones of a mesh asset, before it is built. */
export const boneNames = (src) => (src?.figure ? FIGURE_BONES : Object.keys(src?.bones || {}));

/** Turn {height, build, colours} into the parts and bones of a mesh asset. */
export function figure(raw) {
  const errors = [], spec = {};
  for (const [k, x] of Object.entries(raw === true ? {} : raw)) {
    if (!FIGURE[k]) errors.push(`figure has no "${k}": ${hint(k, Object.keys(FIGURE))}`);
    else { const bad = []; spec[k] = checkField(FIGURE[k], x, k, bad); errors.push(...bad.map((e) => `figure.${e.path}: ${e.msg}`)); }
  }
  if (errors.length) throw new Error(errors.join('; '));
  const o = Object.fromEntries(Object.entries(FIGURE).map(([k, x]) => [k, spec[k] ?? x.d])), k = o.height / HIGH;
  const at = (x, y, z) => [x * k, (y - HIGH / 2) * k, z * k], ring = ([x, y, z, rx, rz = rx]) => [...at(x, y, z), rx * k, rz * k];
  const bones = Object.fromEntries(Object.entries(SKELETON).map(([n, [parent, x, y, z]]) => [n, { ...(parent ? { parent } : {}), at: at(x, y, z), ...(n.startsWith('forearm') ? { bend: [-1, 0, 0] } : {}), ...TIPS(n, at) }]));
  return { bones, unit: k, parts: [...torso(o, ring), ...head(o, at, ring, k), ...['l', 'r'].flatMap((s) => limbs(o, s, s === 'l' ? 1 : -1, ring))] };
}
const TIPS = (n, at) => {
  const side = n.endsWith('_l') ? 1 : -1;
  if (n === 'head') return { tip: at(0, 1.76, 0) };
  if (n.startsWith('hand')) return { tip: at(0.23 * side, 0.78, 0.02) };
  return n.startsWith('foot') ? { tip: at(0.11 * side, 0.03, 0.14) } : {};
};
function torso(o, ring) {
  const b = o.build, w = (x) => x * (0.55 + 0.45 * b), wide = (y, rx, rz, z = 0) => ring([0, y, z, w(rx), w(rz) * (0.5 + 0.5 * b)]), core = ['hips', 'spine', 'chest'];
  return [
    { shape: 'tube', sides: 18, color: o.shirt, bone: core, path: [wide(1.0, 0.148, 0.108), wide(1.12, 0.14, 0.102), wide(1.26, 0.158, 0.112), wide(1.38, 0.17, 0.108, -0.005), wide(1.455, 0.12, 0.085, -0.01), wide(1.49, 0.066, 0.06, -0.01)] },
    { shape: 'tube', sides: 18, color: o.trousers, bone: ['hips'], path: [wide(0.9, 0.12, 0.1), wide(0.96, 0.156, 0.116), wide(1.01, 0.153, 0.112)] },
    { shape: 'tube', sides: 18, color: o.belt, bone: ['hips'], path: [wide(1.0, 0.153, 0.113), wide(1.03, 0.151, 0.111)] },
  ];
}
function head(o, at, ring, k) {
  const h = o.head, up = 1.56, y = (d) => up + d * h, ball = (x, dy, z, size, color, sides = 8) => ({ shape: 'sphere', sides, size: size.map((s) => s * k * h), pos: at(x * h, y(dy), z * h), color, bone: 'head' });
  return [
    { shape: 'tube', sides: 14, color: o.skin, bone: ['neck', 'head'], path: [ring([0, 1.47, -0.012, 0.055]), ring([0, 1.54, -0.005, 0.05]), ring([0, y(0.03), 0, 0.05])] },
    ball(0, 0.125, 0.004, [0.166, 0.23, 0.196], o.skin, 20), ball(0, 0.062, 0.022, [0.118, 0.12, 0.136], o.skin, 14), ball(0, 0.105, 0.1, [0.028, 0.044, 0.036], o.skin),
    ...[-1, 1].flatMap((s) => [ball(0.034 * s, 0.132, 0.086, [0.03, 0.02, 0.018], '#f1efe9'), ball(0.034 * s, 0.132, 0.0925, [0.014, 0.016, 0.01], o.eyes), ball(0.084 * s, 0.115, 0, [0.02, 0.052, 0.034], o.skin)]),
    ...(o.hair ? [ball(0, 0.146, -0.014, [0.184, 0.196, 0.206], o.hair, 20), ball(0, 0.095, -0.045, [0.168, 0.17, 0.13], o.hair, 14)] : []),
  ];
}
function limbs(o, s, side, ring) {
  const g = 0.45 + 0.55 * o.build, at = (list) => list.map(([x, y, z, r, rz]) => ring([x * side, y, z, r * g, (rz ?? r) * g])), n = (b) => `${b}_${s}`;
  return [
    { shape: 'tube', sides: 12, color: o.shirt, bone: [n('arm'), n('forearm')], path: at([[0.172, 1.425, -0.01, 0.062], [0.198, 1.34, -0.01, 0.056], [0.211, 1.2, -0.01, 0.048], [0.215, 1.15, -0.01, 0.045], [0.217, 1.11, -0.009, 0.046]]) },
    { shape: 'tube', sides: 12, color: o.sleeves || o.skin, bone: [n('arm'), n('forearm'), n('hand')], path: at([[0.214, 1.17, -0.01, 0.041], [0.217, 1.1, -0.008, 0.041], [0.222, 0.98, -0.003, 0.031], [0.225, 0.905, 0, 0.026]]) },
    { shape: 'tube', sides: 10, color: o.skin, bone: [n('hand')], path: at([[0.225, 0.905, 0, 0.022, 0.028], [0.226, 0.86, 0.004, 0.021, 0.042], [0.224, 0.81, 0.01, 0.018, 0.036], [0.218, 0.765, 0.016, 0.012, 0.022]]) },
    { shape: 'tube', sides: 8, color: o.skin, bone: [n('hand')], path: at([[0.22, 0.88, 0.022, 0.012], [0.212, 0.845, 0.046, 0.011], [0.208, 0.81, 0.052, 0.008]]) },
    { shape: 'tube', sides: 14, color: o.trousers, bone: [n('leg'), n('shin'), n('foot')], path: at([[0.09, 0.93, 0, 0.088], [0.096, 0.8, 0, 0.082], [0.1, 0.6, 0.002, 0.062], [0.1, 0.51, 0.004, 0.056], [0.101, 0.42, -0.006, 0.056], [0.104, 0.25, -0.012, 0.046], [0.105, 0.1, -0.02, 0.042]]) },
    { shape: 'tube', sides: 12, color: o.shoes, bone: [n('foot')], path: at([[0.105, 0.05, -0.062, 0.036, 0.04], [0.106, 0.055, -0.01, 0.043, 0.05], [0.109, 0.044, 0.07, 0.046, 0.038], [0.112, 0.034, 0.135, 0.04, 0.026], [0.112, 0.03, 0.165, 0.026, 0.018]]) },
  ];
}
