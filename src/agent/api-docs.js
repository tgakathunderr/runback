/** Documentation for the `w` object, in one place. Printed by the guide. */
export const API_DOCS = [
  ['Finding things', [
    ['w.get(name)', 'entity by name (children are "parent/child"), or null'],
    ['w.all(tag?)', 'every entity with that tag, prefab name or component; all of them without an argument'],
    ['w.near(pos, radius, tag?)', 'entities within radius, nearest first'],
    ['w.raycast(from, dir, max?, {ignore, tag, triggers}?)', '{entity, point, normal, dist} or null. ignore takes entities or tags'],
    ['w.overlap(pos, radius, tag?)', 'entities whose collider touches a sphere'],
    ['w.path(from, to, radius?)', 'waypoints around obstacles, or null'],
    ['w.aim(height?)', 'world point under the pointer: on the plane y=height in 3D, on the scene in 2D']]],
  ['Changing the world', [
    ['w.spawn(prefabOrDef, overrides?, name?)', 'create an entity: w.spawn("bullet", {pos: self.pos, body: {vel: [9,0,0]}})'],
    ['w.destroy(entity)', 'remove it and its children at the end of the tick'],
    ['w.tween(entity, "path", to, seconds, ease?, thenEvent?)', 'animate any number or vector: "pos", "scale", "sprite.opacity". Eases: linear in out inOut back bounce step'],
    ['w.load(scene)', 'switch scene (or restart this one) at the end of the tick. The vars written in that scene start fresh, all other w.vars carry over'],
    ['w.win(message?) / w.lose(message?)', 'set the outcome that tests, whatif and explore look for'],
    ['w.outcome, w.message', '"win", "lose" or null, and the message that came with it, for an end screen'],
    ['w.vars', 'game-wide data such as score; UI text reads it with {name}'],
    ['w.saved', 'plain data that is still there the next time this person plays: w.saved.best = Math.max(w.saved.best ?? 0, score). It starts as {} and survives w.load'],
    ['w.gravity', '[x, y, z]; assign a number or a vector to change it, e.g. w.gravity = 10 to fall upward']]],
  ['Events', [
    ['w.emit(name, data?)', "call every script's on.name(self, w, data)"],
    ['entity.send(name, data?)', "call only that entity's on.name"],
    ['w.after(seconds, name, data?)', "call this entity's own on.name later"],
    ['w.sound(name, {volume, pitch, pos, range}?)', 'play a sound asset. pitch 2 is an octave higher and twice as fast. With pos it comes from there and fades out over range (30). One that loops plays until the scene ends, or until w.sound(name, {volume: 0})'],
    ['w.log(...values)', 'write to the log you read back from play']]],
  ['Input and time', [
    ['w.pressed(action) / w.held(action) / w.released(action)', 'went down this tick / is down / went up this tick'],
    ['w.axis(action)', '[x, y] of a directional action such as "move"'],
    ['w.player(n)', 'the same for one of several players: w.player(2).pressed("jump"), .held, .released, .axis, .aim'],
    ['w.players', 'numbers of the players who are here, e.g. [1, 2]. on.joined(self, w, n) and on.left(self, w, n) tell you when that changes'],
    ['w.time, w.tick, w.dt', 'seconds, ticks, seconds per tick. w.time stands still while the game is paused, w.tick counts on'],
    ['w.speed', 'how fast time passes for the person who plays: 0.3 is slow motion, 1 normal, 0.05 to 4. Nothing else changes: ticks, w.after and plans count game time, so w.after(1 * w.speed, "normal") comes after one real second. A new scene starts at 1, and online games always run at 1'],
    ['w.paused', 'true from the next tick on: nothing moves, w.after and tweens wait, and scripts get paused(self, w) instead of update and late. Buttons and other controls still work, so on.resume(self, w) can set it to false again']]],
  ['Randomness (repeatable)', [
    ['w.random() / w.range(a, b) / w.int(a, b) / w.pick(list) / w.chance(p)', 'seeded; Math.random() works too and uses the same seed']]],
  ['Vectors', [
    ['v.add(a, b) sub mul cross, scale(a, s), norm(a), lerp(a, b, t)', 'return a new vector, e.g. v.scale(v.norm(v.sub(a, b)), 5)'],
    ['v.dot(a, b) dist flat, len(a)', 'return a number. flat(a, b) is the distance without height'],
    ['clamp lerp damp quat', 'clamp(x, lo, hi), lerp(a, b, t), damp(rate, dt), quaternion helpers']]],
];
