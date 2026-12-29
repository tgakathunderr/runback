import { suggest } from './schema.js';
import { transformModule } from './script.js';

/** Functions the engine calls on a script. */
export const HOOKS = {
  start: 'start(self, w): once, before the first update',
  update: 'update(self, w, dt): every tick, before physics',
  late: 'late(self, w, dt): every tick, after physics and animation',
  paused: 'paused(self, w, dt): every tick while w.paused is true, instead of update and late',
  onHit: 'onHit(self, w, other, hit): started touching a solid body. hit = {point, normal, speed}; normal points away from other',
  onEnter: 'onEnter(self, w, other): overlap with a trigger began (called on both)',
  onExit: 'onExit(self, w, other): overlap or contact ended',
  onDestroy: 'onDestroy(self, w): the entity is being removed',
};
const HOOK_ALIASES = {
  init: 'start', awake: 'start', ready: 'start', _ready: 'start', create: 'start', oncreate: 'start', onstart: 'start', begin: 'start',
  tick: 'update', fixedupdate: 'update', _process: 'update', _physics_process: 'update', onupdate: 'update', step: 'update', lateupdate: 'late',
  oncollision: 'onHit', oncollisionenter: 'onHit', collide: 'onHit', oncollide: 'onHit', ontrigger: 'onEnter', ontriggerenter: 'onEnter', onoverlap: 'onEnter',
  ontriggerexit: 'onExit', oncollisionexit: 'onExit', destroy: 'onDestroy',
  onpause: 'paused', onpaused: 'paused', whilepaused: 'paused', pausedupdate: 'paused',
};

/** Does a declaration on this line introduce several names? Looks for a comma outside brackets and quotes. */
function lists(line) {
  let text = line.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '0');
  for (let before = ''; before !== text;) { before = text; text = text.replace(/\([^()[\]{}]*\)|\[[^()[\]{}]*\]|\{[^()[\]{}]*\}/g, '0'); }
  return /^[^([{]*,\s*[\w$]+\s*(=|,|;|$)/.test(text);
}

/** Problems that are visible in the source, before running anything. */
export function lintScript(name, src) {
  const out = [], add = (line, level, msg) => out.push({ path: `scripts/${name}.js:${line}`, level, msg });
  const { names } = transformModule(src);
  src.split('\n').forEach((raw, i) => {
    const line = raw.replace(/\/\/.*$/, ''), n = i + 1;
    if (/\b(pos|vel|scale|rot|spin|move|forward|worldPos)\.(x|y|z)\b/.test(line)) add(n, 'error', `vectors are arrays: write ${RegExp.$1}[${'xyz'.indexOf(RegExp.$2)}] instead of ${RegExp.$1}.${RegExp.$2}`);
    if (/\.up\[\d\]/.test(line)) add(n, 'error', 'entities have no up direction of their own: write quat.rotate(self.q, [0, 1, 0])');
    if (/^(let|var)\s+\w+/.test(line)) add(n, 'warn', 'module-level variables are shared by every entity and are not rewound; keep changing data in self.state or w.vars');
    if (/\bself\.rot\s*\[\s*\d\s*\]\s*[-+*/]?=/.test(line)) add(n, 'error', 'self.rot returns a copy, so this has no effect; assign the whole rotation: self.rot = [x, y, z]');
    if (/\bsetTimeout|setInterval\b/.test(line)) add(n, 'error', "timers don't exist here; use w.after(seconds, 'name', data) and handle it in: export const on = { name(self, w, data) {} }");
    if (/[;}]\s*export\s+(const|let|var|function|class|default|async|\{)/.test(line)) add(n, 'error', 'put each export on its own line');
    if (/^\s*export\s+(const|let|var)\s/.test(line) && lists(line)) add(n, 'error', 'write one name per export: export const a = 1; on one line and export const b = 2; on the next');
    if (/\bawait\b|\basync\b/.test(line)) add(n, 'error', 'scripts run synchronously inside a tick; remove async/await');
  });
  for (const x of names) {
    const real = !HOOKS[x] && (HOOK_ALIASES[x.toLowerCase()] || (/^(on|update|start|late)/i.test(x) && x !== 'on' ? suggest(x, Object.keys(HOOKS)) : null));
    if (real) add(1, 'warn', `"${x}" is never called by the engine; did you mean "${real}"?`);
  }
  return out;
}
