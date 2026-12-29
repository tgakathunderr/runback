# Runback manual

Written for agents, who read it a topic at a time with `guide`. This page is generated from the engine by `npm run docs`; don't edit it.

## Start here

```text
Runback is a game engine you operate through text. A project is a folder of small files; the simulation is
deterministic, so any moment can be replayed, rewound and branched.

Project files
  runback.json          title, first scene, inputs, resolution
  scenes/<name>.json    A level: {settings, vars, entities: {name: {...}}}, and areas for big worlds
  prefabs/<name>.json   A reusable entity definition; may have children and extend another prefab
  scripts/<name>.js     Behaviour code
  sprites/<name>.json   Pixel art in text, a procedural pattern, or a .png
  meshes/<name>.json    Geometry: parts, profile, heights or raw triangles
  sounds/<name>.json    A synthesised effect or tune, or a recording
  clips/<name>.json     Animation: {length, loop, tracks: {"child.rot": [[time, value], ...]}}
  texts/<name>.json     What the game says in one language, by name: texts/en.json, texts/de.json
  tests/<name>.json     A scripted playthrough with expectations

Conventions
  Units are metres, seconds and kilograms; +y is up; in 3D "up" input moves toward -z. rot is in degrees.
  Vectors are arrays [x, y, z]. 2D scenes ({"settings": {"mode": "2d"}}) use x and y.
  Entities are {pos, rot, scale, tags, parent, prefab, script, children} plus components:
  mesh, sprite, tilemap, light, camera, body, character, rig, attach, zone, car, wheel, joint, mover, nav, animator, scatter, particles, trail, sound, life, ui.
  Colours are "#rrggbb" or names: white black gray grey silver red orange yellow gold lime green teal cyan sky blue navy purple violet pink magenta brown tan.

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

More: guide with topic components, scripts, scene, world, input, library, assets, look, paint, water, cars, menus, languages, multiplayer, builds, testing, or any component name.
```

## Scripts

```text
A script is scripts/<name>.js. Attach it with "script": "name", or {"use": "name", "speed": 4} to set props.
Hooks (all optional)
  export function start(self, w): once, before the first update
  export function update(self, w, dt): every tick, before physics
  export function late(self, w, dt): every tick, after physics and animation
  export function paused(self, w, dt): every tick while w.paused is true, instead of update and late
  export function onHit(self, w, other, hit): started touching a solid body. hit = {point, normal, speed}; normal points away from other
  export function onEnter(self, w, other): overlap with a trigger began (called on both)
  export function onExit(self, w, other): overlap or contact ended
  export function onDestroy(self, w): the entity is being removed
  export const props = { speed: 3 }: defaults, read as self.props.speed
  export const on = { opened(self, w, data) {} }: handles events from w.emit, w.after, entity.send and ui buttons and controls (guide menus)

self and other are entities: name, tags, props, state, pos, rot, scale, vel, grounded, forward, worldPos, children, parent, root,
  child(name), is(tag), tag(), untag(), destroy(), send(event, data), add(component, data), remove(component), lookAt(target),
  and each component by name, e.g. self.sprite.color = "red", self.body.vel[1] = 8.

Rules that keep games rewindable
  Keep changing data in self.state or w.vars, as numbers, text, lists, plain objects and entities. Module-level variables are not rewound.
  A stored entity becomes null once it is destroyed: if (self.state.target) ...
  self.rot returns a copy; assign the whole value. No timers, promises or network. Import other scripts with import { f } from './util.js'.

Finding things
  w.get(name): entity by name (children are "parent/child"), or null
  w.all(tag?): every entity with that tag, prefab name or component; all of them without an argument
  w.near(pos, radius, tag?): entities within radius, nearest first
  w.raycast(from, dir, max?, {ignore, tag, triggers}?): {entity, point, normal, dist} or null. ignore takes entities or tags
  w.overlap(pos, radius, tag?): entities whose collider touches a sphere
  w.path(from, to, radius?): waypoints around obstacles, or null
  w.aim(height?): world point under the pointer: on the plane y=height in 3D, on the scene in 2D
Changing the world
  w.spawn(prefabOrDef, overrides?, name?): create an entity: w.spawn("bullet", {pos: self.pos, body: {vel: [9,0,0]}})
  w.destroy(entity): remove it and its children at the end of the tick
  w.tween(entity, "path", to, seconds, ease?, thenEvent?): animate any number or vector: "pos", "scale", "sprite.opacity". Eases: linear in out inOut back bounce step
  w.load(scene): switch scene (or restart this one) at the end of the tick. The vars written in that scene start fresh, all other w.vars carry over
  w.win(message?) / w.lose(message?): set the outcome that tests, whatif and explore look for
  w.outcome, w.message: "win", "lose" or null, and the message that came with it, for an end screen
  w.vars: game-wide data such as score; UI text reads it with {name}
  w.saved: plain data that is still there the next time this person plays: w.saved.best = Math.max(w.saved.best ?? 0, score). It starts as {} and survives w.load
  w.gravity: [x, y, z]; assign a number or a vector to change it, e.g. w.gravity = 10 to fall upward
Events
  w.emit(name, data?): call every script's on.name(self, w, data)
  entity.send(name, data?): call only that entity's on.name
  w.after(seconds, name, data?): call this entity's own on.name later
  w.sound(name, {volume, pitch, pos, range}?): play a sound asset. pitch 2 is an octave higher and twice as fast. With pos it comes from there and fades out over range (30). One that loops plays until the scene ends, or until w.sound(name, {volume: 0})
  w.log(...values): write to the log you read back from play
Input and time
  w.pressed(action) / w.held(action) / w.released(action): went down this tick / is down / went up this tick
  w.axis(action): [x, y] of a directional action such as "move"
  w.player(n): the same for one of several players: w.player(2).pressed("jump"), .held, .released, .axis, .aim
  w.players: numbers of the players who are here, e.g. [1, 2]. on.joined(self, w, n) and on.left(self, w, n) tell you when that changes
  w.time, w.tick, w.dt: seconds, ticks, seconds per tick. w.time stands still while the game is paused, w.tick counts on
  w.speed: how fast time passes for the person who plays: 0.3 is slow motion, 1 normal, 0.05 to 4. Nothing else changes: ticks, w.after and plans count game time, so w.after(1 * w.speed, "normal") comes after one real second. A new scene starts at 1, and online games always run at 1
  w.paused: true from the next tick on: nothing moves, w.after and tweens wait, and scripts get paused(self, w) instead of update and late. Buttons and other controls still work, so on.resume(self, w) can set it to false again
Randomness (repeatable)
  w.random() / w.range(a, b) / w.int(a, b) / w.pick(list) / w.chance(p): seeded; Math.random() works too and uses the same seed
Vectors
  v.add(a, b) sub mul cross, scale(a, s), norm(a), lerp(a, b, t): return a new vector, e.g. v.scale(v.norm(v.sub(a, b)), 5)
  v.dot(a, b) dist flat, len(a): return a number. flat(a, b) is the distance without height
  clamp lerp damp quat: clamp(x, lo, hi), lerp(a, b, t), damp(rate, dt), quaternion helpers

Example: a patrolling enemy
  export const props = { range: 3, speed: 2 };
  export function start(self) { self.state.x0 = self.pos[0]; self.state.dir = 1; }
  export function update(self, w, dt) {
    self.pos[0] += self.state.dir * self.props.speed * dt;
    if (Math.abs(self.pos[0] - self.state.x0) > self.props.range) self.state.dir *= -1;
  }
  export function onEnter(self, w, other) { if (other.is('hero')) w.lose('caught'); }
```

## Scenes and settings

```text
scenes/<name>.json: {"settings": {...}, "vars": {...}, "entities": {"name": {...}}}
settings
  mode (3d|2d, default "3d"): 2d locks everything to the x/y plane and draws unlit sprites.
  gravity (value, default [0,-20,0]): Number (y) or [x, y, z]. 0 in 2D means top-down.
  sky (value, default none): Background colour, or {top, bottom, clouds: 0..1, stars: 0..1, sun: true}. In 3D, bottom is the horizon, and the sky is what shiny things reflect.
  effects (value, default none): Finishing touches: {bloom: 0.5, ao: 1, reflections: 1, exposure: 1, tone: "natural" | "film" | "none", vignette: 0, saturation: 1, contrast: 1}. 3D scenes have soft glow and corner shading unless this is false; 2D scenes only have what you list.
  ambient (number, default 0.4): Light that reaches everywhere.
  bounce (number, default 0): Light that surfaces pass on to each other: 1 is natural, 2 is strong. Coloured walls tint what is near them, rooms are lit through their windows, and glowing things light their surroundings. 3D only.
  fog (object, default none): {color, near, far}
  killY (number, default -100): Moving things that fall below this height are destroyed.
vars: w.vars values set each time this scene starts. Declare a value that lasts over several scenes, such as a total score, only in the first. UI text shows them with {name}.
areas: other scenes that lie in this one and are only there while a player is near (guide world).
An entity can name a prefab and override parts of it: {"prefab": "crate", "pos": [2, 0, 1], "body": {"mass": 5}}.
runback.json
  name (text, default none): Title.
  main (text, default "main"): First scene.
  fps (integer, default 60): Simulation ticks per second.
  seed (integer, default 1): Random seed.
  size ([x,y], default [960,540]): Design resolution in pixels.
  inputs (object, default none): {jump: ["Space"], move: {up, down, left, right}} using KeyboardEvent codes
  players (integer, default 1): How many can play together, up to 8.
  keys (object, default none): Keys for further players at the same keyboard: {"2": {"move": {...}, "jump": ["Enter"]}}
  icon (text, default none): Sprite for the icon of installed games. Empty: a picture of the first scene.
  id (text, default none): Identifier of the game in app stores, such as com.example.mygame.
  language (text, default none): Language the game is written in, whose texts/ file has everything. Default: en, or the only one there is.
  server (text, default none): Address of the runback host that exported copies connect to, such as wss://play.example.com. Empty: wherever the page came from.
```

## Big worlds

```text
A world too big to be there all at once is one scene with areas. Each area is another scene file, put at a place:
  scenes/main.json {"entities": {"hero": {...}, "cam": {...}, "sun": {...}}, "areas": {"village": {"scene": "village", "pos": [200, 0, 0], "reach": 60}}}
Or lay out many squares as text. Each scene's [0, 0, 0] is put in the middle of its square:
  "areas": {"land": {"map": ["ffwf", "fvwf", ".fff"], "legend": {"f": "forest", "v": "village", "w": "lake"}, "tile": 40, "reach": 60}}
An area
  scene (scene name, default none): The scene that lies here. It can still be played by itself: its cameras, suns, screen interface and characters steered by input are left out of the big world.
  pos ([x,y,z], default [0,0,0]): Where its [0, 0, 0] goes. With a map: the far left corner (2D: bottom left).
  reach (number, default 60): It is there while a player is closer than this to it. Hide the edge with fog.
  map (list, default none): Instead of scene: many areas as a text map, top row first, each character one scene. Space and "." are empty unless the legend has them.
  legend (object, default none): {character: scene} for the map.
  tile (number, default 40): Side of a square of the map.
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
  look at an area alone by playing its scene; play the big one to see how it all fits. The first line of every observation says which areas are here.
```

## Input plans

```text
Plans are steps separated by spaces. A step is inputs joined by "+", then ":" and how long.
  right:60            hold right for 60 ticks (1 second at 60 ticks/s)
  right+jump:10       both; wait:0.5s does nothing for half a second; jump alone is a one-tick press
  move(0.5,1):30      partial tilt; pointer(x,y) aims, -1..1 from the screen centre; press(start) clicks the ui button "start" once
  press(menu/volume=0.7)  sets a slider, switch, choice or field (guide menus)
  3*(jump:5 wait:30)  repeats
Default actions: move (WASD/arrows, written up down left right), jump (Space), fire (F/mouse), use (E), pause (Escape/P).
Define your own in runback.json: {"inputs": {"move": {"up": ["KeyW"], "down": ["KeyS"], "left": ["KeyA"], "right": ["KeyD"]}, "jump": ["Space"], "dash": ["ShiftLeft"]}}.
  Yours replace the defaults, so keep "move" and "jump": a character with control "input" listens to those two.
Several players: p2.right+p2.jump:10 (guide multiplayer).
```

## library

```text
Ready-made things that come with the engine: plants, props, buildings, pickups, doors, hazards, heroes, enemies, vehicles, effects,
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
  take day coin flag slime score health_bar end_screen, then make day the first scene with {"main": "day"} in runback.json and put the others into it. In 2D: take level_2d, or shooter_2d.
```

## Assets

```text
sprites/<name>.json, one of
  {"rows": ["..yy..", ".yyyy."], "palette": {"y": "#ffd60a"}}: pixel art, "." is clear. Built-in letters: k=#1b1b22 w=#ffffff r=#e5484d o=#f76b15 y=#ffd60a g=#30a46c l=#99d52a c=#00c2d7 b=#0090ff n=#1c2a5e p=#8e4ec6 m=#e93d82 t=#d2b48c s=#8d5a3a a=#8b8d98 d=#4a4b55
  {"frames": [[rows], [rows]]}: animation; set sprite.fps or sprite.frame
  {"checker"|"stripes"|"noise"|"bricks": ["#aaa", "#888"], "cells": 4}: simple patterns, also usable as mesh.texture
  {"pattern": "wood", "colors": ["#a9744a", "#5b3820"], "size": 256, "cells": 4}: natural materials without seams (guide look)
  or put a .png in sprites/ (add <name>.json {"frames": 4} for a strip of frames)
meshes/<name>.json, one of
  {"parts": [{"shape": "box", "size": [1, 2, 1], "pos": [0, 1, 0], "rot": [0, 45, 0], "color": "red"}]}: built from box, sphere, capsule, cylinder, cone, wedge, plane, torus
    "sides": 8 on a round part says how many go round it: 3 for a blade of grass, 24 for a smooth pillar.
    With "body": {"shape": "parts"} each part collides by itself: things roll under a table, stay in a bucket, hang on a hook. Otherwise a body that moves is one solid shape around the whole mesh.
  {"profile": [[0.5, 0], [0.3, 1], [0, 1.2]], "segments": 16}: [radius, y] points spun around y
  {"heights": [[0, 1, 0], [1, 2, 1]], "size": [20, 1, 20]}: terrain. Add "paint": ["gggs", "ggss"], "palette": {"g": "#6f9a4a", "s": "#dcc48e"} to colour it from above, north on top; colours run into each other
  {"tube": [[0, 0, 0, 0.2], [0, 1, 0, 0.1]]}: a smooth tube through [x, y, z, radius] points; also a part shape, with "path"
  {"figure": {"height": 1.8, "shirt": "red"}}: a person with a skeleton, facing +z and centred on pos. Options: height, build, head, skin, hair, shirt, sleeves, trousers, shoes, belt, eyes
    Bones: hips, spine, chest, neck, head, arm_l, arm_r, forearm_l, forearm_r, hand_l, hand_r, leg_l, leg_r, shin_l, shin_r, foot_l, foot_r. Built-in moves: idle, walk, run, jump, fall, land, crouch, sit, climb, swim, tread, wave, punch, slash, kick, pick, cheer, dance, hurt, die
    On a character: "mesh": "man", "animator": {"rules": [{"when": "!grounded", "play": "jump"}, {"when": "speed > 4", "play": "run"}, {"when": "speed > 0.2", "play": "walk"}, {"when": "true", "play": "idle"}]}
  Add "bones": {"upper": {"at": [0, 0, 0]}, "lower": {"parent": "upper", "at": [1, 0, 0]}} to any mesh and it bends with them. A part may name its "bone".
  {"positions": [...], "indices": [...]}: raw triangles. runback import model.glb converts glTF.
sounds/<name>.json
  wave (square|saw|sine|triangle|noise, default "square"): Timbre.
  freq (number, default 440): Start pitch in Hz.
  to (number, default 0): End pitch in Hz; 0 holds the pitch.
  time (number, default 0.2): Length in seconds.
  attack (number, default 0.005): Fade-in seconds.
  decay (number, default 1): How fast it fades: 0 holds, 1 linear, 3 plucky.
  volume (number, default 0.5): 0..1
  vibrato (number, default 0): Pitch wobble in Hz.
  steps (list, default none): Pitch multipliers played in sequence, e.g. [1, 1.5, 2] for a pickup.
  notes (text, default none): A tune: "C4 E4 G4:2 - C5" (:beats, - is a rest). Chords: "C3+E3+G3:4".
  bpm (number, default 120): Tempo of notes.
  loop (true|false, default false): Repeat (music).
  or put a recording in sounds/ (.mp3, .ogg, .wav, .m4a; add <name>.json {"volume": 0.7, "loop": true} if needed). Browsers differ in what they play; .mp3, .wav and .m4a work in all of them.
  Music: an entity {"sound": {"play": "theme", "loop": true}}. It stops with its entity, and goes on without a break if the next scene plays the same.
  From a script: w.sound('theme') plays a sound that loops until the scene ends or until w.sound('theme', {volume: 0}).
clips/<name>.json: {"length": 0.6, "loop": true, "tracks": {"self.pos": [...], "arm.rot": [[0, [0,0,0]], [0.3, [40,0,0], "inOut"], [0.6, [0,0,0]]]}}
  A track is <child name or self>.<property>, with keys [time, value, how it is reached]. "bone:arm_l.rot" turns a bone from its rest pose (also pos, scale). sprite.frame is held, not blended.
  "events": [[0.3, "hit"]] calls on.hit in the entity's scripts at that moment. animator.over plays a second clip on top, such as a punch while running. Play it with "animator": {"play": "walk"} or rules.
```

## Light, materials and effects

```text
How a 3D scene looks. All of it shows in look, in the studio and in exported games.
Surfaces: a mesh component takes color, texture, normal, metal, rough, glow and opacity; each of a mesh's "parts" takes those, tile, surface and two; a raw mesh's "materials" take all
  color (colour, default "#ffffff"): Multiplies the vertex and texture colours.
  texture (sprite name, default none): Colour texture.
  normal (sprite name, default none): Normal map: bumps that catch the light.
  surface (sprite name, default none): Green is roughness, blue is metalness; both multiply the numbers.
  glowMap (sprite name, default none): Where it glows, and in which colour.
  glowColor (value, default none): Colour of the glow; the base colour without it.
  metal (number, default 0): 0 plastic .. 1 metal.
  rough (number, default 0.75): 0 mirror .. 1 matte.
  glow (number, default 0): Self-illumination strength.
  opacity (number, default 1): 0 invisible .. 1 solid.
  two (true|false, default false): Visible from both sides.
  Gold is {"color": "#ffb84d", "metal": 1, "rough": 0.25}; plastic is metal 0, rough 0.4; a lamp is "glow": 4, which also shines onto the picture around it.
  Formulas instead of pictures, for moss, lava, waves, force fields and things that burn away: guide paint. Fields of grass and pebbles: guide scatter.
  Glow only colours the thing itself, unless the scene has bounced light (below); otherwise add a point light to light up what is near it.
Textures: sprites/<name>.json {"pattern": "wood|planks|marble|stone|cobble|grass|sand|dirt|metal|cloth|tiles|scales|bark|water|lava", "colors": ["#light", "#dark"], "size": 256, "cells": 4, "seed": 1}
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
From other tools: runback import model.glb brings in meshes, textures, materials, skeletons and clips.
```

## paint

```text
Surfaces written as formulas: what a shader does elsewhere. Put them on a mesh or a sprite; each is worked out at every point of the picture.
  "wall": {"mesh": {"size": [4, 3, 0.3], "color": "#8a7f70", "paint": {"color": "mix(c, #55702f, smooth(0.5, 0.7, clouds(x, y, z)))"}}}
What can be painted
  color     the colour; c is what it would be without this
  opacity   multiplies the opacity. Below 0.5 there is a hole, unless the thing is see-through or 2D
  rough     0 mirror .. 1 matte
  metal     0 plastic .. 1 metal
  glow      how strongly it glows
  glowColor the colour of the glow; the colour itself without it
  bump      height of the surface in metres, for the light only
  move      moves each corner of the shape by vec(x, y, z) metres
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
  "move": "vec(0.1, 0, 0.04) * y * y * 4 * sin(t * 2 + wx * 0.7)". Use few corners: a cone in parts with "sides": 3 is a blade of grass. The library has grass_field, flower_field, pebbles, ocean and force_field.
```

## water

```text
Water, wind and other places with forces of their own are entities with a zone (guide zone lists the fields).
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
  Change its fields while the game runs to switch it on and off.
```

## cars

```text
A car is a dynamic body with a car component whose children are wheels (guide car and guide wheel list the fields). Forward is +z; in 2D it is +x.
  prefabs/tyre.json {"mesh": {"shape": "cylinder", "size": [0.7, 0.25, 0.7], "color": "#222"}, "rot": [0, 0, 90], "wheel": {}}
  prefabs/van.json {"tags": "van", "mesh": {"size": [1.6, 0.6, 3.2], "color": "red"}, "body": {"mass": 3, "friction": 0.3}, "car": {"speed": 18}, "children": {"fl": {"prefab": "tyre", "pos": [0.8, -0.3, 1.05]}, "fr": {"prefab": "tyre", "pos": [-0.8, -0.3, 1.05]}, "rl": {"prefab": "tyre", "pos": [0.8, -0.3, -1.05]}, "rr": {"prefab": "tyre", "pos": [-0.8, -0.3, -1.05]}}}
  "cam": {"camera": {"follow": "van", "behind": true, "offset": [0, 3, 7], "smooth": 5}}
Driving: up is gas, down brakes and then reverses, left and right steer, jump is the handbrake. In a plan: "up:120 up+right:30".
  Another car: "car": {"control": "script"}, and its script sets self.car.gas, self.car.turn (-1..1) and self.car.hold.
Wheels need no body and must stay out of the car's own body, or it rests on its belly. Put them where they stand when the car is at rest.
  A trailer is a body with wheels and no car component, tied on with a joint. wheel.drive false on two of them makes a front or a rear drive; wheel.steer on all makes a four-wheel steer.
  A low, wide body with the wheels far apart is hard to turn over. car.lean 0 makes that impossible.
Ground: roads can be boxes, meshes or terrain with "body": "static". Its friction counts: 0 is ice. Every observation says how many wheels touch it: "4 of 4 wheels down".
Extras: a sound that follows the motor is "motor": {"sound": {"play": "hum", "loop": true}} with self.child('motor').sound.pitch = 0.7 + speed / 15 in update; tyre tracks are {"trail": {"flat": true, "time": 4, "width": [0.25, 0.25]}} on a child at the rear.
```

## menus

```text
A menu is a ui panel that stacks its children. It finds its own size and place, and pointer, touch, keys and gamepads all work in it.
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
Playing: every state lists what can be pressed. press(menu/volume=0.3) sets, press(menu/hints) switches over, press(menu/level) goes on to the next option, press(menu/who=Ann%20B) writes, with %20 for a space. check tries controls with several values; explore leaves out pause, which helps nobody to win.
```

## languages

```text
What the game says goes into one file for each language, and the game speaks the language of the person who plays it.
  texts/en.json {"start": "Start", "found": {"by": "keys", "one": "1 key left", "other": "{keys} keys left"}, "won": "Done in {time} s"}
  texts/de.json {"start": "Los", "found": {"by": "keys", "one": "Noch 1 Schlüssel", "other": "Noch {keys} Schlüssel"}, "won": "Geschafft in {time} s"}
  "hint": {"ui": {"text": "@start"}}
A text that is only @name is looked up. {keys} puts in w.vars.keys, {@start} another text. A value that is itself "@won" is looked up as well, so scripts can choose: w.vars.hint = '@won'.
  "by" names the value that decides between one, few, many and other, by the rules of each language.
Which language: the one a player chose, the ones their system prefers, then the one the game was written in ("language" in runback.json, or en).
  To offer a choice: {"ui": {"kind": "choice", "value": "saved.language", "options": {"en": "English", "de": "Deutsch"}}}. That sets w.saved.language, which is kept for the next visit.
The world is the same in every language, so tests and replays don't depend on it. Compare w.vars.hint === '@won', not what it says.
Seeing them: look with lang: "de". Every look lists what the picture says. check names texts that are missing, not translated, lost a {value}, or are too long for their place in one of the languages.
  A ui element with a width, "size": [300, 0], breaks its text into lines.
```

## Several players

```text
A game for several people: {"players": 4} in runback.json (up to 8). The same project then works at one device and online, with no networking code.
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
  Two rules: keep all changing data in self.state and w.vars, and expect to hear what others do a moment late on slow connections.
```

## Builds

```text
export makes the game ready for people. as says for what:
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
Online games need {"server": "wss://play.example.com"} in everything but the page that host serves.
```

## Tests

```text
tests/<name>.json: {"scene": "main", "steps": [{"play": "right:60", "expect": ["w.get('hero').pos[0] > 4"]}, {"play": "wait:600", "until": "w.outcome", "expect": "w.outcome === 'win'"}]}
  "saved": {"level": 3} is what w.saved holds at the start, as for someone who has played before. play takes saved as well.
  play: an input plan. until: stop early when true (and fail if it never is). expect: expressions over w that must be true.
explore finds a winning plan and can save it as a test, so later edits can't make the level impossible without check telling you.
profile tells what a moment costs: which part of the engine, which script and hook, and how much there is to draw. profile with input "right:120" measures while playing on, and leaves the game where it was.
Expressions can use everything scripts can: w.vars.coins >= 3, w.all('enemy').length === 0, w.scene === 'level2'.
```

## Components

### mesh

3D shape. Give a primitive name or a mesh asset.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `shape` | meshe name | "box" | box \| sphere \| capsule \| cylinder \| cone \| wedge \| plane \| torus \| a mesh asset name |
| `size` | [x,y,z] | [1,1,1] | Full extents in units. A single number means a cube/uniform. |
| `color` | colour | "#cccccc" | Base colour. Tints meshes that have colours of their own, which it leaves alone unless set. |
| `texture` | sprite name | none | Sprite asset used as a texture. |
| `tile` | [x,y] | [1,1] | Texture repeats. |
| `scroll` | [x,y] | none | Repeats per second that texture and bumps slide by, [x, y]: water, lava, conveyor belts. Default: still. |
| `normal` | sprite name | none | Sprite asset used as a normal map: bumps that catch the light. {"bumps": "brick"} makes one from another sprite. |
| `paint` | value | none | Formulas for how the surface looks, worked out at every point: {"color": "mix(c, #ffffff, noise(x * 3, y * 3, z * 3))"}. It can have color, opacity, rough, metal, glow, glowColor, bump, move, and k, a number that scripts can change. See guide paint. |
| `metal` | number | 0 | 0 plastic .. 1 metal. |
| `rough` | number | 0.75 | 0 mirror .. 1 matte. |
| `glow` | number | 0 | Self-illumination strength. Above 1 it also shines onto the picture around it. |
| `opacity` | number | 1 | 0 invisible .. 1 solid. |
| `shadow` | true\|false | true | Casts a shadow. |
| `visible` | true\|false | true | Drawn at all. |

### sprite

2D image from a sprite asset (pixel art or PNG).

| Field | Type | Default | Meaning |
|---|---|---|---|
| `image` | sprite name | none | Sprite asset. Empty draws a plain coloured rectangle. |
| `size` | [x,y] | [1,1] | Width and height in units. |
| `color` | colour | "#ffffff" | Tint. |
| `paint` | value | none | Formulas for how the surface looks, worked out at every point: {"color": "mix(c, #ffffff, noise(x * 3, y * 3, z * 3))"}. It can have color, opacity, rough, metal, glow, glowColor, bump, move, and k, a number that scripts can change. See guide paint. |
| `flip` | true\|false | false | Mirror horizontally. |
| `frame` | integer | 0 | Current frame of a multi-frame sprite. |
| `fps` | number | 0 | Auto-play speed; 0 holds the frame. |
| `glow` | number | 1 | Brightness; above 1 it shines when the scene has effects with bloom. |
| `billboard` | true\|false | false | Always face the camera (3D scenes). |
| `layer` | integer | 0 | Draw order; higher is in front. |
| `opacity` | number | 1 | 0 invisible .. 1 solid. |
| `visible` | true\|false | true | Drawn at all. |

### tilemap

A level drawn in text. Each character is a tile; the legend says what it means. Solid tiles collide.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `rows` | list | none | Lines of characters, top row first. Space and "." are empty unless the legend has them. |
| `legend` | object | none | {char: {color, solid (default true), sprite, height, glow, prefab}}. A prefab entry spawns that prefab there instead of a tile, moved by the prefab's own pos. |
| `tile` | number | 1 | Tile size in units. |
| `plane` | xy\|xz | "xy" | xy: side view, pos is the bottom-left corner. xz: ground plan, pos is the far-left corner and rows run toward +z. |
| `depth` | number | 1 | Thickness (xy) or default height (xz). |

### light

Light source. The sun and up to 4 spots cast shadows; the 24 most noticeable point and spot lights are drawn.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `kind` | sun\|point\|spot | "sun" | sun lights everything along dir. |
| `color` | colour | "#ffffff" | Light colour. |
| `power` | number | 1 | Brightness. |
| `dir` | [x,y,z] | [-0.5,-1,-0.35] | Direction the light travels (sun, spot). |
| `range` | number | 12 | Reach in units (point, spot). |
| `angle` | number | 35 | Cone half-angle in degrees (spot). |
| `shadow` | true\|false | true | Sun and spot: cast shadows. |

### camera

Viewpoint. Looks along local -Z unless look or follow says otherwise.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `fov` | number | 60 | Vertical field of view in degrees. |
| `ortho` | number | 0 | Half the visible height in units; above 0 makes it orthographic (2D). |
| `near` | number | 0.1 | Near clip. |
| `far` | number | 300 | Far clip. |
| `follow` | entity name | none | Entity to follow. |
| `offset` | [x,y,z] | [0,0,0] | Position relative to the followed entity. Zeros mean [0, 5, 9] in 3D and dead centre in 2D. |
| `look` | entity name | none | Entity name or [x, y, z] to look at. Empty with follow: looks at the followed entity (3D). |
| `smooth` | number | 8 | Follow speed; 0 snaps. |
| `behind` | true\|false | false | The offset turns with what it follows, z counting backwards from it: a camera behind a car or a plane (3D). |
| `bounds` | list | none | [minX, minY, maxX, maxY] the 2D camera centre stays inside. |
| `shake` | number | 0 | Current shake strength; decays by itself. Set it on impact. |
| `player` | integer | 0 | Whose view it is, in games for several players online; 0 is for everybody without one of their own. |
| `active` | true\|false | true | The first active camera is used. |

### body

Physics body and collider. Falls and collides unless kind is static or kinematic, or it is a trigger. Two triggers never notice each other.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `kind` | dynamic\|static\|kinematic | "dynamic" | dynamic: simulated. static: never moves. kinematic: ignores gravity and collisions, moves by vel, a mover or your code, and pushes dynamics. A trigger without a kind is kinematic. |
| `shape` | auto\|box\|sphere\|capsule\|cylinder\|cone\|wedge\|mesh\|parts | "auto" | auto copies the mesh, sprite or tilemap. mesh uses exact triangles (static) or their convex hull, which fills hollows. parts: every part of the mesh asset collides by itself, so things fit under a table, into a bucket or through a ring (torus). |
| `size` | [x,y,z] | [0,0,0] | Full extents; zeros mean copy the mesh/sprite. |
| `offset` | [x,y,z] | [0,0,0] | Collider centre relative to pos. |
| `mass` | number | 1 | Kilograms (dynamic). |
| `friction` | number | 0.6 | 0 ice .. 1 rubber. |
| `bounce` | number | 0 | 0 dead .. 1 perfectly bouncy. |
| `gravity` | number | 1 | Gravity multiplier. |
| `vel` | [x,y,z] | [0,0,0] | Velocity, units/second. |
| `spin` | [x,y,z] | [0,0,0] | Angular velocity, radians/second. |
| `drag` | number | 0 | Linear slow-down per second. |
| `spinDrag` | number | 0.05 | Angular slow-down per second. |
| `lock` | list | none | Frozen axes: px py pz rx ry rz. 2D scenes lock pz rx ry for you. |
| `trigger` | true\|false | false | Detects overlap (onEnter/onExit) without blocking. It does not fall; give it a vel to make a projectile. |
| `ignore` | list | none | Tags this body passes through. |

### character

Walking controller with its own capsule: slopes, steps, coyote time, jump buffering, moving platforms. Do not add a body as well.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `speed` | number | 6 | Top ground speed, units/second. |
| `jump` | number | 2 | Jump height in units. |
| `jumps` | integer | 1 | 2 allows a double jump. |
| `accel` | number | 60 | Ground acceleration. |
| `air` | number | 0.5 | Fraction of accel available in the air. |
| `radius` | number | 0.4 | Capsule radius. |
| `height` | number | 1.8 | Capsule height, end to end. |
| `swim` | number | 0.6 | Fraction of speed when swimming (guide zone). |
| `step` | number | 0.35 | Tallest ledge walked up without jumping. |
| `slope` | number | 50 | Steepest walkable slope in degrees. |
| `gravity` | number | 1 | Gravity multiplier. |
| `push` | number | 1 | How hard it shoves dynamic bodies. |
| `player` | integer | 1 | Whose inputs drive it, in games for several players. |
| `control` | input\|script | "input" | input: the move and jump actions drive it, relative to the camera. script: you set move and want. |
| `turn` | true\|false | true | Rotate to face the direction of travel (3D) or flip the sprite (2D). |
| `move` | [x,y,z] | [0,0,0] | Wanted direction [x, 0, z], length 0..1 (control: script). When swimming, y goes up and down. |
| `want` | true\|false | false | Set true to jump as soon as possible (control: script). |
| `vel` | [x,y,z] | [0,0,0] | Current velocity. |
| `ignore` | list | none | Tags it passes through. |

### rig

Adjusts the skeleton of a mesh with bones, on top of its animation.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `pose` | object | none | {bone: [x, y, z]} extra turn in degrees. |
| `look` | object | none | {bone: target} turns a bone, such as the head, to face an entity or [x, y, z]. |
| `reach` | object | none | {bone: target} bends a limb so that its last bone, such as hand_r or foot_l, touches an entity or [x, y, z]. |

### attach

Makes this child follow a bone of its parent: a sword in a hand, a hat, a hit zone.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `bone` | text | none | Bone name. pos and rot are then relative to that joint. |

### zone

A place where other forces are at work: water, wind, a current, an updraft, weightlessness, a magnet. Add a trigger body as well to hear about what enters.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `kind` | field\|water | "field" | water: things float in it or sink, characters swim, and what is over it is dry. field: only the forces below. |
| `shape` | box\|sphere | "box" | A box turns with its entity; the top of water is the top of the box. |
| `size` | [x,y,z] | [0,0,0] | Full extents; zeros mean copy the mesh/sprite. |
| `density` | number | 2 | Water: kilograms per cubic unit that it holds up. A body lighter than this for its size floats: 1 kg in a cube of 1 is half under. A heavier one sinks. |
| `drag` | number | none | Slow-down per second, and how firmly flow takes things along. Default: 2 in water, 0 elsewhere. |
| `flow` | [x,y,z] | [0,0,0] | Velocity of the water or wind itself. Needs drag to carry bodies. |
| `push` | [x,y,z] | [0,0,0] | Acceleration whatever the mass, units/second squared: [0, 40, 0] is an updraft. Walking characters brace against a push from the side. |
| `pull` | number | 0 | Acceleration towards the middle; negative pushes away. |
| `gravity` | number | 1 | Gravity multiplier: 0 weightless, -1 upside down. |
| `only` | list | none | Acts only on things with one of these tags. Empty: on everything that is dynamic or a character. |

### car

Drives this dynamic body on its wheels, which are children with a wheel component. Forward is +z, in 2D +x.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `speed` | number | 20 | Top speed, units/second. |
| `reverse` | number | 6 | Top speed backwards. |
| `accel` | number | 10 | How fast it gains speed, units/second squared. |
| `brake` | number | 20 | How fast it loses speed when braking. |
| `steer` | number | 32 | How far the wheels turn, in degrees. Less at speed. |
| `lean` | number | 0.3 | How much it leans in bends and under braking: 0 never tips over, 1 is as real and turns over easily. |
| `control` | input\|script | "input" | input: the move action drives it (up is gas, down brakes and reverses, left and right steer; in 2D right is gas) and jump is the handbrake. script: you set gas, turn and hold. |
| `player` | integer | 1 | Whose inputs drive it, in games for several players. |
| `gas` | number | 0 | -1 backwards or brake .. 1 full (control: script). |
| `turn` | number | 0 | -1 left .. 1 right (control: script). |
| `hold` | true\|false | false | Handbrake (control: script). |

### wheel

A wheel of the parent, which needs a dynamic body: a spring that holds it up, rolls and grips. It finds the ground by itself, so give it no body. Its pos is where it stands when the car is at rest. Turn a cylinder with "rot": [0, 0, 90].

| Field | Type | Default | Meaning |
|---|---|---|---|
| `radius` | number | 0 | 0 is half of the largest side of its mesh or sprite. |
| `travel` | number | 0.3 | How far it can move up and down. |
| `stiff` | number | 2.5 | Spring frequency in Hz: 1.5 soft, 4 racing. |
| `damp` | number | 0.6 | How soon it stops bobbing: 0 never, 1 at once. |
| `grip` | number | 1 | Hold on the ground, 0 none. The friction of the ground counts as well: 0 is ice. |
| `drive` | true\|false | true | The engine turns it. |
| `steer` | number | none | Share of the steering: 1 turns with it, 0 stays straight, -1 turns the other way. Default: 1 in front of the middle, 0 behind. |

### joint

Connects this dynamic body to another one, or to the world.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `kind` | ball\|hinge\|fixed\|rope\|spring | "ball" | ball: free pivot. hinge: rotates about axis. fixed: welded. rope: maximum length. spring: elastic length. |
| `to` | entity name | none | Entity to attach to; empty pins to the world. |
| `anchor` | [x,y,z] | [0,0,0] | Pivot, relative to this entity. |
| `toAnchor` | value | none | Attachment point on the other entity (or in the world). Default: wherever anchor is at the start. |
| `axis` | [x,y,z] | [0,0,1] | Hinge axis, local. |
| `length` | number | 0 | Rope/spring rest length; 0 uses the starting distance. |
| `stiff` | number | 4 | Spring frequency in Hz. |
| `damp` | number | 0.4 | Spring damping ratio. |
| `limits` | list | none | [min, max] hinge angle in degrees. |
| `motor` | number | 0 | Hinge motor speed, degrees/second. Needs torque as well. |
| `torque` | number | 0 | Maximum motor torque; 0 turns the motor off. |

### mover

Moves along a path or spins, no script needed. For platforms, doors, hazards. Add a kinematic body to carry things.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `path` | list | none | Offsets from the starting position, e.g. [[0,0,0],[4,0,0]]. |
| `speed` | number | 2 | Units/second. |
| `mode` | pingpong\|loop\|once | "pingpong" | What happens at the end. |
| `wait` | number | 0 | Pause at each point, seconds. |
| `spin` | [x,y,z] | [0,0,0] | Degrees/second about x, y, z. |

### nav

Pathfinding agent: walks around obstacles to a target. Drives a character if present, otherwise moves pos.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `target` | entity name | none | Entity name or [x, y, z]. Empty stands still. |
| `speed` | number | 3 | Used without a character. |
| `stop` | number | 0.6 | Stop this far away. |
| `sight` | number | 0 | Only chase within this distance; 0 is unlimited. |
| `radius` | number | 0.4 | Clearance kept from walls. |

### animator

Plays animation clips on this entity and its children.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `play` | clip name | none | Clip playing now: one of yours, or a built-in move for figures. |
| `over` | clip name | none | A second clip on top that moves only the bones it has tracks for, such as a punch while running. One that does not loop lets go when it ends. |
| `speed` | number | 1 | Playback rate. |
| `fade` | number | 0.15 | Crossfade seconds when the clip changes. |
| `rules` | list | none | [{when: "speed > 0.1 && grounded", play: "run"}, ...]. First match wins. Variables: speed, vy, grounded, swimming, state (this entity's script state), vars. |

### scatter

Draws the mesh or sprite of this entity many times, spread over the ground below: grass, flowers, pebbles. For the eye only: copies have no body and cost no simulation state. Keep the entity still, because they are laid out anew whenever it or the ground moves.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `count` | integer | 200 | How many. Those that find no suitable ground are left out. |
| `area` | [x,y,z] | [20,10,20] | Size of the box around this entity that they are in. They come down from its top onto static bodies and tilemaps. |
| `on` | text | none | Only on ground with this tag; without it they also land on roofs and rocks. |
| `steep` | number | 40 | Steepest ground they stand on, in degrees. |
| `scale` | [x,y] | [0.8,1.25] | Smallest and largest, times the size of the mesh or sprite. |
| `gap` | number | 0 | At least so far apart, in metres. |
| `patches` | number | 0 | 0 evenly spread .. 1 in patches with bare ground between them. |
| `lean` | number | 0 | 0 upright .. 1 square to the ground. |
| `turn` | true\|false | true | Each is turned another way (3D). |
| `sink` | number | 0 | How deep they stand in the ground, in metres. |
| `far` | number | 60 | None are drawn farther from the camera than this, and they thin out before; 0 draws all. |
| `seed` | integer | 1 | Another number gives another arrangement. |

### particles

Particle emitter. Purely visual and computed from the clock, so it costs no simulation state.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `rate` | number | 20 | Particles per second (continuous). |
| `burst` | integer | 0 | Emit this many at once when the entity appears, instead of rate. |
| `life` | number | 1 | Seconds each particle lives. |
| `speed` | number | 2 | Starting speed. |
| `dir` | [x,y,z] | [0,1,0] | Main direction. |
| `spread` | number | 0.5 | 0 straight .. 1 every direction. |
| `area` | [x,y,z] | [0,0,0] | Size of the box particles start in. |
| `gravity` | [x,y,z] | [0,0,0] | Acceleration. |
| `size` | [x,y] | [0.2,0] | Start and end size. |
| `colors` | value | ["#ffffff","#ffffff"] | [start, end] colours. |
| `glow` | number | 1 | Self-illumination. |
| `on` | true\|false | true | Emitting. |

### trail

A ribbon along the way this entity has come: sword swings, tyre tracks, rockets. Put it on a child to have it start there. It vanishes with its entity.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `time` | number | 0.5 | Seconds until a place is forgotten: how long the ribbon is. |
| `width` | [x,y] | [0.3,0] | [at the entity, at the end]. |
| `colors` | value | ["#ffffff","#ffffff"] | [at the entity, at the end] colours. |
| `glow` | number | 1 | Self-illumination. |
| `opacity` | number | 1 | 0..1 |
| `soft` | true\|false | true | Blurred edges and an end that fades. false is a clear-cut stripe. |
| `flat` | true\|false | false | Lies on the ground like a tyre track instead of facing the camera (3D). |
| `on` | true\|false | true | Drawing. What is there already fades when you switch it off. |

### sound

Plays a sound asset when the entity appears.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `play` | sound name | none | Sound asset. |
| `loop` | true\|false | false | Repeat. |
| `volume` | number | 1 | 0..1 |
| `pitch` | number | 1 | 2 is an octave higher and twice as fast, 0.5 an octave lower. A script can change it while the sound goes on, such as for an engine. |
| `range` | number | 0 | Fades out over this distance from what the camera follows, or from the camera itself; 0 plays everywhere. |

### life

Destroys the entity after a time.

| Field | Type | Default | Meaning |
|---|---|---|---|
| `seconds` | number | 1 | Time to live. |

### ui

Screen-space interface element. Sizes are in design pixels (config.size).

| Field | Type | Default | Meaning |
|---|---|---|---|
| `kind` | text\|bar\|panel\|button\|image\|toggle\|slider\|choice\|field | "text" | A button emits an event named after its entity when pressed: on.start(self, w), also for menu/start. toggle (a switch), slider, choice (one of several options) and field (a line to type in) emit theirs with the new value: on.volume(self, w, value). |
| `text` | text | none | Text, or what stands in front of a control. {name} inserts w.vars.name, e.g. "Score {score}", and {saved.best} what is in w.saved. In games for several, {you} is the number of whoever is looking, also in {score.you}. |
| `player` | integer | 0 | Only this player sees it; 0 is everybody. |
| `anchor` | top-left\|top\|top-right\|left\|center\|right\|bottom-left\|bottom\|bottom-right | "top-left" | Screen corner or edge it sticks to. |
| `offset` | [x,y] | none | Pixels inward from the anchor. Default: 16 from an edge, 0 where centred, 8 above a followed entity. |
| `size` | [x,y] | [0,0] | Pixels; 0 fits the text. |
| `font` | number | 20 | Text height in pixels. |
| `color` | colour | "#ffffff" | Text or bar colour. |
| `back` | value | none | Background colour; empty is none. |
| `image` | sprite name | none | Image to draw (kind: image). |
| `accent` | colour | "#ffc857" | Colour of what is set: a switch that is on, the filled part of a slider, and the frame around what the keys have chosen. |
| `value` | value | 0 | Bar: how much of it is full. Toggle, slider, choice, field: what it is set to. A number, or the name of a w.vars entry such as "health", which controls change. "saved.volume" is in w.saved, so it lasts until the next visit. |
| `max` | value | none | Value of a full bar or of a slider at its end: a number or the name of a w.vars entry; 1 if left out. For a field, how many letters it takes: 24 if left out, at most 200. |
| `min` | number | 0 | Value of a slider at its beginning. |
| `step` | number | 0 | A slider goes in steps of this size; 0 is any value. |
| `options` | value | none | What a choice offers: ["easy", "normal", "hard"], or {"en": "English", "de": "Deutsch"} to show something else than the value. What is shown can be "@hard", the name of a text in texts/. |
| `stack` | none\|column\|row | "none" | Lay the children that have a ui one below the other (column) or side by side (row), and make this as large as they need. In a stack, anchor only says to which side a text goes, and offset nothing. Hiding a stack hides what is in it. |
| `gap` | number | 8 | Pixels between the children in a stack. |
| `menu` | true\|false | false | For a stack: while it shows, arrow keys, Enter, Space and gamepads choose and press what is in it instead of playing. In a paused game they always do. |
| `follow` | entity name | none | Entity to float above, instead of an anchor. |
| `order` | integer | 0 | Draw order. |
| `visible` | true\|false | true | Shown. |
