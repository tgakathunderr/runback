import test from 'node:test';
import assert from 'node:assert/strict';
import { Library } from '../src/node/library.js';
import { Sim } from '../src/core/sim.js';
import { quat } from '../src/core/math.js';
import { errorsIn, run } from './helpers.js';

const { project } = new Library(), FLOOR = { mesh: { size: [60, 1, 60] }, body: 'static', pos: [0, -0.5, 0] };
const FLAT_FLOOR = { sprite: { size: [40, 1] }, body: 'static', pos: [0, -0.5] };
/** Play things from the library in a bare scene and give back its world and what was logged. */
function play(entities, plan, { settings = {}, vars = {}, floor = FLOOR, players = 1 } = {}) {
  const sim = new Sim({ bundle: { ...project.ready, config: { ...project.ready.config, main: 'main', players }, scenes: { ...project.ready.scenes, main: { settings, vars, entities: { floor, cam: { camera: {}, pos: [0, 6, 12] }, ...entities } } } } }), log = run(sim, plan);
  assert.deepEqual(errorsIn(log), []);
  return { w: sim.api, get: (n) => sim.api.get(n), texts: log.map((x) => `${x.type} ${x.text}`) };
}
const HERO = { prefab: 'hero', pos: [0, 0.9, 0] }, flat = { settings: { mode: '2d' }, floor: FLAT_FLOOR };

test('the hero runs, jumps and collects a coin, which counts and vanishes', () => {
  const { w, get } = play({ hero: HERO, coin: { prefab: 'coin', pos: [2, 0, 0] } }, 'right:60');
  assert.equal(w.vars.coins, 1); assert.equal(get('coin'), null); assert.ok(get('hero').pos[0] > 4);
});
test('spikes hurt again and again, and the hero comes back at the checkpoint', () => {
  const { w, get, texts } = play({ hero: HERO, checkpoint: { prefab: 'checkpoint', pos: [2.5, 0, 0] }, spikes: { prefab: 'spikes', pos: [7, 0, 0] } }, 'right:70 wait:300');
  assert.equal(w.vars.health, 5); assert.ok(get('hero').pos[0] < 4 && get('hero').pos[0] > 0.8, `${get('hero').pos}`); assert.ok(texts.filter((x) => x === 'sound hurt').length >= 4);
});
test('the flag wins, and asks for coins first if told to', () => {
  const flag = { prefab: 'flag', pos: [4, 0, 0] };
  assert.equal(play({ hero: HERO, flag }, 'right:60').w.outcome, 'win');
  assert.equal(play({ hero: HERO, flag: { ...flag, script: { use: 'goal', count: 'coins', need: 2 } } }, 'right:60').w.outcome, null);
});
test('a door opens for the hero, and a locked one only with a key', () => {
  const door = (prefab) => ({ prefab, pos: [3, 0, 0], rot: [0, 90, 0] }), beyond = (r) => r.get('hero').pos[0] > 4;
  assert.ok(beyond(play({ hero: HERO, door: door('door') }, 'right:120')));
  assert.ok(!beyond(play({ hero: HERO, door: door('door_locked') }, 'right:120')));
  assert.ok(beyond(play({ hero: HERO, door: door('door_locked') }, 'right:120', { vars: { keys: 1 } })));
});
test('a crate on the button lifts the gate', () => {
  const { get } = play({ button: { prefab: 'button', pos: [5, 0, 0] }, gate: { prefab: 'gate', pos: [0, 0, 5] }, crate: { prefab: 'crate', pos: [5, 1.2, 0] } }, 'wait:180');
  assert.ok(get('gate/bars').pos[1] > 2);
});
test('a chest opens with use and spills coins', () => {
  const { w, texts } = play({ hero: { ...HERO, pos: [0, 0.9, 1.5] }, chest: { prefab: 'chest' } }, 'wait:10 use:5 wait:60');
  assert.ok(texts.includes('sound chime')); assert.equal(w.all('coin').length + (w.vars.coins || 0), 3);
});
test('the trampoline throws high, and a portal takes the hero to another place', () => {
  const up = play({ hero: { ...HERO, pos: [0, 2, 0] }, pad: { prefab: 'trampoline' } }, 'wait:50');
  assert.ok(up.get('hero').pos[1] > 3, `${up.get('hero').pos}`);
  assert.ok(play({ hero: HERO, a: { prefab: 'portal', pos: [3, 0, 0], rot: [0, 90, 0], script: { use: 'portal', to: 'b' } }, b: { prefab: 'portal', pos: [-20, 0, 0] } }, 'right:30 wait:20').get('hero').pos[0] < -15);
});
test('guard, wolf, zombie, slime and ghost come and hurt the player', () => {
  for (const prefab of ['guard', 'wolf', 'zombie', 'slime', 'ghost']) {
    const { w } = play({ hero: { ...HERO, pos: [0, 0.9, 4] }, foe: { prefab, pos: [0, 1, 0] } }, 'wait:420');
    assert.ok(w.vars.health < 5, prefab);
  }
});
test('a turret shoots the player, and an explosion throws crates', () => {
  assert.ok(play({ hero: { ...HERO, pos: [0, 0.9, 6] }, turret: { prefab: 'turret' } }, 'wait:240').w.vars.health < 5);
  assert.ok(play({ crate: { prefab: 'crate', pos: [1.5, 0.5, 0] }, bomb: { prefab: 'bomb' } }, 'wait:260').get('crate').pos[0] > 2.5);
});
test('the knight beats a slime with the sword, and a shooter with shots', () => {
  const foe = { prefab: 'slime', pos: [0, 0.4, 1.5] };
  assert.equal(play({ hero: { prefab: 'knight', pos: [0, 0.9, 0] }, foe }, '4*(fire:3 wait:27)').get('foe'), null);
  assert.equal(play({ hero: { ...HERO, script: ['shooter', { use: 'health' }] }, foe: { ...foe, pos: [0, 0.4, 5] } }, 'fire:120').get('foe'), null);
});
test('dog and robot follow, the villager talks, the bird circles', () => {
  const { get } = play({ hero: HERO, dog: { prefab: 'dog', pos: [-2, 0.4, 0] }, robot: { prefab: 'robot', pos: [-3, 0.8, 1] } }, 'right:180 wait:120'), x = get('hero').pos[0];
  assert.ok(x - get('dog').pos[0] < 4 && x - get('robot').pos[0] < 5);
  const talk = play({ hero: HERO, villager: { prefab: 'villager', pos: [1.5, 0.9, 0] } }, 'wait:5 use:3 wait:5');
  assert.match(talk.get('villager/says').ui.text, /Hello/);
  assert.notDeepEqual(play({ bird: { prefab: 'bird', pos: [0, 5, 0] } }, 'wait:60').get('bird').pos, [0, 5, 0]);
});
test('every vehicle drives forward and steers without turning over', () => {
  for (const prefab of ['car', 'police_car', 'truck', 'kart']) {
    const { get } = play({ car: { prefab, pos: [0, 1, 0] } }, 'wait:40 up:90 up+left:40'), car = get('car');
    assert.ok(car.pos[2] > 5, `${prefab} ${car.pos}`); assert.ok(quat.rotate(car.q, [0, 1, 0])[1] > 0.8, prefab);
  }
});
test('a rowboat, a barrel and a crate float', () => {
  for (const prefab of ['rowboat', 'barrel', 'crate']) {
    const { get } = play({ sea: { prefab: 'water', pos: [0, 10, 0] }, it: { prefab, pos: [0, 12.5, 0] } }, 'wait:400');
    assert.ok(get('it').pos[1] > 10.6 && get('it').pos[1] < 12.4, `${prefab} ${get('it').pos}`);
  }
});
test('in 2D the hero collects, springs, opens doors and beats a walker by jumping on it', () => {
  const hero = { prefab: 'hero_2d', pos: [0, 0.7] };
  assert.equal(play({ hero, coin: { prefab: 'coin_2d', pos: [2, 0.6] }, flag: { prefab: 'flag_2d', pos: [6, 0.9] } }, 'right:80', flat).w.vars.coins, 1);
  assert.ok(play({ hero: { ...hero, pos: [0, 2] }, spring: { prefab: 'spring_2d', pos: [0, 0.33] } }, 'wait:40', flat).get('hero').pos[1] > 3);
  const door = { prefab: 'door_2d', pos: [3, 0.91] };
  assert.ok(play({ hero, door }, 'right:90', flat).get('hero').pos[0] < 3);
  assert.ok(play({ hero, door }, 'right:90', { ...flat, vars: { keys: 1 } }).get('hero').pos[0] > 4);
  const stomp = play({ hero: { ...hero, pos: [0, 3] }, foe: { prefab: 'walker_2d', pos: [0.2, 0.42] } }, 'wait:60', flat);
  assert.equal(stomp.get('foe'), null); assert.equal(stomp.w.vars.health, 3);
  assert.ok(play({ hero, foe: { prefab: 'walker_2d', pos: [3, 0.42] } }, 'wait:120', flat).w.vars.health < 3);
});
test('menus pause and go on, the end screen starts again, and the timer ends the game', () => {
  const pause = play({ menu: { prefab: 'pause_menu' }, hero: HERO }, 'pause:2 wait:20');
  assert.equal(pause.w.paused, true); assert.equal(pause.get('menu').ui.visible, true);
  assert.equal(play({ menu: { prefab: 'pause_menu' }, hero: HERO }, 'pause:2 wait:10 press(menu/resume) wait:5').w.paused, false);
  const end = play({ clock: { prefab: 'timer', script: { use: 'timer', seconds: 1 } }, end: { prefab: 'end_screen' } }, 'wait:80');
  assert.equal(end.w.outcome, 'lose'); assert.equal(end.get('end/what').ui.text, 'Time is up');
});
test('the starting levels can be played', () => {
  const level = (main, plan) => { const sim = new Sim({ bundle: { ...project.ready, config: { ...project.ready.config, main } } }); assert.deepEqual(errorsIn(run(sim, plan)), []); return sim.api; };
  assert.equal(level('level_2d', 'right:40').vars.coins, 1);
  assert.ok(level('shooter_2d', 'fire+up:200').all('enemy').length > 0);
  assert.ok(level('day', 'up:60').get('hero').pos[2] < -3);
});
test('a button holds a door open that would otherwise close by itself', () => {
  const things = { button: { prefab: 'button', pos: [5, 0, 0], script: { use: 'button', opens: 'door' } }, door: { prefab: 'door', pos: [0, 0, 5] } }, open = (r) => Math.abs(r.get('door/leaf').rot[1]) > 60;
  assert.ok(open(play({ ...things, crate: { prefab: 'crate', pos: [5, 1.2, 0] } }, 'wait:180'))); assert.ok(!open(play(things, 'wait:180')));
});
test('for two players, each has their own weapon, chest and checkpoint', () => {
  const second = { prefab: 'hero', pos: [4, 0.9, 0], character: { player: 2 } }, armed = (hero, name) => ({ ...hero, script: { use: 'shooter', name } }), two = { players: 2 };
  const bolts = (r) => r.w.all('bolt').map((e) => Math.round(e.pos[0] / 4));
  assert.deepEqual(bolts(play({ hero: armed(HERO), second: armed(second) }, 'p2.fire:3 wait:3', two)), [1]); assert.deepEqual(bolts(play({ hero: armed(HERO), second: armed(second) }, 'fire:3 wait:3', two)), [0]);
  const chest = { prefab: 'chest', pos: [4, 0, -1.3] }, open = (r) => !!r.get('chest').state.open;
  assert.ok(!open(play({ hero: HERO, second, chest }, 'use:3 wait:20', two))); assert.ok(open(play({ hero: HERO, second, chest }, 'p2.use:3 wait:20', two)));
  const { get } = play({ hero: HERO, second, checkpoint: { prefab: 'checkpoint', pos: [2, 0, 0] } }, 'right:30 left:40 p2.left:30', two);
  for (const n of ['hero', 'second']) assert.ok(Math.abs(get(n).state.home[0] - 2) < 1.6, `${n} ${get(n).state.home}`);
});
test('playing again forgets what was collected, and keeps what the level began with', () => {
  const things = { hero: HERO, coin: { prefab: 'coin', pos: [2, 0, 0] }, flag: { prefab: 'flag', pos: [5, 0, 0] }, score: { prefab: 'score' }, end: { prefab: 'end_screen' }, pause: { prefab: 'pause_menu' } };
  const won = play(things, 'right:70'); assert.equal(won.w.outcome, 'win'); assert.equal(won.w.vars.coins, 1);
  const { w } = play(things, 'right:70 wait:5 press(end/again) wait:5', { vars: { lives: 3 } }); assert.equal(w.outcome, null); assert.equal(w.vars.coins, 0); assert.equal(w.vars.lives, 3);
  assert.equal(play(things, 'right:30 pause wait:5 press(pause/again) wait:5').w.vars.coins, 0);
});
test('a ghost hurts only who is on its level', () => {
  const ghost = { prefab: 'ghost', pos: [0.5, 0.8, 0.5] }, ledge = { mesh: { size: [6, 1, 6] }, body: 'static', pos: [0, 4.5, 0] };
  assert.equal(play({ hero: { ...HERO, pos: [0, 5.9, 0] }, ledge, ghost }, 'wait:90').w.vars.health, 5); assert.ok(play({ hero: HERO, ghost }, 'wait:90').w.vars.health < 5);
});
test('in 2D a spawner keeps to the plane', () => {
  const { w } = play({ maker: { script: { use: 'spawner', what: 'crate_2d', every: 0.2, most: 6 }, pos: [0, 4] } }, 'wait:200', flat), all = w.all('crate_2d');
  assert.equal(all.length, 6); for (const e of all) assert.ok(e.pos[2] === 0 && e.pos[1] > 0, `${e.pos}`);
});
test('dissolve burns a thing away, shadow included, and removes it', () => {
  const chest = { chest: { prefab: 'chest', pos: [2, 0, 0], script: ['chest', { use: 'dissolve', now: true, time: 1 }] } }, half = play(chest, 'wait:45').get('chest'), all = play(chest, 'wait:70');
  for (const e of [half, ...half.children].filter((x) => x.mesh)) { assert.ok(e.mesh.paint.k > 0.6 && e.mesh.paint.k < 0.9, `${e.name} ${e.mesh.paint.k}`); assert.equal(e.mesh.shadow, false); }
  assert.equal(all.get('chest'), null);
});
test('one swims in the ocean, and what floats stays at its surface', () => {
  const { get } = play({ sea: { prefab: 'ocean' }, hero: { ...HERO, pos: [0, 1, 0] }, crate: { prefab: 'crate', pos: [4, 1, 0] } }, 'wait:300', { floor: { ...FLOOR, pos: [0, -6, 0] } });
  assert.ok(get('hero').swimming); assert.ok(Math.abs(get('hero').pos[1]) < 1.2 && Math.abs(get('crate').pos[1]) < 0.8, `${get('hero').pos}, ${get('crate').pos}`);
});
