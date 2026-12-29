import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RunbackError } from '../core/world.js';
import { hint } from '../core/schema.js';
import { pretty } from '../core/project.js';

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), EXAMPLES = path.join(HOME, 'examples');
export const BIN = path.join(HOME, 'bin', 'runback.js');
export const examples = () => (fs.existsSync(EXAMPLES) ? fs.readdirSync(EXAMPLES).filter((n) => fs.existsSync(path.join(EXAMPLES, n, 'runback.json'))) : []);

const START = {
  '3d': { settings: { sky: { top: '#5b8def', bottom: '#dbe7f5' } }, vars: {}, entities: {
    ground: { mesh: { size: [40, 1, 40], color: '#7c9a6b' }, body: 'static', pos: [0, -0.5, 0] },
    hero: { mesh: { shape: 'capsule', size: [0.8, 1.8, 0.8], color: 'orange' }, character: {}, tags: ['player'], pos: [0, 0.9, 0] },
    sun: { light: { kind: 'sun' } }, cam: { camera: { follow: 'hero', offset: [0, 6, 10] } } } },
  '2d': { settings: { mode: '2d', sky: '#1d2238' }, vars: {}, entities: {
    map: { tilemap: { rows: ['..................', '..................', '..........###.....', '##################'], legend: { '#': { color: '#4f6d8f' } } } },
    hero: { sprite: { size: [0.8, 0.9], color: 'orange' }, character: { radius: 0.4, height: 0.9 }, tags: ['player'], pos: [2.5, 1.5] },
    cam: { camera: { ortho: 5, follow: 'hero' } } } },
};
const AGENTS = `# Working on this game

This is a Runback project: a game engine you operate through text, over MCP or a command line.

- With MCP tools: call \`guide\` first, then \`read\`.
- Without them: \`node "BIN" guide\`, then \`node "BIN" help\`.

Loop: \`edit\` files, \`play\` inputs, \`look\` or \`inspect\`, \`runback\` to an earlier tick to try again, \`explore\` to prove the level can be won.
Run \`check\` before calling anything finished. You may also edit the files directly; the next command picks the changes up.
`;

/** Start a project in a new or empty folder. kind is "3d", "2d" or the name of an example. */
export function createProject(dir, kind = '3d') {
  const root = path.resolve(dir), choices = [...Object.keys(START), ...examples()];
  if (!choices.includes(kind)) throw new RunbackError(`no starting point "${kind}": ${hint(kind, choices)}`);
  if (fs.existsSync(path.join(root, 'runback.json'))) throw new RunbackError(`${root} already has a Runback project`);
  if (START[kind]) {
    put(root, 'runback.json', `${pretty({ name: path.basename(root), main: 'main', size: [960, 540] })}\n`);
    put(root, 'scenes/main.json', `${pretty(START[kind])}\n`);
  } else fs.cpSync(path.join(EXAMPLES, kind), root, { recursive: true, errorOnExist: true, force: false, filter: (f) => !/[\\/](\.runback|dist)([\\/]|$)/.test(f.slice(EXAMPLES.length)) });
  put(root, 'AGENTS.md', AGENTS.replaceAll('BIN', BIN.replaceAll('\\', '/')));
  put(root, '.gitignore', '.runback/\ndist/\n');
  put(root, '.mcp.json', `${JSON.stringify({ mcpServers: { runback: { command: 'node', args: [BIN, 'mcp'] } } }, null, 2)}\n`);
  return root;
}
/** Write a file unless the folder already has one by that name. */
function put(root, name, text) {
  const f = path.join(root, name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (!fs.existsSync(f)) fs.writeFileSync(f, text);
}
