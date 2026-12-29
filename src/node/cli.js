import fs from 'node:fs';
import path from 'node:path';
import { RunbackError } from '../core/world.js';
import { hint } from '../core/schema.js';
import { renderSound } from '../assets/sound.js';
import { Workspace } from './workspace.js';
import { createProject, examples } from './create.js';
import { serveStdio } from './mcp.js';
import { encodeWav } from './wav.js';

export const HELP = `runback: a game engine for AI agents

  new <folder> [--kind 3d|2d|<example>]     start a project
  guide [topic]                             the manual
  read [file] [path]                        outline of the project, or a file
  edit '<json>' | edit -                    a list of changes, as an argument or on stdin
  play "<inputs>" [--until <expr>] [--restart] [--scene <name>] [--seed <n>] [--saved <json>]
  look [view] [--map] [--labels] [--size 640x360] [--player <n>] [--lang de] [--out <file.png>]
  inspect [entity or expression ...]
  back [tick|start|end|-60] [--branch <name>] [--save <name>]
  whatif "<inputs>" "<inputs>" ... [--until <expr>] [--watch <expr>] [--tail <ticks>]
  explore [--goal <expr>] [--avoid <expr>] [--seconds <n>] [--save <test>]
          [--actions "right,right+jump"] [--grid <size>] [--cell <expr>]
                                            search for a way from where the game stands
  check [test]                              validate, fuzz, prove determinism, run tests
  profile ["<inputs>"]                      which part and which script takes how long
  export [file.html]                        the game as one HTML file
  export --as <kind> [folder]               the game as: app, windows, mac, linux, android, ios
  import <model.glb> [name]                 convert a glTF model to a mesh
  library [words]                           ready-made things: list or search them
  library --look <a,b> [--out <file.png>]   see some of them
  take <name> ... [--as <name>]             copy them into the project with what they need
  sound <name> <file.wav>                   render a sound asset
  studio [--port <n>]                       open the browser studio
  host [--port <n>] [--open]                let people play, also together; --open lets the network in
  mcp [folder]                              serve the Model Context Protocol on stdio

  --project <folder>                        work on a project elsewhere`;

const FLAGS = { until: 1, scene: 1, seed: 1, out: 1, size: 1, branch: 1, save: 1, watch: 1, tail: 1, goal: 1, avoid: 1, seconds: 1, actions: 1, cell: 1, grid: 1, port: 1, project: 1, kind: 1, player: 1, as: 1, saved: 1, lang: 1, look: 1, restart: 0, map: 0, labels: 0, open: 0, help: 0, version: 0 };
const ALIASES = { runback: 'back', rewind: 'back', test: 'check' }, EVERYWHERE = ['project', 'help', 'version'];
/** The lines of the help about one command: how it is used and what it takes. */
const usageOf = (cmd) => HELP.split('\n  ').slice(1).filter((l, i, all) => !/^\s/.test(l) ? l.split(' ')[0] === cmd : all.slice(0, i).findLast((x) => !/^\s/.test(x)).split(' ')[0] === cmd);
/** An option that a command doesn't have must not be passed over: whoever wrote it believes that it worked. */
function checkFlags(name, flags) {
  const cmd = ALIASES[name] || name, usage = usageOf(cmd), odd = Object.keys(flags).find((k) => !EVERYWHERE.includes(k) && !new RegExp(`--${k}\\b`).test(usage.join('\n')));
  if (usage.length && odd) throw new RunbackError(`${name} has no option --${odd}. It is used like this:\n  ${usage.join('\n  ')}`);
}
/** Split arguments into words and flags. "-60" is a word, not a flag. */
export function parseArgs(argv) {
  const words = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z]+)(?:=(.*))?$/s.exec(argv[i]);
    if (!m) { words.push(argv[i]); continue; }
    const [, k, inline] = m;
    if (FLAGS[k] === undefined) throw new RunbackError(`no option --${k}: ${hint(k, Object.keys(FLAGS))}`);
    if (!FLAGS[k]) { flags[k] = true; continue; }
    const x = inline ?? argv[++i];
    if (x === undefined) throw new RunbackError(`--${k} needs a value`);
    flags[k] = k === 'watch' && flags.watch ? [...flags.watch, x] : k === 'watch' ? [x] : x;
  }
  return { words, flags };
}
const number = (x, name) => {
  if (x === undefined) return undefined;
  const n = Number(x);
  if (!Number.isFinite(n)) throw new RunbackError(`--${name} must be a number`);
  return n;
};
const view = (x) => (x?.startsWith('{') ? JSON.parse(x) : x);

const stopped = () => new Promise((stop) => { process.once('SIGINT', stop); process.once('SIGTERM', stop); });
/** Run one command. Returns the exit code. Servers run until the promise from `until` settles, by default Ctrl+C. */
export async function main(argv, { cwd = process.cwd(), out = (s) => process.stdout.write(`${s}\n`), err = (s) => process.stderr.write(`${s}\n`), version = '', until = stopped } = {}) {
  try {
    const { words: [cmd, ...rest], flags } = parseArgs(argv);
    if (flags.version) { out(version); return 0; }
    if (!cmd || cmd === 'help' || flags.help) { out(HELP); return 0; }
    checkFlags(cmd, flags);
    const ws = new Workspace(path.resolve(cwd, flags.project || '.'));
    if (cmd === 'mcp') {
      const home = new Workspace(path.resolve(cwd, flags.project || rest[0] || '.'));
      await serveStdio({ call: (n, a) => home.call(n, a), version });
      await home.close();
      return 0;
    }
    if (cmd === 'new') {
      if (!rest[0]) throw new RunbackError(`name a folder: runback new my-game [--kind ${['3d', '2d', ...examples()].join('|')}]`);
      const root = createProject(path.resolve(cwd, rest[0]), flags.kind);
      out(`created ${root}\nAn agent opened in that folder gets the runback tools from .mcp.json; AGENTS.md tells it how to start.`);
      return 0;
    }
    const r = await run(ws, cmd, rest, flags, cwd);
    out(r.text);
    if (cmd === 'studio' || cmd === 'host') { await until(); await ws.close(); }
    return r.ok === false ? 1 : 0;
  } catch (e) {
    if (e instanceof RunbackError || e instanceof SyntaxError) { err(`error: ${e.message}`); return 1; }
    throw e;
  }
}
async function run(ws, cmd, rest, f, cwd) {
  switch (cmd) {
    case 'guide': return ws.call('guide', { topic: rest[0] });
    case 'read': return ws.call('read', { file: rest[0], at: rest[1] });
    case 'edit': { const x = JSON.parse(rest[0] === '-' || !rest[0] ? fs.readFileSync(0, 'utf8') : rest[0]); return ws.call('edit', { changes: Array.isArray(x) ? x : x.changes || [x] }); }
    case 'play': return ws.call('play', { input: rest.join(' '), until: f.until, restart: f.restart, scene: f.scene, seed: number(f.seed, 'seed'), saved: f.saved === undefined ? undefined : JSON.parse(f.saved) });
    case 'look': return look(ws, rest, f, cwd);
    case 'inspect': return ws.call('inspect', { what: rest });
    case 'back': case 'runback': case 'rewind': return ws.call('runback', { to: rest[0], branch: f.branch, save: f.save });
    case 'whatif': return ws.call('whatif', { inputs: rest, until: f.until, watch: f.watch, tail: number(f.tail, 'tail') });
    case 'explore': return ws.call('explore', { goal: f.goal, avoid: f.avoid, seconds: number(f.seconds, 'seconds'), save: f.save, cell: f.cell, grid: number(f.grid, 'grid'), actions: f.actions?.match(/(?:[^\s,()]|\([^()]*\))+/g) });
    case 'profile': return ws.call('profile', { input: rest.join(' ') || undefined });
    case 'check': case 'test': return ws.call('check', { test: rest[0] });
    case 'export': return ws.call('export', { as: f.as, out: rest[0] });
    case 'import': return ws.call('import', { file: rest[0] && path.resolve(cwd, rest[0]), name: rest[1] });
    case 'library': return library(ws, rest, f, cwd);
    case 'take': return ws.call('library', { take: rest.length ? rest : [''], as: f.as });
    case 'host': return ws.call('host', { port: number(f.port, 'port'), open: f.open });
    case 'studio': return ws.call('studio', { port: number(f.port, 'port') });
    case 'sound': { const s = ws.session.project.ready.sounds[rest[0]]; if (!s) throw new RunbackError(`no sound "${rest[0] || ''}": ${hint(rest[0] || '', Object.keys(ws.session.project.bundle.sounds))}`); if (s.audio) throw new RunbackError(`"${rest[0]}" is already a recording; it is in sounds/`); if (!rest[1]) throw new RunbackError('name the .wav file to write'); const to = path.resolve(cwd, rest[1]); fs.writeFileSync(to, encodeWav(renderSound(s))); return { text: `wrote ${to}` }; }
    default: throw new RunbackError(`no command "${cmd}": ${hint(cmd, ['new', 'guide', 'read', 'edit', 'play', 'look', 'inspect', 'back', 'whatif', 'explore', 'check', 'profile', 'export', 'import', 'library', 'take', 'sound', 'studio', 'host', 'mcp'])}`);
  }
}
async function library(ws, rest, f, cwd) {
  const r = await ws.call('library', f.look ? { look: f.look.split(',') } : { find: rest.join(' ') });
  if (!r.png) return r;
  const to = path.resolve(cwd, f.out || 'library.png');
  fs.writeFileSync(to, r.png);
  return { text: `${r.text}\npicture: ${to}` };
}
async function look(ws, rest, f, cwd) {
  const size = f.size?.split('x').map(Number), r = await ws.call('look', { view: view(rest[0]), map: f.map, labels: f.labels, size, player: number(f.player, 'player'), lang: f.lang });
  if (!r.png) return r;
  const to = f.out ? path.resolve(cwd, f.out) : ws.session.write('look.png', r.png);
  if (f.out) fs.writeFileSync(to, r.png);
  return { text: `${r.text}\npicture: ${to}` };
}
