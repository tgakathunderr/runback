import { Sim } from '../src/index.js';
import { parsePlan } from '../src/core/input.js';

export const bundle = (entities, { scripts = {}, prefabs = {}, settings = {}, config = {}, vars, ...assets } = {}) => ({
  config: { fps: 60, ...config }, scenes: { main: { entities, settings, vars } }, prefabs, scripts, sprites: {}, meshes: {}, sounds: {}, clips: {}, tests: {}, ...assets });
export const sim = (entities, opts = {}) => new Sim({ bundle: bundle(entities, opts), seed: opts.seed ?? 1 });
export function run(s, plan) {
  const log = [];
  for (const [f, n] of typeof plan === 'number' ? [[{}, plan]] : parsePlan(plan, s.bundle.config)) for (let i = 0; i < n; i++) {
    s.step(f);
    log.push(...s.world.log.map((l) => ({ tick: s.tick - 1, ...l })));
  }
  return log;
}
export const GROUND = { mesh: { size: [60, 1, 60] }, body: { kind: 'static' }, pos: [0, -0.5, 0] };
export const FLAT = { mode: '2d' };
export const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;
export const errorsIn = (log) => log.filter((l) => l.type === 'error').map((l) => l.text);

/** Just enough of a page for the controls to run in. */
export function fakePage(t) {
  const target = () => {
    const on = {};
    return { on, style: {}, tagName: '', attrs: {}, setAttribute(k, x) { this.attrs[k] = x; }, focus() {}, select() {}, setPointerCapture() {}, addEventListener: (k, f) => { on[k] = f; }, removeEventListener: (k) => {
      delete on[k];
    }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 200 }), appendChild(x) {
      (this.kids ??= []).push(x);
      return x;
    }, remove() { this.gone = true; on.blur?.(); } };
  };
  const win = target(), doc = { createElement: target };
  globalThis.window = win; globalThis.document = doc; t.after(() => { delete globalThis.window; delete globalThis.document; });
  return { win, el: target(), root: target(), key: (code, type = 'keydown') => win.on[type]({ code, preventDefault() {}, target: {} }) };
}
/** A pointer event at a place on that page. */
export const pointAt = (x, y, more = {}) => ({ clientX: x, clientY: y, button: 0, pointerId: 1, pointerType: 'mouse', preventDefault() {}, stopPropagation() {}, ...more });
