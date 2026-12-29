import { FIGURE, FIGURE_BONES } from '../assets/figure.js';
import { CLIP_NAMES } from '../assets/moves.js';
import { COMPONENTS, COMPONENT_NAMES, PRIMITIVES } from '../core/components.js';
import { API_DOCS } from './api-docs.js';
import { HOOKS } from '../core/lint.js';
import { SETTINGS, CONFIG, KINDS } from '../core/project.js';
import { AREA } from '../core/areas.js';
import { SOUND_FIELDS } from '../assets/sound.js';
import { DEFAULT_PALETTE } from '../assets/sprite.js';
import { PATTERN_NAMES } from '../assets/textures.js';
import { MATERIAL } from '../assets/material.js';
import { PAINT } from '../assets/paint.js';
import { COLORS, hint } from '../core/schema.js';
import { RunbackError } from '../core/world.js';

export const type = (fd) => (fd.t === 'one' ? fd.opts.join('|') : fd.t === 'asset' ? `${fd.kind.slice(0, -1)} name` : fd.t === 'ref' ? 'entity name' : { num: 'number', int: 'integer', bool: 'true|false', str: 'text', vec3: '[x,y,z]', vec2: '[x,y]', color: 'colour', many: 'list', list: 'list', obj: 'object', any: 'value' }[fd.t]);
export const value = (d) => { const s = JSON.stringify(d); return s === '""' || s === 'null' || s === '[]' || s === '{}' ? 'none' : s; };
const table = (fields) => Object.entries(fields).map(([k, fd]) => `  ${k} (${type(fd)}, default ${value(fd.d)}): ${fd.doc || ''}`).join('\n');
const component = (n) => `${n}: ${COMPONENTS[n].doc}\n${table(COMPONENTS[n].fields)}`;
const api = () => API_DOCS.map(([h, rows]) => `${h}\n${rows.map(([sig, doc]) => `  ${sig}: ${doc}`).join('\n')}`).join('\n');

const TOPICS = {
  start: () => `Runback is a game engine you operate through text. A project is a folder of small files; the simulation is
deterministic, so any moment can be replayed, rewound and branched.

Project files
  runback.json          title, first scene, inputs, resolution
${Object.values(KINDS).map((k) => `  ${`${k.dir}/<name>${k.ext || '.json'}`.padEnd(22)}${k.doc}`).join('\n')}

Conventions
  Units are metres, seconds and kilograms; +y is up; in 3D "up" input moves toward -z. rot is in degrees.
  Vectors are arrays [x, y, z]. 2D scenes ({"settings": {"mode": "2d"}}) use x and y.
  Entities are {pos, rot, scale, tags, parent, prefab, script, children} plus components:
  ${COMPONENT_NAMES.join(', ')}.
  Colours are "#rrggbb" or names: ${Object.keys(COLORS).join(' ')}.

How to work
  0. library: before making a tree, a door, an enemy, a menu or a sound, see whether it is there ready-made (guide library).
  1. edit: change files. Every edit is checked first; a bad one changes nothing and says how to fix it.
  2. play: press inputs ("right:60 right+jump:10 wait:0.5s") and read what happened.
  3. look: see a picture (or map: true for a text map, which is much cheaper).
  4. runback: return to an earlier tick. Files edited since then apply, so you can fix a bug and replay the same moment.
  5. whatif: try several inputs from this moment without disturbing it.
  6. explore: let the engine search for a way to win. A plan it returns has been replayed, so the level is beatable.
  7. check: validate every file, play randomly, prove the game replays identically, run tests.
  8. profile: when it is slow, see what the time goes into, script by script.
  A person can open the studio, watch your run, and arrange scenes by hand. Their changes land in the same files,
  so read a file again before you change it, and use set for single values rather than writing whole files.

A complete small game
  scenes/main.json {"settings": {"mode": "2d"}, "vars": {"coins": 0}, "entities": {
    "map": {"tilemap": {"rows": ["......o..F", "....###...", "##########"], "legend": {"#": {"color": "green"}, "o": {"prefab": "coin"}, "F": {"prefab": "flag"}}}},
    "hero": {"sprite": {"size": [0.8, 0.9], "color": "orange"}, "character": {"radius": 0.4, "height": 0.9}, "pos": [1.5, 1.6]},
    "cam": {"camera": {"ortho": 5, "follow": "hero"}}, "score": {"ui": {"text": "Coins {coins}"}}}}
  prefabs/coin.json {"sprite": {"size": 0.5, "color": "gold"}, "body": {"trigger": true}, "script": "coin"}
  scripts/coin.js   export function onEnter(self, w, other) { if (other.is('hero')) { w.vars.coins++; self.destroy(); } }

More: guide with topic ${Object.keys(TOPICS).filter((t) => t !== 'start').join(', ')}, or any component name.`,
  components: () => `Components (guide with a component's name lists its fields)\n${COMPONENT_NAMES.map((n) => `  ${n.padEnd(10)} ${COMPONENTS[n].doc}`).join('\n')}

Shorthand: "mesh": "sphere", "body": "static", "sprite": "hero", "script": "coin" set the main field.
Tags match prefab names and entity names too: other.is("coin") is true for every coin.
Tag a platform "oneway" to let things jump up through it.
A bullet: {"mesh": "sphere", "body": {"trigger": true, "vel": [9, 0, 0]}, "life": 2} flies straight and gets onEnter for solid things it meets.
  With {"kind": "dynamic", "trigger": true} it falls as well. Triggers don't notice other triggers.`,
  scripts: () => `A script is scripts/<name>.js. Attach it with "script": "name", or {"use": "name", "speed": 4} to set props.
Hooks (all optional)
${Object.values(HOOKS).map((h) => `  export function ${h}`).join('\n')}
  export const props = { speed: 3 }: defaults, read as self.props.speed
  export const on = { opened(self, w, data) {} }: handles events from w.emit, w.after, entity.send and ui buttons and controls (guide menus)

self and other are entities: name, tags, props, state, pos, rot, scale, vel, grounded, forward, worldPos, children, parent, root,
  child(name), is(tag), tag(), untag(), destroy(), send(event, data), add(component, data), remove(component), lookAt(target),
  and each component by name, e.g. self.sprite.color = "red", self.body.vel[1] = 8.

Rules that keep games rewindable
  Keep changing data in self.state or w.vars, as numbers, text, lists, plain objects and entities. Module-level variables are not rewound.
  A stored entity becomes null once it is destroyed: if (self.state.target) ...
  self.rot returns a copy; assign the whole value. No timers, promises or network. Import other scripts with import { f } from './util.js'.

${api()}

Example: a patrolling enemy
  export const props = { range: 3, speed: 2 };
  export function start(self) { self.state.x0 = self.pos[0]; self.state.dir = 1; }
  export function update(self, w, dt) {
    self.pos[0] += self.state.dir * self.props.speed * dt;
    if (Math.abs(self.pos[0] - self.state.x0) > self.props.range) self.state.dir *= -1;
  }
  export function onEnter(self, w, other) { if (other.is('hero')) w.lose('caught'); }`,
  scene: () => `scenes/<name>.json: {"settings": {...}, "vars": {...}, "entities": {"name": {...}}}
settings\n${table(SETTINGS)}
vars: w.vars values set each time this scene starts. Declare a value that lasts over several scenes, such as a total score, only in the first. UI text shows them with {name}.
areas: other scenes that lie in this one and are only there while a player is near (guide world).
An entity can name a prefab and override parts of it: {"prefab": "crate", "pos": [2, 0, 1], "body": {"mass": 5}}.
runback.json\n${table(CONFIG)}`,
  world: () => `A world too big to be there all at once is one scene with areas. Each area is another scene file, put at a place:
  scenes/main.json {"entities": {"hero": {...}, "cam": {...}, "sun": {...}}, "areas": {"village": {"scene": "village", "pos": [200, 0, 0], "reach": 60}}}
Or lay out many squares as text. Each scene's [0, 0, 0] is put in the middle of its square:
  "areas": {"land": {"map": ["ffwf", "fvwf", ".fff"], "legend": {"f": "forest", "v": "village", "w": "lake"}, "tile": 40, "reach": 60}}
An area
${table(AREA)}
What happens
  An area comes when a player, or what a camera follows, gets closer than its reach, and goes when everybody is a quarter further away. Memory and time depend on what is near, not on the size of the world.
  While it is away nothing happens there. It comes back as it was left: what was taken stays gone, what was moved, counted or half done goes on. Rewinding, exploring and online play work across it.
  Things a player brought along stay with them, together with what is jointed to them, and still find their old neighbours by the plain name.
  Bodies, and characters that no player steers, stand still while they are over an area that is away: its ground isn't there to hold them. They go on when it comes.
Names: the lamp in the area village is "village/lamp"; in a map the squares are "land_0_0" (column, row), so its lamp is "land_2_1/lamp". Scripts of an area find their neighbours by the plain name: w.get('lamp').
  self.area is the name of the area something belongs to. A stored entity becomes null when its area goes away, as if destroyed, but without onDestroy. Keep what the whole world must know in w.vars.
Making them
  Build and test each area as a scene of its own, with a camera, a sun and a hero to try it; those stay out of the big world. Its settings don't count there and its vars are shared by all.
  Let the ground of neighbours meet at the edges. Hide what is not there yet with fog: "settings": {"fog": {"color": "#bcd", "near": 30, "far": 58}}.
  Keep reach small compared to the squares: at most 1000 squares of a map can be there at once, and a few dozen are fast.
  look at an area alone by playing its scene; play the big one to see how it all fits. The first line of every observation says which areas are here.`,
  input: () => `Plans are steps separated by spaces. A step is inputs joined by "+", then ":" and how long.
  right:60            hold right for 60 ticks (1 second at 60 ticks/s)
  right+jump:10       both; wait:0.5s does nothing for half a second; jump alone is a one-tick press
  move(0.5,1):30      partial tilt; pointer(x,y) aims, -1..1 from the screen centre; press(start) clicks the ui button "start" once
  press(menu/volume=0.7)  sets a slider, switch, choice or field (guide menus)
  3*(jump:5 wait:30)  repeats
Default actions: move (WASD/arrows, written up down left right), jump (Space), fire (F/mouse), use (E), pause (Escape/P).
Define your own in runback.json: {"inputs": {"move": {"up": ["KeyW"], "down": ["KeyS"], "left": ["KeyA"], "right": ["KeyD"]}, "jump": ["Space"], "dash": ["ShiftLeft"]}}.
  Yours replace the defaults, so keep "move" and "jump": a character with control "input" listens to those two.
Several players: p2.right+p2.jump:10 (guide multiplayer).`,
  library: () => `Ready-made things that come with the engine: plants, props, buildings, pickups, doors, hazards, heroes, enemies, vehicles, effects,
textures, skies, 2D art, menus, sounds, music and scripts. All are ordinary project files, copied into the project to be changed freely.
  library                          the list by group; with find: "tree", what matches and what it is
  library look: ["oak", "fir"]     a picture of some side by side, with their sizes
  library take: ["hero", "coin", "flag"]   copies them with all they need, and says how to put each into a scene. as: "elm" gives one thing another name
On the command line: library tree, library --look oak,fir, take hero coin flag, take oak --as elm.
How they fit together
  Heroes have the tag player, enemies the tag enemy, and everything looks for those. The prop who chooses another tag.
  Hurting is other.send('hurt', 1), healing other.send('heal', 1). The script health answers both, on heroes and enemies alike. Its prop end says what comes at 0: vanish, lose, or back to the last checkpoint.
  Things to collect count in w.vars: coins, gems, keys, stars, or whatever the prop count says. The prefab score shows a number, health_bar the hero's health.
  A button sends open and close to the entity named in its prop opens. door, gate and anything with on.open and on.close understand that.
  pos is where a thing touches the ground, except for people, vehicles, crates and balls, where it is the middle. take prints a pos that fits.
  Props are set where a thing is used: {"prefab": "flag", "pos": [9, 0, 0], "script": {"use": "goal", "count": "coins", "need": 5}}.
A game to start from
  take day coin flag slime score health_bar end_screen, then make day the first scene with {"main": "day"} in runback.json and put the others into it. In 2D: take level_2d, or shooter_2d.`,
  assets: () => `sprites/<name>.json, one of
  {"rows": ["..yy..", ".yyyy."], "palette": {"y": "#ffd60a"}}: pixel art, "." is clear. Built-in letters: ${Object.entries(DEFAULT_PALETTE).map(([k, c]) => `${k}=${c}`).join(' ')}
  {"frames": [[rows], [rows]]}: animation; set sprite.fps or sprite.frame
  {"checker"|"stripes"|"noise"|"bricks": ["#aaa", "#888"], "cells": 4}: simple patterns, also usable as mesh.texture
  {"pattern": "wood", "colors": ["#a9744a", "#5b3820"], "size": 256, "cells": 4}: natural materials without seams (guide look)
  or put a .png in sprites/ (add <name>.json {"frames": 4} for a strip of frames)
meshes/<name>.json, one of
  {"parts": [{"shape": "box", "size": [1, 2, 1], "pos": [0, 1, 0], "rot": [0, 45, 0], "color": "red"}]}: built from ${PRIMITIVES.join(', ')}
    "sides": 8 on a round part says how many go round it: 3 for a blade of grass, 24 for a smooth pillar.
    With "body": {"shape": "parts"} each part collides by itself: things roll under a table, stay in a bucket, hang on a hook. Otherwise a body that moves is one solid shape around the whole mesh.
  {"profile": [[0.5, 0], [0.3, 1], [0, 1.2]], "segments": 16}: [radius, y] points spun around y
  {"heights": [[0, 1, 0], [1, 2, 1]], "size": [20, 1, 20]}: terrain. Add "paint": ["gggs", "ggss"], "palette": {"g": "#6f9a4a", "s": "#dcc48e"} to colour it from above, north on top; colours run into each other
  {"tube": [[0, 0, 0, 0.2], [0, 1, 0, 0.1]]}: a smooth tube through [x, y, z, radius] points; also a part shape, with "path"
  {"figure": {"height": 1.8, "shirt": "red"}}: a person with a skeleton, facing +z and centred on pos. Options: ${Object.keys(FIGURE).join(', ')}
    Bones: ${FIGURE_BONES.join(', ')}. Built-in moves: ${CLIP_NAMES.join(', ')}
    On a character: "mesh": "man", "animator": {"rules": [{"when": "!grounded", "play": "jump"}, {"when": "speed > 4", "play": "run"}, {"when": "speed > 0.2", "play": "walk"}, {"when": "true", "play": "idle"}]}
  Add "bones": {"upper": {"at": [0, 0, 0]}, "lower": {"parent": "upper", "at": [1, 0, 0]}} to any mesh and it bends with them. A part may name its "bone".
  {"positions": [...], "indices": [...]}: raw triangles. runback import model.glb converts glTF.
sounds/<name>.json\n${table(SOUND_FIELDS)}
  or put a recording in sounds/ (.mp3, .ogg, .wav, .m4a; add <name>.json {"volume": 0.7, "loop": true} if needed). Browsers differ in what they play; .mp3, .wav and .m4a work in all of them.
  Music: an entity {"sound": {"play": "theme", "loop": true}}. It stops with its entity, and goes on without a break if the next scene plays the same.
  From a script: w.sound('theme') plays a sound that loops until the scene ends or until w.sound('theme', {volume: 0}).
clips/<name>.json: {"length": 0.6, "loop": true, "tracks": {"self.pos": [...], "arm.rot": [[0, [0,0,0]], [0.3, [40,0,0], "inOut"], [0.6, [0,0,0]]]}}
  A track is <child name or self>.<property>, with keys [time, value, how it is reached]. "bone:arm_l.rot" turns a bone from its rest pose (also pos, scale). sprite.frame is held, not blended.
  "events": [[0.3, "hit"]] calls on.hit in the entity's scripts at that moment. animator.over plays a second clip on top, such as a punch while running. Play it with "animator": {"play": "walk"} or rules.`,
  look: () => `How a 3D scene looks. All of it shows in look, in the studio and in exported games.
Surfaces: a mesh component takes color, texture, normal, metal, rough, glow and opacity; each of a mesh's "parts" takes those, tile, surface and two; a raw mesh's "materials" take all
${table(MATERIAL)}
  Gold is {"color": "#ffb84d", "metal": 1, "rough": 0.25}; plastic is metal 0, rough 0.4; a lamp is "glow": 4, which also shines onto the picture around it.
  Formulas instead of pictures, for moss, lava, waves, force fields and things that burn away: guide paint. Fields of grass and pebbles: guide scatter.
  Glow only colours the thing itself, unless the scene has bounced light (below); otherwise add a point light to light up what is near it.
Textures: sprites/<name>.json {"pattern": "${PATTERN_NAMES.join('|')}", "colors": ["#light", "#dark"], "size": 256, "cells": 4, "seed": 1}
  Bumps: {"bumps": "wood", "strength": 1.5} makes a normal map from another sprite; bright is high. Then
  "floor": {"mesh": {"shape": "box", "size": [20, 1, 20], "texture": "wood", "normal": "wood_bumps", "tile": [8, 8]}}
Light: a sun casts shadows over the whole view; spotlights cast them too (the 4 most noticeable). At most 24 lights count at once, the most noticeable first.
Bounced light: {"settings": {"bounce": 1}} makes surfaces pass light on. A red wall tints the floor, a window lights a room, a closed room is dark, a glowing sign lights the street. Worth it indoors and at night; an open field looks the same without.
  ambient is then the strength of the sky's light, which has to find its way in. Use thick walls (0.4 or more) that overlap at corners, or light leaks through.
  Only what stands still passes light on: not characters, dynamic bodies, or things with a mover or an animator. They do receive it.
  It knows what is about half a metre wide or more (1.5 in large scenes), and about 70 metres around the camera. After a change, such as a door that opens, it takes a second to settle.
Sky and finish, in a scene's settings:
  "sky": {"top": "#3f78d8", "bottom": "#cfe0f5", "clouds": 0.4, "stars": 0, "sun": true}, or one colour. Metal and smooth things reflect it.
Reflections: surfaces with rough below 0.5 also show what is in the picture, best below 0.2: a wet street, water, a polished floor. {"color": "#204a60", "rough": 0.05, "opacity": 0.75} is a lake.
  They can't show what the picture doesn't, such as the back of things or what is behind the camera. There they show the sky. "effects": {"reflections": 0} turns them off.
Things that move: "scroll": [0.05, 0.1] slides a mesh's texture (guide water). A trail leaves a ribbon behind: {"trail": {"time": 0.3, "width": [0.4, 0], "colors": ["#fff", "#6cf"]}} on the tip of a sword, a rocket, or flat on the ground for tyre tracks. Particles are for smoke, sparks and dust.
Terrain: a mesh of "heights" can be painted from above with "paint" and "palette" (guide assets): roads, beaches, fields.
Far away: models with many triangles are drawn simpler when they are small in the picture. That happens by itself and changes nothing in the world.
  "effects": {"bloom": 0.5, "ao": 0.6, "reflections": 1, "exposure": 1, "tone": "natural", "vignette": 0, "saturation": 1, "contrast": 1}, or false for none. 2D scenes have none unless you ask.
  A night: {"ambient": 0.08, "sky": {"top": "#050816", "bottom": "#1a2340", "stars": 0.8}, "effects": {"bloom": 0.8, "exposure": 1.3, "tone": "film"}} and a weak blue sun.
From other tools: runback import model.glb brings in meshes, textures, materials, skeletons and clips.`,
  paint: () => `Surfaces written as formulas: what a shader does elsewhere. Put them on a mesh or a sprite; each is worked out at every point of the picture.
  "wall": {"mesh": {"size": [4, 3, 0.3], "color": "#8a7f70", "paint": {"color": "mix(c, #55702f, smooth(0.5, 0.7, clouds(x, y, z)))"}}}
What can be painted
${Object.entries(PAINT).map(([k, { doc }]) => `  ${k.padEnd(10)}${doc}`).join('\n')}
What a formula knows
  x y z       the place on the thing, in metres from its middle; wx wy wz the place in the world
  u v         the place in the texture, 0..1 to the right and up; nx ny nz which way the surface faces (ny is 1 on top)
  t           seconds; c the colour without paint; edge 0 where one looks straight at it .. 1 along its outline; away metres to the camera
  k           a number of your own: {"paint": {"k": 0, ...}}. Scripts change it with self.mesh.paint.k = 0.5 or w.tween(self, 'mesh.paint.k', 1, 2)
  Colours are written #ff8800 or by name. Signs: + - * / % < > <= >= == != && || ! and a ? b : c. true is 1 and false is 0.
  sin cos abs floor fract sqrt exp pow(x, n) min max step(at, x) clamp(x, from, to) mix(a, b, 0..1) smooth(from, to, x) grey(colour) len(x, y, z) vec(x, y, z)
  noise(x, y, z) soft spots, clouds(x, y, z) the same with detail, cells(x, y, z) stones or scales; each gives 0..1 and takes one to three numbers. Multiply the place for smaller spots.
Recipes
  moss on top      "color": "mix(c, #55702f, smooth(0.5, 0.8, ny + clouds(x * 2, y * 2, z * 2) - 0.5))"
  stones           "color": "mix(#6d6a63, #3a3833, smooth(0.08, 0, abs(cells(x * 2, y * 2, z * 2) - 0.55)))", "bump": "0.08 * cells(x * 2, y * 2, z * 2)"
  lava             "color": "mix(#1a0f0c, #552211, noise(x * 4, y * 4, z * 4))", "glow": "3 * smooth(0.06, 0, abs(clouds(x * 2, y * 2, z * 2 + t * 0.2) - 0.5))", "glowColor": "#ff6a10"
  water            "rough": 0.08 on the mesh, "bump": "0.03 * sin(wx * 4 + t * 2) + 0.05 * clouds(wx * 1.5, wz * 1.5 + t)"
  waves, a flag    "move": "vec(0, 0.2 * sin(wx + t), 0)". Plain shapes such as a plane or a box are divided finely by themselves; your own meshes need enough corners
  a force field    "opacity": 0.9 on the mesh, "opacity": "pow(edge, 2)", "glow": "2 * edge"
  burning away     "k": 0, "opacity": "noise(x * 4, y * 4, z * 4) >= k", "glow": "4 * (noise(x * 4, y * 4, z * 4) < k + 0.07)", then tween k to 1
  a hit flash      "k": 0, "color": "mix(c, white, k)"
  in 2D            the same on a sprite: "sprite": {"image": "hero", "paint": {"k": 0, "color": "mix(c, white, k)"}}
Good to know
  Paint is for the eye: move doesn't change what one bumps into, and bounced light goes by the plain color.
  Things with the same formulas are drawn together, whatever their k and color. Every different text costs a shader, so don't build texts with changing numbers in them; change k.
Many of one thing: {"mesh": "tuft", "scatter": {"count": 2000, "area": [40, 12, 40], "patches": 0.3}} spreads copies over the ground below, for grass, flowers and pebbles (guide scatter). They have no body. With move they sway:
  "move": "vec(0.1, 0, 0.04) * y * y * 4 * sin(t * 2 + wx * 0.7)". Use few corners: a cone in parts with "sides": 3 is a blade of grass. The library has grass_field, flower_field, pebbles, ocean and force_field.`,
  water: () => `Water, wind and other places with forces of their own are entities with a zone (guide zone lists the fields).
Water that looks and feels like it
  sprites/waves.json {"pattern": "water", "colors": ["#ffffff", "#9fd2dc"], "size": 256}
  sprites/ripples.json {"bumps": "waves", "strength": 0.7}
  "sea": {"zone": {"kind": "water"}, "pos": [0, -2.5, 0], "mesh": {"size": [200, 5, 200], "color": "#4fb0c0", "texture": "waves", "normal": "ripples", "tile": [30, 30], "scroll": [0.05, 0.09], "rough": 0.07, "opacity": 0.75, "shadow": false}}
  Its surface is the top of the box, here y = 0. scroll slides the texture; lava and conveyor belts work the same way. Put a floor under it, or what sinks falls for ever.
What floats
  A body floats if it weighs less than the water it pushes aside: mass / volume below density. The default density is 2, not 1000, because a body weighs 1 kg unless you say more. A crate of 1 x 1 x 1 with mass 1 is half under; give a rock mass 5.
Swimming
  Characters float with the head out, swim where they are steered at character.swim times their speed, rise on jump and climb out at the edge. Define an input called dive to let them go down: {"inputs": {"dive": ["KeyC"], ...}}.
  Ask e.swimming in scripts. Animator rules know swimming too: {"when": "swimming && speed > 0.3", "play": "swim"}, {"when": "swimming", "play": "tread"} before the others.
  To hear about what falls in, give the water a trigger body: "body": {"trigger": true}, and export onEnter in its script.
Wind and the rest: a zone without kind
  a river's current   "zone": {"kind": "water", "flow": [2, 0, 0]}
  wind                "zone": {"size": [10, 6, 10], "flow": [8, 0, 0], "drag": 1.5}
  an updraft          "zone": {"size": [2, 12, 2], "push": [0, 40, 0]}
  no weight           "zone": {"size": [20, 20, 20], "gravity": 0}
  a magnet            "zone": {"shape": "sphere", "size": [12, 12, 12], "pull": 25, "only": ["iron"]}
  Change its fields while the game runs to switch it on and off.`,
  cars: () => `A car is a dynamic body with a car component whose children are wheels (guide car and guide wheel list the fields). Forward is +z; in 2D it is +x.
  prefabs/tyre.json {"mesh": {"shape": "cylinder", "size": [0.7, 0.25, 0.7], "color": "#222"}, "rot": [0, 0, 90], "wheel": {}}
  prefabs/van.json {"tags": "van", "mesh": {"size": [1.6, 0.6, 3.2], "color": "red"}, "body": {"mass": 3, "friction": 0.3}, "car": {"speed": 18}, "children": {"fl": {"prefab": "tyre", "pos": [0.8, -0.3, 1.05]}, "fr": {"prefab": "tyre", "pos": [-0.8, -0.3, 1.05]}, "rl": {"prefab": "tyre", "pos": [0.8, -0.3, -1.05]}, "rr": {"prefab": "tyre", "pos": [-0.8, -0.3, -1.05]}}}
  "cam": {"camera": {"follow": "van", "behind": true, "offset": [0, 3, 7], "smooth": 5}}
Driving: up is gas, down brakes and then reverses, left and right steer, jump is the handbrake. In a plan: "up:120 up+right:30".
  Another car: "car": {"control": "script"}, and its script sets self.car.gas, self.car.turn (-1..1) and self.car.hold.
Wheels need no body and must stay out of the car's own body, or it rests on its belly. Put them where they stand when the car is at rest.
  A trailer is a body with wheels and no car component, tied on with a joint. wheel.drive false on two of them makes a front or a rear drive; wheel.steer on all makes a four-wheel steer.
  A low, wide body with the wheels far apart is hard to turn over. car.lean 0 makes that impossible.
Ground: roads can be boxes, meshes or terrain with "body": "static". Its friction counts: 0 is ice. Every observation says how many wheels touch it: "4 of 4 wheels down".
Extras: a sound that follows the motor is "motor": {"sound": {"play": "hum", "loop": true}} with self.child('motor').sound.pitch = 0.7 + speed / 15 in update; tyre tracks are {"trail": {"flat": true, "time": 4, "width": [0.25, 0.25]}} on a child at the rear.`,
  menus: () => `A menu is a ui panel that stacks its children. It finds its own size and place, and pointer, touch, keys and gamepads all work in it.
  "menu": {"script": "pause", "ui": {"kind": "panel", "anchor": "center", "stack": "column", "menu": true, "back": "#101830", "visible": false}, "children": {
    "title": {"ui": {"text": "Paused", "font": 30}},
    "resume": {"ui": {"kind": "button", "text": "Go on"}},
    "volume": {"ui": {"kind": "slider", "text": "Volume", "value": "saved.volume", "step": 0.1}},
    "hints": {"ui": {"kind": "toggle", "text": "Hints", "value": "hints"}},
    "level": {"ui": {"kind": "choice", "text": "Difficulty", "value": "level", "options": ["easy", "normal", "hard"]}},
    "who": {"ui": {"kind": "field", "text": "Name", "value": "saved.name", "max": 12}}}}
Values: toggle, slider, choice and field change what "value" names: "hints" is w.vars.hints, "saved.name" is w.saved.name and lasts until the next visit. Give those in w.vars a start in the scene's "vars".
  A script hears of it as well, with the new value: export const on = { level(self, w, x) {} }. Two values are read by the engine: w.saved.volume (all sound) and w.saved.music (what repeats and has no range), 0 to 1. And w.saved.language chooses the language.
Pausing: w.paused = true stops the world from the next tick on. Nothing moves, w.time stands still, w.after and tweens wait. Scripts get paused(self, w) instead of update and late; buttons and controls still work.
  scripts/pause.js  const show = (self, w, on) => { w.paused = on; self.ui.visible = on; };
                    export function update(self, w) { if (w.pressed('pause')) show(self, w, true); }
                    export function paused(self, w) { if (w.pressed('pause')) show(self, w, false); }
                    export const on = { resume(self, w) { show(self, w, false); } };
  The action "pause" is Escape, P and the start button of a gamepad; on phones it gets a button. A game with its own "inputs" has to list it: "pause": ["Escape", "KeyP"]. In a game for several people a pause stops everybody, but volume, music and language are each person's own: they change them on their own device, and scripts hear nothing of it.
Keys: "menu": true gives arrows, Enter, Space and gamepads to the menu while it shows, for title screens too. In a paused game they always go there. With two menus open they go to the one in front (higher order).
Layout: "stack": "row" puts children side by side, and stacks can be in stacks. All rows of a column are as wide as the widest; size on a child overrides that. A size of [300, 0] sets the width and leaves the height to the content; long texts then go on in the next line. gap is the room between them.
Playing: every state lists what can be pressed. press(menu/volume=0.3) sets, press(menu/hints) switches over, press(menu/level) goes on to the next option, press(menu/who=Ann%20B) writes, with %20 for a space. check tries controls with several values; explore leaves out pause, which helps nobody to win.`,
  languages: () => `What the game says goes into one file for each language, and the game speaks the language of the person who plays it.
  texts/en.json {"start": "Start", "found": {"by": "keys", "one": "1 key left", "other": "{keys} keys left"}, "won": "Done in {time} s"}
  texts/de.json {"start": "Los", "found": {"by": "keys", "one": "Noch 1 Schlüssel", "other": "Noch {keys} Schlüssel"}, "won": "Geschafft in {time} s"}
  "hint": {"ui": {"text": "@start"}}
A text that is only @name is looked up. {keys} puts in w.vars.keys, {@start} another text. A value that is itself "@won" is looked up as well, so scripts can choose: w.vars.hint = '@won'.
  "by" names the value that decides between one, few, many and other, by the rules of each language.
Which language: the one a player chose, the ones their system prefers, then the one the game was written in ("language" in runback.json, or en).
  To offer a choice: {"ui": {"kind": "choice", "value": "saved.language", "options": {"en": "English", "de": "Deutsch"}}}. That sets w.saved.language, which is kept for the next visit.
The world is the same in every language, so tests and replays don't depend on it. Compare w.vars.hint === '@won', not what it says.
Seeing them: look with lang: "de". Every look lists what the picture says. check names texts that are missing, not translated, lost a {value}, or are too long for their place in one of the languages.
  A ui element with a width, "size": [300, 0], breaks its text into lines.`,
  multiplayer: () => `A game for several people: {"players": 4} in runback.json (up to 8). The same project then works at one device and online, with no networking code.
Who does what
  A character listens to one player: {"character": {"player": 2}}. A camera or ui with "player": 2 is only for that person's screen; 0 is for everybody.
  Text can say {you}, and {score.you} for w.vars.score = {1: 5, 2: 3}.
  Everybody is there when a scene starts. Let characters come and go with their players:
  export const on = {
    joined(self, w, n) { w.spawn('hero', {pos: [n * 2, 1, 0], character: {player: n}}, 'hero' + n); },
    left(self, w, n) { w.destroy('hero' + n); },
  };
  In scripts: w.players lists who is here, w.player(2).pressed('jump') asks one of them. w.held and the like ask player 1.
Playing it yourself
  play: "right+p2.left:60 p2.jump p3.leave wait:30 p3.join". Without a prefix it is player 1. look with player: 2 shows that person's screen.
  explore moves everybody, one at a time and together, and notices which plates and doors are held, so it finds plans that need teamwork.
  A long level for several players is a big search. Go in stages: explore with a goal part of the way there, play the plan it returns, then explore on from that moment.
  check also plays online with everybody over a simulated slow connection and proves the worlds stay the same.
At one device: two people share the keyboard (WASD, Space, F, E and arrows, Enter, /, .), gamepads go to those without keys.
  With your own inputs, give the others keys too: {"keys": {"2": {"move": {"up": ["ArrowUp"], ...}, "jump": ["Enter"]}}}.
Online: host serves the game. Someone opens a room and shares the link. Each person's own inputs act at once; the others' are guessed and corrected by going back and replaying. Your scripts need to know nothing about it.
  A finished match comes back to you as a branch: replay it, rewind to the moment something went wrong, fix the files and watch the same match again.
  An exported game has no server of its own; name one with {"server": "wss://play.example.com"}.
  w.saved starts empty in an online match and isn't kept, because everybody's world has to be the same.
  Two rules: keep all changing data in self.state and w.vars, and expect to hear what others do a moment late on slow connections.`,
  builds: () => `export makes the game ready for people. as says for what:
  page     one HTML file for any browser, also without a connection. Send it, or put it on a website.
  app      a folder for a website with HTTPS. Phones, tablets and computers can install it from there; then it has its own icon and works offline.
  windows  one .exe. Needs Windows to build.
  mac      an app in a .tar.gz.
  linux    a program in a .tar.gz.
  android  a project for Android Studio, which makes the file for the Play Store.
  ios      a project for Xcode on a Mac, for iPhone and iPad and the App Store.
The icon is a picture of the first scene. Choose your own with {"icon": "a-sprite"} in runback.json. {"id": "com.example.mygame"} is the game's identifier in app stores.
"size" in runback.json decides whether phones hold the game sideways or upright. Touch buttons appear for the inputs your scripts use.
mac, linux, android and ios are experimental: nobody has tried them on a real device yet. Say so to whoever asked for one.
Programs are not signed. That takes a certificate of the person who publishes them, and without it systems warn before the first start.
Online games need {"server": "wss://play.example.com"} in everything but the page that host serves.`,
  testing: () => `tests/<name>.json: {"scene": "main", "steps": [{"play": "right:60", "expect": ["w.get('hero').pos[0] > 4"]}, {"play": "wait:600", "until": "w.outcome", "expect": "w.outcome === 'win'"}]}
  "saved": {"level": 3} is what w.saved holds at the start, as for someone who has played before. play takes saved as well.
  play: an input plan. until: stop early when true (and fail if it never is). expect: expressions over w that must be true.
explore finds a winning plan and can save it as a test, so later edits can't make the level impossible without check telling you.
profile tells what a moment costs: which part of the engine, which script and hook, and how much there is to draw. profile with input "right:120" measures while playing on, and leaves the game where it was.
Expressions can use everything scripts can: w.vars.coins >= 3, w.all('enemy').length === 0, w.scene === 'level2'.`,
};
export const TOPIC_NAMES = Object.keys(TOPICS);
/** Words from other engines. */
const ALSO = { shader: 'paint', shaders: 'paint', formulas: 'paint', foliage: 'scatter', grass: 'scatter', material: 'look', materials: 'look', lighting: 'look', prefabs: 'assets', terrain: 'assets', network: 'multiplayer', ui_layout: 'menus' };
export function guide(asked = 'start') {
  const topic = Object.hasOwn(ALSO, asked) ? ALSO[asked] : asked;
  if (TOPICS[topic]) return TOPICS[topic]();
  if (COMPONENTS[topic]) return component(topic);
  throw new RunbackError(`no guide topic "${topic}": ${hint(topic, [...TOPIC_NAMES, ...COMPONENT_NAMES])}`);
}
