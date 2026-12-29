# Getting started

This makes a small 2D game: a hero, a coin and a flag to reach. Then it proves that the level can be won and turns it into a file you can send to someone.

You need [Node 22 or newer](https://nodejs.org). Install Runback:

```sh
npm install -g https://github.com/tgakathunderr/runback/archive/refs/tags/v0.1.0-beta.tar.gz
```

If PowerShell says that running scripts is disabled, write `runback.cmd` instead of `runback`. If you downloaded the [ZIP](https://github.com/tgakathunderr/runback/archive/refs/tags/v0.1.0-beta.zip) instead, open a terminal in its folder and write `node bin/runback.js` instead of `runback`.

## 1. Make a project

```sh
runback new my-game --kind 2d
```

Without `--kind 2d` you get a 3D project. The name of an example, such as `--kind emberwood`, gives you a finished game to change.

## 2. Let an agent work on it

Open your AI agent in the `my-game` folder. The project already contains what it needs:

- `.mcp.json` gives it the Runback tools.
- `AGENTS.md` tells it how to begin.

Then say what you want, for example: *"Add an enemy that patrols the platform, and prove that the level can still be won."*

`.mcp.json` holds the path where Runback is installed. If you move or delete that folder, change the path there.

The rest of this page does by hand what an agent would do. Run the commands in the folder that contains `my-game`.

## 3. Take ready-made things

```sh
runback take coin_2d flag_2d score --project my-game
```

`library` lists everything there is, and `library coin` searches it.

## 4. Put them in the level

Open `my-game/scenes/main.json` and add these to `"entities"`, after `"cam"`. Remember the comma between entries.

```json
"coin": {"prefab": "coin_2d", "pos": [6, 1.6]},
"flag": {"prefab": "flag_2d", "pos": [15, 1.9]},
"score": {"prefab": "score"}
```

## 5. Look at it

```sh
runback studio --project my-game
```

This prints an address to open in a browser. There you can play, move back and forth in time, and drag things around. Stop it with Ctrl+C.

## 6. Prove that the level can be won

```sh
runback explore --save beatable --project my-game
```

The engine searches for button presses that reach the flag, replays them to be sure, and saves them as a test:

```
found a way (4.18s of play, verified by replaying it) after 24 situations, 1023 ticks in 0.95s
play: right:94 left+jump:8 jump:10 left+jump:40 right:47 right+jump:40 right:12
saved as tests/beatable.json
```

From now on, `check` tells you if a change makes the level impossible:

```sh
runback check --project my-game
```

## 7. Give it to people

```sh
runback export --project my-game
```

This writes `my-game/dist/index.html`, the whole game in one file. Open it in a browser, or put it on any web host. For other systems see [Building a game](building.md).

## Where to go next

- `runback guide` lists the topics of the manual, and `guide paint` or `guide body` opens one. All of it is in [manual.md](manual.md).
- `runback help` lists every command.
- The [examples](../examples) are complete games to read and to change.
