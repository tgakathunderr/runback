# Working on the Runback engine

This file is for changing the engine. To make a game with it, run `node bin/runback.js guide`.

## Layout

| Folder | What it holds |
|---|---|
| `src/core` | World, components and their schema, scripts, input plans, the fixed-step simulation, deterministic math. `controls.js` is what menus are made of: what a control is set to and how a press changes it. `texts.js` checks languages, `lint.js` finds mistakes in scripts before they run. `areas.js` reads the layout of a large world, `streaming.js` lets its areas come and go |
| `src/physics` | Shapes, collision, solver, character controller. `near.js` finds what is close enough to touch, `boxes.js` is the short way for two boxes, `parts.js` makes bodies of several shapes and finds out how they balance, `wheels.js` drives cars, `zones.js` is water, wind and other forces |
| `src/systems` | Movers, tweens, animators, cameras, navigation, `trails.js` |
| `src/assets` | Meshes, sprites and sounds from their descriptions. `simpler.js` makes the versions of a mesh for far away, `finer.js` those that a formula can bend. `paint.js` translates formulas for surfaces into a function and into shader code |
| `src/render` | `frame.js` describes a picture as data; `soft.js` and `webgl.js` both draw from it. `voxels.js` sorts surfaces into cells, `bounce.js` works out the light they pass on. `mirror.js` holds the numbers for reflections, `soft-mirror.js` and `glsl.js` the two versions of the steps. `text.js` chooses languages and breaks lines, `batch.js` decides what is drawn together. `soft-paint.js` works out formulas for the software renderer, `webgl-program.js` has shaders translated on the side. `scatter.js` puts many copies on the ground. `ui.js` lays out the interface, `menu.js` finds controls in it |
| `src/net` | Online play: the room that orders everybody's inputs, a player's side with rollback, a rehearsal without a network |
| `src/agent` | Timeline (rewind, branches), observation, explorer, checks, the profiler, the manual |
| `src/node` | Project files, sessions, command line, MCP server, studio server, multiplayer host, importers. `library.js` finds and copies the ready-made things in `library/`, `showcase.js` draws them side by side. `desk.js` reads, tries and writes files for the studio, `history.js` is undo and redo for it, `prove.js` tries changed files before they count. `bundle.js` makes the web page; `builds.js`, `shells.js`, `xcode.js` and `packs.js` wrap it for other systems |
| `src/web` | Player and studio pages, online lobby, sound output, saved games. `controls.js` turns keys, touch and gamepads into inputs, `chooser.js` works menus with them, `line.js` is for writing in a field. `own.js` keeps volume and language apart for each person in an online game. The scene editor: `queue.js` sends changes one after the other, `source.js` finds which line of which file a thing comes from, `gizmo.js` does the geometry of dragging, `panel.js` turns the schema into fields, `together.js` changes several things at once (these five know nothing of the page and have tests); `arrange.js`, `fields.js` and `editor.js` put them on it. The file editor: `ink.js`, `past.js`, `pixels.js`, `words.js` and `sample.js` are its parts without a page; `paper.js`, `painter.js`, `showing.js`, `filing.js` and `picking.js` are what one sees |
| `library` | Ready-made things: an ordinary project, and `library.json`, which says what each is |

`src/core`, `src/physics`, `src/systems`, `src/assets`, `src/render`, `src/net` and `src/agent` must run unchanged in Node and in browsers: no Node imports there.

## Rules that must not break

1. **Determinism.** Use the functions in `src/core/math.js`, never `Math.sin`, `Math.pow`, `Math.random` or the clock, in anything that affects the world. Break ties by entity id.
2. **All state is in the snapshot.** Anything that influences the next tick must be plain data on the world. A cache may make a result faster, never different.
3. **One schema.** Component fields are defined once in `src/core/components.js`. Validation, hints, defaults and the manual all read it. Document a field there and run `npm run docs`.
4. **Errors teach.** Say what was wrong, where, and what to write instead. Never swallow one silently.
5. **Time that waits is `w.clock`.** Timers, tweens and everything else that takes a while count in `w.clock`, not `w.tick`, so that a pause changes nothing.
6. **No dependencies and no build step.** The exporter joins the engine's files itself, so write one name per `export const` and don't import in circles.
7. **Two renderers, one frame.** A visual feature goes into `frame.js` and both renderers, or an agent and a player will see different games.

## Before you finish

```sh
npm test
npm run docs
node bin/runback.js check --project examples/emberwood
node bin/runback.js check --project examples/lighthouse
node bin/runback.js check --project examples/wrecking-pier
node bin/runback.js check --project examples/two-lanterns
node bin/runback.js check --project examples/night-post
node bin/runback.js check --project examples/last-ferry
```

A physics change can alter how the saved winning runs in the examples play out. If one fails and the change is intended, find a new one with `runback explore --save <test>`.
