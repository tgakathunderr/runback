import { VIEWS } from '../render/camera.js';
import { TOPIC_NAMES } from '../agent/guide.js';
import { TARGETS } from './builds.js';

const str = (description) => ({ type: 'string', description }), num = (description) => ({ type: 'number', description }), flag = (description) => ({ type: 'boolean', description });
const list = (description, items = { type: 'string' }) => ({ type: 'array', items, description });
const tool = (name, title, description, properties, { required = [], reads = false, wipes = false } = {}) => ({ name, title, description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations: { readOnlyHint: reads, destructiveHint: wipes, openWorldHint: false } });

/**
 * The engine as tools. Few of them, each doing one whole step of the work.
 * Tools that take an expression are not marked read-only even when they leave
 * the game alone: expressions are code, like scripts, and run with the same trust.
 */
export const TOOLS = [
  tool('guide', 'Read the manual', `How to use Runback. Call this first. Topics: ${TOPIC_NAMES.join(', ')}, or a component name.`, { topic: str('Default: start') }, { reads: true }),
  tool('create', 'Start a project', 'Create a project in a new folder and open it. Not needed when the current folder already has a runback.json.', { folder: str('Folder name, inside the current folder'), kind: str('3d (default), 2d, or the name of an example') }, { required: ['folder'] }),
  tool('read', 'Read project files', 'Without a file: outline of the whole project. With one: its contents, or just the part at a path.', { file: str('e.g. scenes/main.json'), at: str('Path inside a JSON file, e.g. entities.hero') }, { reads: true }),
  tool('edit', 'Change project files', 'Apply changes together: all are validated first, and if anything would break, nothing is written. The current run is replayed with the new files, so you see their effect at this same moment.', {
    changes: list('Each has a file and exactly one of: set, off, json, text, find+replace, delete', { type: 'object', required: ['file'], additionalProperties: false, properties: {
      file: str('e.g. scenes/main.json, scripts/coin.js'), set: { type: 'object', description: 'JSON files: {"entities.hero.pos": [0, 1, 0], "entities.old": null}. null removes.' },
      off: list('JSON files: paths of what an entity gets from its prefab and should not have, e.g. ["entities.guard.children.hat", "entities.guard.light"]'),
      json: { type: 'object', description: 'Whole contents of a JSON file' }, text: str('Whole contents of a file, for scripts'), find: str('Text that occurs exactly once'), replace: str('What to put in its place'), delete: flag('Remove the file') } }) }, { required: ['changes'], wipes: true }),
  tool('play', 'Play the game', 'Press inputs and advance time. Returns events, script errors and the resulting state. Stops early on win, lose or a script error.', {
    input: str('Plan such as "right:60 right+jump:10 wait:0.5s"; lengths are ticks, 60 per second'), until: str('Stop when this expression over w is true, e.g. "w.vars.coins >= 3"'), restart: flag('Start the scene again first'), scene: str('Switch to this scene first'), seed: { type: 'integer', description: 'Restart with this random seed' }, saved: { type: 'object', description: 'Restart with this in w.saved, as for someone who has played before' } }),
  tool('look', 'See the game', 'Picture of this moment plus a list of what is visible and where. map: true gives a text map instead, for far fewer tokens.', {
    view: { description: `${VIEWS.join(', ')}, or {"pos": [x,y,z], "look": [x,y,z], "fov": 60}`, anyOf: [{ type: 'string' }, { type: 'object' }] }, map: flag('Text map (view top, front or side)'), labels: flag('Outline and name the entities'), size: list('[width, height] in pixels, default [640, 360]', { type: 'number' }), player: { type: 'integer', description: 'Whose screen, in games for several players' }, lang: str('Show the texts in this language, one of the files in texts/') }, { reads: true }),
  tool('inspect', 'Inspect state', 'Full detail of entities by name, or values of expressions such as "w.all(\'enemy\').length". Changes nothing.', { what: list('Entity names or expressions; empty lists everything active') }),
  tool('runback', 'Rewind or branch', 'Move to any tick of this run, or to another branch. Playing on after a rewind keeps the old future as a branch.', { to: { description: 'Tick number, "start", "end", or a step such as "-60"', anyOf: [{ type: 'integer' }, { type: 'string' }] }, branch: str('Switch to this branch'), save: str('Name the current run first') }),
  tool('whatif', 'Compare inputs', 'Try several input plans from this exact moment and compare the results. The game stays where it is.', { inputs: list('Plans to compare'), until: str('Stop each one when this is true'), watch: list('Expressions to report at the end of each'), tail: { type: 'integer', description: 'Ticks to keep running after each plan' } }, { required: ['inputs'] }),
  tool('explore', 'Find a way to win', 'Search for inputs that reach a goal from this moment. A returned plan has been replayed, so it proves the level can be beaten. Otherwise shows how far it got and where it died.', {
    goal: str("Expression, default w.outcome === 'win'"), avoid: str("Expression that ends an attempt, default w.outcome === 'lose'"), actions: list('Moves to try, default from the project inputs, e.g. ["right", "right+jump"]'), seconds: num('Time limit, default 30'), grid: num('Size of position cells, default 1 unit'), cell: str('Expression identifying a distinct situation, for games without a player position'), save: str('Save the winning plan as this test') }),
  tool('check', 'Verify the project', 'Validate every file, compile scripts, play each scene at random looking for crashes, prove it replays identically after a rewind, measure speed, and run the tests.', { test: str('Run only this test') }, { reads: true }),
  tool('profile', 'Find what is slow', 'Time every part of the simulation and every script. Plays the input from this moment, or without one repeats the last ticks that led here, and leaves the game where it is. Names the slowest tick, so you can go there with runback.', { input: str('Plan to play while measuring; default: what has just been played') }),
  tool('export', 'Build the game', `Build the game for people to play: ${Object.entries(TARGETS).map(([k, t]) => `${k} (${t.doc})`).join(', ')}.`, { as: { type: 'string', enum: Object.keys(TARGETS), description: 'Default page' }, out: str('Path inside the project. For page an .html file, default dist/index.html; otherwise a folder, default dist/<as>') }),
  tool('library', 'Take ready-made things', 'Trees, buildings, props, pickups, doors, hazards, effects, textures, sounds, music and scripts that come with the engine. Without arguments: the list. Taking something copies it into the project with everything it needs, as ordinary files to change.', {
    find: str('Words to search for, e.g. "tree" or "music calm"'), look: list('Names to see side by side in a picture, e.g. ["oak", "fir"]'), take: list('Names to copy into the project'), as: str('Another name for the one thing taken') }),
  tool('host', 'Let people play', 'Serve the game as a web page. If runback.json says it is for several players, people can open rooms and play together online. Returns the address.', { port: { type: 'integer', description: 'Default: the first free one from 4700' }, open: flag('Let other computers on the network in. Without it only this computer can connect') }),
  tool('studio', 'Open the studio', 'Start a local web page where a person can play the game, watch what you are doing and scrub through time. Returns its address.', {}),
];
