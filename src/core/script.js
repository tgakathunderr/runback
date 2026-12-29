import * as M from './math.js';
import { RunbackError } from './world.js';

/**
 * Turn an ES module into a function body, keeping line numbers. Supports the
 * forms agents actually write: export const/let/function/class/default, export
 * lists, and imports of sibling scripts. Also used to bundle the engine itself.
 */
export function transformModule(src) {
  const names = [], imports = [];
  const spec = (p) => p.replace(/^.*\//, '').replace(/\.m?js$/, '');
  const pairs = (list, sep) => list.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const [a, b] = s.split(/\s+as\s+/);
    return sep(a, b || a);
  });
  const nl = (s) => '\n'.repeat((s.match(/\n/g) || []).length);
  let out = src
    .replace(/^[ \t]*import\s+\*\s+as\s+(\w+)\s+from\s*(['"])(.+?)\2;?/gm, (_, n, _q, p) => {
      imports.push(p);
      return `const ${n} = $import(${JSON.stringify(p)});`;
    })
    .replace(/^[ \t]*import\s*\{([\s\S]*?)\}\s*from\s*(['"])(.+?)\2;?/gm, (all, l, _q, p) => {
      imports.push(p);
      return `const { ${pairs(l, (a, b) => (a === b ? a : `${a}: ${b}`)).join(', ')} } = $import(${JSON.stringify(p)});${nl(all)}`;
    })
    .replace(/^[ \t]*import\s+(\w+)\s+from\s*(['"])(.+?)\2;?/gm, (_, n, _q, p) => {
      imports.push(p);
      return `const ${n} = $import(${JSON.stringify(p)}).default;`;
    })
    .replace(/^[ \t]*import\s*(['"])(.+?)\1;?/gm, (_, _q, p) => { imports.push(p); return `$import(${JSON.stringify(p)});`; })
    .replace(/^[ \t]*export\s*\{([\s\S]*?)\}\s*from\s*(['"])(.+?)\2;?/gm, (all, l, _q, p) => {
      imports.push(p);
      return pairs(l, (a, b) => `$export.${b} = $import(${JSON.stringify(p)}).${a};`).join(' ') + nl(all);
    })
    .replace(/^[ \t]*export\s*\*\s*from\s*(['"])(.+?)\1;?/gm, (_, _q, p) => {
      imports.push(p);
      return `Object.assign($export, $import(${JSON.stringify(p)}));`;
    })
    .replace(/^[ \t]*export\s*\{([\s\S]*?)\};?/gm, (all, l) => { pairs(l, (a, b) => names.push([b, a])); return nl(all); })
    .replace(/^[ \t]*export\s+default\s+/gm, () => { names.push(['default', '$default']); return 'const $default = '; })
    .replace(/^[ \t]*export\s+((?:async\s+)?function\s*\*?|class|const|let|var)\s+(\w+)/gm, (_, kind, n) => {
      names.push([n, n]);
      return `${kind} ${n}`;
    });
  out += `\n${names.map(([n, local]) => `$export.${n} = ${local};`).join(' ')}`;
  return { code: out, imports, names: names.map((n) => n[0]), spec };
}

const forbidden = (what, instead) => () => { throw new RunbackError(`${what} isn't available in scripts: ${instead}`); };

/** Globals as scripts see them: same names, deterministic behaviour. */
function scope(getWorld) {
  const { pow, exp, log, sin, cos, tan, atan, atan2, asin, acos, hypot } = M;
  const Math2 = {};
  for (const k of Object.getOwnPropertyNames(Math)) Math2[k] = Math[k];
  Object.assign(Math2, { sin, cos, tan, atan, atan2, asin, acos, exp, log, pow, hypot,
    log2: (x) => log(x) / Math.LN2, log10: (x) => log(x) / Math.LN10, log1p: (x) => log(1 + x), expm1: (x) => exp(x) - 1,
    sinh: (x) => (exp(x) - exp(-x)) / 2, cosh: (x) => (exp(x) + exp(-x)) / 2, tanh: (x) => 1 - 2 / (exp(2 * x) + 1),
    cbrt: (x) => (x < 0 ? -1 : 1) * pow(Math.abs(x), 1 / 3), random: () => getWorld().random() });
  const now = () => getWorld().time * 1000;
  class SimDate extends Date { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return now(); } }
  const say = (...a) => getWorld().api.log(...a);
  const timer = forbidden('setTimeout', "use w.after(seconds, 'name', data)");
  return {
    Math: Math2, Date: SimDate, performance: { now }, console: { log: say, warn: say, error: say, info: say, debug: say },
    setTimeout: timer, setInterval: timer, requestAnimationFrame: forbidden('requestAnimationFrame', 'export function update(self, w, dt)'),
    fetch: forbidden('fetch', 'games are offline and deterministic; put data in the project'), require: forbidden('require', "import from './other-script.js'"),
    process: undefined, globalThis: undefined, global: undefined, window: undefined, document: undefined, localStorage: undefined, crypto: undefined,
    v: M.v, quat: M.quat, clamp: M.clamp, lerp: M.lerp, damp: M.damp, DEG: M.DEG,
  };
}

/** Names a compiled script receives, in order. Exported games are built against this list. */
export const SCRIPT_GLOBALS = Object.keys(scope(() => null));

/**
 * Compile every script in a bundle against one world.
 * host.check(src, file) may throw a located SyntaxError (Node provides one).
 */
export function compileScripts(scripts, getWorld, host = {}) {
  const env = scope(getWorld), keys = Object.keys(env), vals = Object.values(env);
  const mods = {}, errors = [], loading = new Set();
  const load = (name) => {
    if (mods[name]) return mods[name];
    if (!(name in scripts)) throw new RunbackError(`imports "${name}", which isn't in scripts/`);
    if (loading.has(name)) throw new RunbackError(`import loop through "${name}"`);
    loading.add(name);
    const $export = {};
    try {
      const { code, spec } = transformModule(scripts[name]);
      const file = `scripts/${name}.js`;
      host.check?.(`(function(${keys.join(',')},$import,$export){"use strict";${code}\n})`, file);
      const pre = host.precompiled?.[name];
      const fn = pre || new Function(...keys, '$import', '$export', `"use strict";${code}\n//# sourceURL=runback:///${file}`);
      fn(...vals, (p) => load(spec(p)), $export);
      mods[name] = $export;
    } finally { loading.delete(name); }
    return $export;
  };
  const guard = host.guard || ((fn) => fn());
  for (const name of Object.keys(scripts)) {
    try { guard(() => load(name)); } catch (err) {
      const stuck = err?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT';
      errors.push({ path: stuck ? `scripts/${name}.js` : where(err, name), msg: stuck ? "never finishes loading; look for a loop outside the functions that doesn't end" : err.message });
      mods[name] = {};
    }
  }
  return { mods, errors, scope: env };
}

/** Best-effort file:line of an error thrown by a script. */
export function where(err, fallback) {
  const s = String(err?.stack || '');
  const at = s.match(/runback:\/\/\/(scripts\/[\w-]+\.js):(\d+)/) || s.match(/(scripts\/[\w-]+\.js):(\d+)/);
  if (!at) return `scripts/${fallback}.js`;
  // new Function() adds two header lines; the vm syntax check adds none.
  return `${at[1]}:${s.includes('runback:///') ? Math.max(1, at[2] - 2) : at[2]}`;
}

/** Compile an expression over w (tests, goals, animator rules). */
export function compileExpr(src, scopeVars, params) {
  const keys = Object.keys(scopeVars);
  try { return new Function(...keys, ...params, `"use strict"; return (${src});`).bind(null, ...Object.values(scopeVars)); }
  catch (e) { throw new RunbackError(`"${src}" isn't a valid expression: ${e.message}`); }
}
