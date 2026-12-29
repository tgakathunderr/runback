# Runback

A game engine whose user is an AI agent.

> **Version 0.1.0-beta.** Games for the web and Windows work and are tested, so far only in Microsoft Edge. Builds for Mac, Linux, Android and iPhone are experimental. File formats and commands may still change.

Unity and Unreal are built around a person looking at an editor. In Runback the agent comes first: it builds the game by changing small text files, plays it by writing down button presses, sees it through pictures or text maps, and rewinds it when something goes wrong. A person can join in on a local web page: watch, play, scrub through time, and move things around by hand.

It has 3D and 2D rendering with light that bounces between surfaces, worlds too large to load at once, physics, cars, water and wind, animated characters, pathfinding, particles, sound, menus, an interface in several languages, online multiplayer, saved games, scripting, tests, a profiler, and builds for the web, Windows, Mac, Linux, Android and iPhone. It is plain JavaScript with **no dependencies and no build step**. The whole engine is about 1.2 MB of source, and a finished game is a single HTML file from about 390 KB (142 KB gzipped).

![Two people with lanterns stand on glowing plates in a torch-lit abbey, holding a gate open](docs/img/two-lanterns.png)

## What makes it different

The simulation is **deterministic**: the same scene, seed and inputs always give the same result, down to the last bit. Everything else follows from that.

| An agent can | Because |
|---|---|
| **Rewind** to any tick, fix a script, and replay the very same moment with the new code | A run is only a scene, a seed and a list of inputs |
| **Branch**: try another future without losing the first one | Whole worlds can be copied and restored |
| **Compare** several inputs from one moment (`whatif`) | Restoring is cheap |
| **Prove a level can be won** (`explore`), and keep the proof as a test | The engine searches for a winning input list and replays it before reporting it |
| **Trust a green check** | `check` validates every file, plays at random looking for crashes, and verifies that a rewound game replays identically |
| **Make a game for several people** without writing network code | Everybody's inputs go into the same simulation, and a late one is corrected by going back and replaying |
| **Rewind a match** that real people played online | A match, too, is only a list of inputs |

## Start

You need [Node 22 or newer](https://nodejs.org). Install Runback with one command, then make a project in any folder:

```sh
npm install -g https://github.com/tgakathunderr/runback/archive/refs/tags/v0.1.0-beta.tar.gz
runback new my-game --kind 2d
```

Then open your agent in `my-game`. The folder contains an `.mcp.json` that gives it the Runback tools and an `AGENTS.md` that tells it how to begin. Agents without MCP can use the same commands in a shell; `runback help` lists them.

If PowerShell says that running scripts is disabled, write `runback.cmd` instead of `runback`.

**Without installing:** [download the ZIP](https://github.com/tgakathunderr/runback/archive/refs/tags/v0.1.0-beta.zip) and unpack it, or clone this repository. Then open a terminal in that folder and write `node bin/runback.js` wherever this page says `runback`.

[Getting started](docs/getting-started.md) leads you from an empty folder to a finished small game.

To watch, to play the game yourself, or to arrange its scenes with the mouse:

```sh
runback studio --project my-game
```

![The studio while arranging a scene: a crate with handles to move it, and its fields beside the picture](docs/img/studio.jpg)

**Arrange the scene** turns the picture into an editor. Drag things around, one or several at once, turn and resize them, paint tiles, add prefabs, and change any field beside the picture, for one thing or for every copy of its prefab. All of it goes into the same text files the agent works on, passes the same checks, and can be undone. The recorded run then replays in the changed level.

**Open the files** edits everything else the game is made of: scripts and texts with colours and with their mistakes marked as you type, pictures pixel by pixel, and models, prefabs, animations and sounds next to a live view of them. Nothing is saved that would break the game, and nobody's work is written over: if the agent changed a file in the meantime, you hear of it.

### Ready-made things

The engine comes with a library of about 250 plants, buildings, props, heroes, enemies, vehicles, effects, textures, skies, menus, sounds and behaviours. All of them are ordinary project files that are copied into the game and can be changed freely.

![Some of the library side by side: trees, a windmill, a knight, a wolf, vehicles, a chest, a portal](docs/img/library.png)

```sh
runback library tree
runback take hero coin chest flag --project my-game
```

An agent does the same with the tool `library`, and in the studio they are under **Add**.

### Materials and meadows

A material is a line of text, not a program for the graphics card. Each formula is worked out at every point of the picture, and `scatter` spreads copies of anything over the ground below:

```json
"boulder": {"mesh": {"shape": "rock", "paint": {"color": "mix(c, #55702f, smooth(0.5, 0.8, ny + clouds(x * 2, y * 2, z * 2) - 0.5))"}}},
"grass": {"mesh": {"shape": "tuft", "paint": {"move": "vec(0.1, 0, 0) * y * y * sin(t * 2 + wx)"}}, "scatter": {"count": 2500, "area": [36, 12, 36]}}
```

![A meadow: glowing lava, a force field, a slime that burns away, moss on a boulder, grass in the wind](docs/img/formulas.png)

A mistake in a formula is found before the game starts, with a hint about what to write instead. `runback guide paint` has the words and a dozen recipes.

You can start from a finished game instead: `--kind emberwood`, `--kind lighthouse`, `--kind wrecking-pier`, `--kind two-lanterns`, `--kind night-post` or `--kind last-ferry`.

To give the game to people, `export` makes one HTML file. `--as app`, `windows`, `mac`, `linux`, `android` or `ios` makes the other kinds. The last four are experimental; see [Building a game](docs/building.md).

```sh
runback export --as windows --project my-game
```

To play a game for several people online, `host` serves it. Someone opens a room and shares the link:

```sh
runback host --project my-game
```

## A real session

This is the 2D starter after adding a few platforms and a flag that calls `w.win()`. A mistake changes nothing and explains itself:

```
$ runback edit '[{"file": "scenes/main.json", "set": {"entities.hero.character.jmp": 4}}]'
error: nothing was changed, because this would break:
scenes/main.json.entities.hero.character.jmp: character has no field "jmp": did you mean "jump"?
```

Seeing without spending tokens on an image:

```
$ runback look --map
front view: x -1.2 to 21.2 left to right, y 5.1 to 0.2 top to bottom, 1 char = 0.35 x 0.7
                                                     f
                                                     f
                                           ############
                             ######
         @@@   ########
         @@@   ########
   ##################     ###################################
f flag  # map  @ hero
```

Comparing two ideas from the same moment:

```
$ runback whatif "right:60" "right+jump:20 right:40"
from tick 40 (nothing below has happened yet)
1. right:60
   60 ticks: hero [3.6, 1.45] grounded
2. right+jump:20 right:40
   60 ticks: hero [8.04, 2.23] airborne
   t85 hit map <> hero at 6.39
```

Proving the level can be beaten, and keeping the proof:

```
$ runback explore --save beatable
found a way (4.17s of play, verified by replaying it) after 178 situations, 17565 ticks in 0.43s
play: left+jump:24 right+jump:14 right:22 right+jump:40 right:24 left:14 ...
saved as tests/beatable.json
```

Later, someone lowers the jump height, and the proof fails:

```
$ runback check
FAIL
test beatable: FAIL
  step 1: expected w.outcome === 'win', but w.outcome is null at tick 290
```

## What is in the engine

| Area | Included |
|---|---|
| Scenes | Entities with components, nested prefabs with overrides, parents and children, tags, several scenes |
| Large worlds | Scenes laid out in areas, up to 40,000 of them, as a list or a text map. Only those near a player exist; what happened in the others is remembered. Rewinding and proofs work across all of it |
| Physics | Rigid bodies (box, sphere, capsule, cylinder, cone, wedge, convex hull, several parts such as a table or a bucket, static triangle mesh), stable stacking, heaps that come to rest, friction and bounce, sensors, joints, moving platforms, one-way platforms, ray casts |
| Characters | Walking, jumping, swimming, slopes, steps, riding platforms, coyote time and jump buffering |
| Cars | Wheels with springs and grip, steering, brakes, handbrake, trailers, anything from a van to a cart |
| Water, wind and other forces | Zones in which things float, sink, drift, fall upwards, weigh nothing or are pulled to a point |
| Rendering | WebGL2 with metal and rough materials, textures, normal maps, sun and spotlight shadows, up to 24 lights, bounced light (global illumination) that follows changes while the game runs, sky, floors and water that reflect what is in the picture, simpler models far away, bloom, ambient occlusion, film tone, fog, transparency, sprites, tilemaps, particles, trails, sliding textures, materials written as formulas, thousands of blades of grass that sway. The same frame description drives a software renderer, so an agent sees what a player sees without a GPU |
| Animation | Key-framed clips on any property, blending, rule-driven animators, tweens |
| Skeletons | One-line human figures with a skeleton and 18 built-in moves, smooth skinning, layered clips, clip events, items held in a hand, reaching and looking |
| Navigation | Paths around obstacles, agents that chase a target |
| Multiplayer | Up to 8 players at one device or online, in rooms with a link. Your own inputs act at once; the rest is predicted and corrected. A player who drifts out of step is noticed and brought back |
| Menus and pausing | Buttons, sliders, switches, choices and text fields that arrange themselves in columns and rows and work with mouse, touch, keys and gamepad. An agent uses the same ones by writing `press(menu/volume=0.5)`. A pause stops the world and changes nothing about how the run goes on |
| Languages | The game's texts in one small file per language, with plurals. Players get their own; `check` finds what is missing or too long for its place |
| Saved games | `w.saved` keeps progress and records between visits, and tests can start from a given save |
| Sound | Effects and tunes described in a few numbers or notes, or recordings (MP3, OGG, WAV, M4A). Sounds can have a place in the world |
| Assets | Models from parts, lathe profiles or height maps that can be painted, or imported from glTF with textures, skeletons and clips; pixel art as text, PNG, procedural patterns |
| Builds | Web page, installable web app that works offline, Windows `.exe`. Experimental: Mac app, Linux program, Android Studio project, Xcode project for iPhone and iPad |
| Input | Keyboard, mouse, touch, gamepad, all reduced to the same named actions an agent presses |
| Scripts | Plain JavaScript modules with hooks such as `update`, `onHit` and `onEnter` |
| Library | About 250 ready-made things to copy into a game: plants, buildings, props, pickups, doors, heroes, enemies, vehicles, effects, textures, skies, 2D art, menus, sounds, music and behaviour |
| Tools | Command line, MCP server, studio with timeline, branches, a scene editor and an editor for every kind of file, tests, a profiler that names the slow script, a multiplayer host |

The manual is written for agents and generated from the engine's own schema, so it can't describe a field that doesn't exist: run `runback guide`, or read [docs/manual.md](docs/manual.md).

## The examples

| | |
|---|---|
| ![Emberwood](docs/img/emberwood.png) | **Emberwood** is a 2D platformer with two levels, patrolling enemies and pixel art written as text. |
| ![Lighthouse](docs/img/lighthouse.png) | **Lighthouse** is a 3D maze with drones that hunt the player, crates, pressure plates and gates. |
| ![Wrecking Pier](docs/img/wrecking-pier.png) | **Wrecking Pier** is a physics puzzle: swing a ball on a rope, let go, and knock the blocks into the sea. |
| ![Two Lanterns](docs/img/two-lanterns.png) | **Two Lanterns** is a night-time puzzle for two people, at one keyboard or online: hold gates open for each other and ring the bell together. It remembers your best time. |
| ![Night Post](docs/img/night-post.png) | **Night Post** is a walk through a square kilometre of snow at night. Bring three letters to dark houses before you freeze. The glow of windows and fires lights the snow around them. Escape opens a pause menu. |
| ![Last Ferry](docs/img/last-ferry.png) | **Last Ferry** is a drive round an island in a delivery van: three parcels to three farms, then onto the ferry before it leaves. It speaks English, German, French and Spanish. |

Every level ships with a winning run, saved as a test. The explorer found those of the first three games by itself. The others need goals along the way: Two Lanterns was played by an agent, step by step, and the routes through Night Post and Last Ferry were found by small scripts that steer from door to door and along the road.

## Limits

Runback has a part for each of the main jobs that Unity and Unreal do, but those engines go much deeper in most of them. The differences that matter most:

- **It doesn't look like a film.** Bounced light is soft and coarse: it is worked out in cells of half a metre to one and a half, only things that stand still pass it on, and a little can leak where walls only touch at a corner. Reflections show only what is in the picture; for the rest, such as the back of things, they show the sky. There is no ray tracing. Distant models get simpler, but they never merge into one, so a view over a whole city needs fog.
- **There is a limit to what can happen in one place.** Measured on one laptop, with 16.7 ms available per tick at 60 ticks a second: 100 animated people take about 5 ms, 5,000 pieces of scenery 4 ms, a thousand balls that roll and collide 8 ms, a pit full of 500 tumbling boxes 10 to 11 ms, and one full of a thousand balls 11 to 14 ms. 700 boxes take 15 to 16 ms, which is the limit, and a thousand in one pit take 23 to 24 ms until they settle, which is too much. Things that have come to rest cost almost nothing. A world of 40,000 areas with 2.4 million things keeps about a thousand of them in memory and takes 1 to 2 ms, up to 7 when areas come and go, and about 0.1 s in its very first tick.
- **No console builds.** PlayStation, Switch and Xbox need development kits that only their makers can license to you.
- **Some builds are untested on real devices.** The web page, the web app and the Windows program were run, in Microsoft Edge only: not yet in Firefox or Safari, on a phone, or with a real gamepad. For Linux and Mac, the start scripts were run in a shell on Windows with a stand-in for the browser, and the page they hand over was run in a real one, but nobody has started them on a Linux desktop or a Mac yet. The Android and iPhone projects were only checked for correct structure: nobody has compiled them yet. No program is signed, so systems warn before the first start.
- **Triangle-mesh colliders are for scenery only.** Moving bodies use primitive or convex shapes, or up to 64 of them together (`"shape": "parts"`). An imported model that moves collides as one solid shape around it.
- **The studio is not a modelling program.** It edits every kind of file, but a finely shaped model or a recorded performance comes from Blender or the like, as glTF. The library is a start, in one plain style; there is no store with thousands of assets from other people.
- **Scripts are not sandboxed.** A project's scripts run with the same rights as any other program you start, as in other engines. Don't open projects you don't trust. The studio answers only to your own computer, but trusts everybody who is signed in to it.
- **The explorer is a search, not an oracle.** A plan it finds is proof. Finding nothing in the time you gave it isn't proof that there is no way.

## Working on the engine

See [AGENTS.md](AGENTS.md). `npm test` runs the tests, `npm run coverage` measures them and `npm run docs` rebuilds the manual. [CHANGELOG.md](CHANGELOG.md) says what each version brought.

The search in `explore` follows the idea of [Go-Explore](https://arxiv.org/abs/2004.12919) (Ecoffet et al., 2021): remember every distinct situation, return to it exactly, and branch from there.

[MIT licence](LICENSE).
