import vm from 'node:vm';

const SLOT = Symbol.for('runback.guarded'), runner = new vm.Script("globalThis[Symbol.for('runback.guarded')]()");
export const TIMED_OUT = 'ERR_SCRIPT_EXECUTION_TIMEOUT';
/** The outermost guard sets the limit; guards inside it just run. */
let busy = false;

/** Node services for the engine: located syntax errors, and a stop for scripts that never return. */
export function makeHost({ timeout = 5000 } = {}) {
  return {
    check(src, file) { new vm.Script(src, { filename: file }); },
    guard(fn, ms = timeout) {
      if (busy) return fn();
      let out;
      busy = true;
      globalThis[SLOT] = () => { out = fn(); };
      try { runner.runInThisContext({ timeout: Math.max(1, Math.round(ms)) }); return out; } finally { busy = false; delete globalThis[SLOT]; }
    },
  };
}
