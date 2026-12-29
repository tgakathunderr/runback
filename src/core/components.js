import { f, checkField, hint } from './schema.js';
import { CLIP_NAMES } from '../assets/moves.js';
import { boneNames } from '../assets/figure.js';
import { PAINT, checkPaint } from '../assets/paint.js';

export const PRIMITIVES = ['box', 'sphere', 'capsule', 'cylinder', 'cone', 'wedge', 'plane', 'torus'];
const LOCKS = ['px', 'py', 'pz', 'rx', 'ry', 'rz'];
export const ANCHORS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];

const PAINTED = `Formulas for how the surface looks, worked out at every point: {"color": "mix(c, #ffffff, noise(x * 3, y * 3, z * 3))"}. It can have ${Object.keys(PAINT).join(', ')}, and k, a number that scripts can change. See guide paint.`;
/** Every component the engine knows. The guide, validator and error hints are all generated from this table. */
export const COMPONENTS = {
  mesh: { doc: '3D shape. Give a primitive name or a mesh asset.', fields: {
    shape: { ...f.asset('meshes', 'box', `${PRIMITIVES.join(' | ')} | a mesh asset name`), extra: PRIMITIVES },
    size: f.vec3([1, 1, 1], 'Full extents in units. A single number means a cube/uniform.'),
    color: f.color('#cccccc', 'Base colour. Tints meshes that have colours of their own, which it leaves alone unless set.'),
    texture: f.asset('sprites', '', 'Sprite asset used as a texture.'),
    tile: f.vec2([1, 1], 'Texture repeats.'),
    scroll: f.vec2(null, 'Repeats per second that texture and bumps slide by, [x, y]: water, lava, conveyor belts. Default: still.'),
    normal: f.asset('sprites', '', 'Sprite asset used as a normal map: bumps that catch the light. {"bumps": "brick"} makes one from another sprite.'),
    paint: f.any(null, PAINTED),
    metal: f.num(0, '0 plastic .. 1 metal.', { min: 0, max: 1 }),
    rough: f.num(0.75, '0 mirror .. 1 matte.', { min: 0, max: 1 }),
    glow: f.num(0, 'Self-illumination strength. Above 1 it also shines onto the picture around it.', { min: 0 }),
    opacity: f.num(1, '0 invisible .. 1 solid.', { min: 0, max: 1 }),
    shadow: f.bool(true, 'Casts a shadow.'),
    visible: f.bool(true, 'Drawn at all.') } },
  sprite: { doc: '2D image from a sprite asset (pixel art or PNG).', fields: {
    image: f.asset('sprites', '', 'Sprite asset. Empty draws a plain coloured rectangle.'),
    size: f.vec2([1, 1], 'Width and height in units.'),
    color: f.color('#ffffff', 'Tint.'),
    paint: f.any(null, PAINTED),
    flip: f.bool(false, 'Mirror horizontally.'),
    frame: f.int(0, 'Current frame of a multi-frame sprite.', { min: 0 }),
    fps: f.num(0, 'Auto-play speed; 0 holds the frame.', { min: 0 }),
    glow: f.num(1, 'Brightness; above 1 it shines when the scene has effects with bloom.', { min: 0 }),
    billboard: f.bool(false, 'Always face the camera (3D scenes).'),
    layer: f.int(0, 'Draw order; higher is in front.'),
    opacity: f.num(1, '0 invisible .. 1 solid.', { min: 0, max: 1 }),
    visible: f.bool(true, 'Drawn at all.') } },
  tilemap: { doc: 'A level drawn in text. Each character is a tile; the legend says what it means. Solid tiles collide.', fields: {
    rows: f.list('Lines of characters, top row first. Space and "." are empty unless the legend has them.'),
    legend: f.obj('{char: {color, solid (default true), sprite, height, glow, prefab}}. A prefab entry spawns that prefab there instead of a tile, moved by the prefab\'s own pos.'),
    tile: f.num(1, 'Tile size in units.', { min: 0.01 }),
    plane: f.one(['xy', 'xz'], 'xy', 'xy: side view, pos is the bottom-left corner. xz: ground plan, pos is the far-left corner and rows run toward +z.'),
    depth: f.num(1, 'Thickness (xy) or default height (xz).', { min: 0.01 }) } },
  light: { doc: 'Light source. The sun and up to 4 spots cast shadows; the 24 most noticeable point and spot lights are drawn.', fields: {
    kind: f.one(['sun', 'point', 'spot'], 'sun', 'sun lights everything along dir.'),
    color: f.color('#ffffff', 'Light colour.'),
    power: f.num(1, 'Brightness.', { min: 0 }),
    dir: f.vec3([-0.5, -1, -0.35], 'Direction the light travels (sun, spot).'),
    range: f.num(12, 'Reach in units (point, spot).', { min: 0.1 }),
    angle: f.num(35, 'Cone half-angle in degrees (spot).', { min: 1, max: 89 }),
    shadow: f.bool(true, 'Sun and spot: cast shadows.') } },
  camera: { doc: 'Viewpoint. Looks along local -Z unless look or follow says otherwise.', fields: {
    fov: f.num(60, 'Vertical field of view in degrees.', { min: 1, max: 170 }),
    ortho: f.num(0, 'Half the visible height in units; above 0 makes it orthographic (2D).', { min: 0 }),
    near: f.num(0.1, 'Near clip.', { min: 0.001 }), far: f.num(300, 'Far clip.', { min: 0.1 }),
    follow: f.ref('Entity to follow.'),
    offset: f.vec3([0, 0, 0], 'Position relative to the followed entity. Zeros mean [0, 5, 9] in 3D and dead centre in 2D.'),
    look: f.ref('Entity name or [x, y, z] to look at. Empty with follow: looks at the followed entity (3D).'),
    smooth: f.num(8, 'Follow speed; 0 snaps.', { min: 0 }),
    behind: f.bool(false, 'The offset turns with what it follows, z counting backwards from it: a camera behind a car or a plane (3D).'),
    bounds: f.list('[minX, minY, maxX, maxY] the 2D camera centre stays inside.'),
    shake: f.num(0, 'Current shake strength; decays by itself. Set it on impact.', { min: 0 }),
    player: f.int(0, 'Whose view it is, in games for several players online; 0 is for everybody without one of their own.', { min: 0, max: 8 }),
    active: f.bool(true, 'The first active camera is used.') } },
  body: { doc: 'Physics body and collider. Falls and collides unless kind is static or kinematic, or it is a trigger. Two triggers never notice each other.', fields: {
    kind: f.one(['dynamic', 'static', 'kinematic'], 'dynamic', 'dynamic: simulated. static: never moves. kinematic: ignores gravity and collisions, moves by vel, a mover or your code, and pushes dynamics. A trigger without a kind is kinematic.'),
    shape: f.one(['auto', 'box', 'sphere', 'capsule', 'cylinder', 'cone', 'wedge', 'mesh', 'parts'], 'auto', 'auto copies the mesh, sprite or tilemap. mesh uses exact triangles (static) or their convex hull, which fills hollows. parts: every part of the mesh asset collides by itself, so things fit under a table, into a bucket or through a ring (torus).'),
    size: f.vec3([0, 0, 0], 'Full extents; zeros mean copy the mesh/sprite.'),
    offset: f.vec3([0, 0, 0], 'Collider centre relative to pos.'),
    mass: f.num(1, 'Kilograms (dynamic).', { min: 0.0001 }),
    friction: f.num(0.6, '0 ice .. 1 rubber.', { min: 0 }),
    bounce: f.num(0, '0 dead .. 1 perfectly bouncy.', { min: 0, max: 1 }),
    gravity: f.num(1, 'Gravity multiplier.'),
    vel: f.vec3([0, 0, 0], 'Velocity, units/second.'),
    spin: f.vec3([0, 0, 0], 'Angular velocity, radians/second.'),
    drag: f.num(0, 'Linear slow-down per second.', { min: 0 }),
    spinDrag: f.num(0.05, 'Angular slow-down per second.', { min: 0 }),
    lock: f.many(LOCKS, `Frozen axes: ${LOCKS.join(' ')}. 2D scenes lock pz rx ry for you.`),
    trigger: f.bool(false, 'Detects overlap (onEnter/onExit) without blocking. It does not fall; give it a vel to make a projectile.'),
    ignore: f.many(null, 'Tags this body passes through.') } },
  character: { doc: 'Walking controller with its own capsule: slopes, steps, coyote time, jump buffering, moving platforms. Do not add a body as well.', fields: {
    speed: f.num(6, 'Top ground speed, units/second.', { min: 0 }),
    jump: f.num(2, 'Jump height in units.', { min: 0 }),
    jumps: f.int(1, '2 allows a double jump.', { min: 0 }),
    accel: f.num(60, 'Ground acceleration.', { min: 0 }),
    air: f.num(0.5, 'Fraction of accel available in the air.', { min: 0, max: 1 }),
    radius: f.num(0.4, 'Capsule radius.', { min: 0.01 }),
    height: f.num(1.8, 'Capsule height, end to end.', { min: 0.02 }),
    swim: f.num(0.6, 'Fraction of speed when swimming (guide zone).', { min: 0 }),
    step: f.num(0.35, 'Tallest ledge walked up without jumping.', { min: 0 }),
    slope: f.num(50, 'Steepest walkable slope in degrees.', { min: 0, max: 89 }),
    gravity: f.num(1, 'Gravity multiplier.'),
    push: f.num(1, 'How hard it shoves dynamic bodies.', { min: 0 }),
    player: f.int(1, 'Whose inputs drive it, in games for several players.', { min: 1, max: 8 }),
    control: f.one(['input', 'script'], 'input', 'input: the move and jump actions drive it, relative to the camera. script: you set move and want.'),
    turn: f.bool(true, 'Rotate to face the direction of travel (3D) or flip the sprite (2D).'),
    move: f.vec3([0, 0, 0], 'Wanted direction [x, 0, z], length 0..1 (control: script). When swimming, y goes up and down.'),
    want: f.bool(false, 'Set true to jump as soon as possible (control: script).'),
    vel: f.vec3([0, 0, 0], 'Current velocity.'),
    ignore: f.many(null, 'Tags it passes through.') } },
  rig: { doc: 'Adjusts the skeleton of a mesh with bones, on top of its animation.', fields: {
    pose: f.obj('{bone: [x, y, z]} extra turn in degrees.'),
    look: f.obj('{bone: target} turns a bone, such as the head, to face an entity or [x, y, z].'),
    reach: f.obj('{bone: target} bends a limb so that its last bone, such as hand_r or foot_l, touches an entity or [x, y, z].') } },
  attach: { doc: 'Makes this child follow a bone of its parent: a sword in a hand, a hat, a hit zone.', fields: {
    bone: f.str('', 'Bone name. pos and rot are then relative to that joint.') } },
  zone: { doc: 'A place where other forces are at work: water, wind, a current, an updraft, weightlessness, a magnet. Add a trigger body as well to hear about what enters.', fields: {
    kind: f.one(['field', 'water'], 'field', 'water: things float in it or sink, characters swim, and what is over it is dry. field: only the forces below.'),
    shape: f.one(['box', 'sphere'], 'box', 'A box turns with its entity; the top of water is the top of the box.'),
    size: f.vec3([0, 0, 0], 'Full extents; zeros mean copy the mesh/sprite.'),
    density: f.num(2, 'Water: kilograms per cubic unit that it holds up. A body lighter than this for its size floats: 1 kg in a cube of 1 is half under. A heavier one sinks.', { min: 0 }),
    drag: f.num(null, 'Slow-down per second, and how firmly flow takes things along. Default: 2 in water, 0 elsewhere.', { min: 0 }),
    flow: f.vec3([0, 0, 0], 'Velocity of the water or wind itself. Needs drag to carry bodies.'),
    push: f.vec3([0, 0, 0], 'Acceleration whatever the mass, units/second squared: [0, 40, 0] is an updraft. Walking characters brace against a push from the side.'),
    pull: f.num(0, 'Acceleration towards the middle; negative pushes away.'),
    gravity: f.num(1, 'Gravity multiplier: 0 weightless, -1 upside down.'),
    only: f.many(null, 'Acts only on things with one of these tags. Empty: on everything that is dynamic or a character.') } },
  car: { doc: 'Drives this dynamic body on its wheels, which are children with a wheel component. Forward is +z, in 2D +x.', fields: {
    speed: f.num(20, 'Top speed, units/second.', { min: 0 }),
    reverse: f.num(6, 'Top speed backwards.', { min: 0 }),
    accel: f.num(10, 'How fast it gains speed, units/second squared.', { min: 0 }),
    brake: f.num(20, 'How fast it loses speed when braking.', { min: 0 }),
    steer: f.num(32, 'How far the wheels turn, in degrees. Less at speed.', { min: 0, max: 80 }),
    lean: f.num(0.3, 'How much it leans in bends and under braking: 0 never tips over, 1 is as real and turns over easily.', { min: 0, max: 1 }),
    control: f.one(['input', 'script'], 'input', 'input: the move action drives it (up is gas, down brakes and reverses, left and right steer; in 2D right is gas) and jump is the handbrake. script: you set gas, turn and hold.'),
    player: f.int(1, 'Whose inputs drive it, in games for several players.', { min: 1, max: 8 }),
    gas: f.num(0, '-1 backwards or brake .. 1 full (control: script).'),
    turn: f.num(0, '-1 left .. 1 right (control: script).'),
    hold: f.bool(false, 'Handbrake (control: script).') } },
  wheel: { doc: 'A wheel of the parent, which needs a dynamic body: a spring that holds it up, rolls and grips. It finds the ground by itself, so give it no body. Its pos is where it stands when the car is at rest. Turn a cylinder with "rot": [0, 0, 90].', fields: {
    radius: f.num(0, '0 is half of the largest side of its mesh or sprite.', { min: 0 }),
    travel: f.num(0.3, 'How far it can move up and down.', { min: 0 }),
    stiff: f.num(2.5, 'Spring frequency in Hz: 1.5 soft, 4 racing.', { min: 0.1, max: 8 }),
    damp: f.num(0.6, 'How soon it stops bobbing: 0 never, 1 at once.', { min: 0, max: 2 }),
    grip: f.num(1, 'Hold on the ground, 0 none. The friction of the ground counts as well: 0 is ice.', { min: 0 }),
    drive: f.bool(true, 'The engine turns it.'),
    steer: f.num(null, 'Share of the steering: 1 turns with it, 0 stays straight, -1 turns the other way. Default: 1 in front of the middle, 0 behind.', { min: -1, max: 1 }) } },
  joint: { doc: 'Connects this dynamic body to another one, or to the world.', fields: {
    kind: f.one(['ball', 'hinge', 'fixed', 'rope', 'spring'], 'ball', 'ball: free pivot. hinge: rotates about axis. fixed: welded. rope: maximum length. spring: elastic length.'),
    to: f.ref('Entity to attach to; empty pins to the world.'),
    anchor: f.vec3([0, 0, 0], 'Pivot, relative to this entity.'),
    toAnchor: f.any(null, 'Attachment point on the other entity (or in the world). Default: wherever anchor is at the start.'),
    axis: f.vec3([0, 0, 1], 'Hinge axis, local.'),
    length: f.num(0, 'Rope/spring rest length; 0 uses the starting distance.', { min: 0 }),
    stiff: f.num(4, 'Spring frequency in Hz.', { min: 0.01 }),
    damp: f.num(0.4, 'Spring damping ratio.', { min: 0 }),
    limits: f.list('[min, max] hinge angle in degrees.'),
    motor: f.num(0, 'Hinge motor speed, degrees/second. Needs torque as well.'),
    torque: f.num(0, 'Maximum motor torque; 0 turns the motor off.', { min: 0 }) } },
  mover: { doc: 'Moves along a path or spins, no script needed. For platforms, doors, hazards. Add a kinematic body to carry things.', fields: {
    path: f.list('Offsets from the starting position, e.g. [[0,0,0],[4,0,0]].'),
    speed: f.num(2, 'Units/second.', { min: 0 }),
    mode: f.one(['pingpong', 'loop', 'once'], 'pingpong', 'What happens at the end.'),
    wait: f.num(0, 'Pause at each point, seconds.', { min: 0 }),
    spin: f.vec3([0, 0, 0], 'Degrees/second about x, y, z.') } },
  nav: { doc: 'Pathfinding agent: walks around obstacles to a target. Drives a character if present, otherwise moves pos.', fields: {
    target: f.ref('Entity name or [x, y, z]. Empty stands still.'),
    speed: f.num(3, 'Used without a character.', { min: 0 }),
    stop: f.num(0.6, 'Stop this far away.', { min: 0 }),
    sight: f.num(0, 'Only chase within this distance; 0 is unlimited.', { min: 0 }),
    radius: f.num(0.4, 'Clearance kept from walls.', { min: 0 }) } },
  animator: { doc: 'Plays animation clips on this entity and its children.', fields: {
    play: { ...f.asset('clips', '', 'Clip playing now: one of yours, or a built-in move for figures.'), extra: CLIP_NAMES },
    over: { ...f.asset('clips', '', 'A second clip on top that moves only the bones it has tracks for, such as a punch while running. One that does not loop lets go when it ends.'), extra: CLIP_NAMES },
    speed: f.num(1, 'Playback rate.'),
    fade: f.num(0.15, 'Crossfade seconds when the clip changes.', { min: 0 }),
    rules: f.list('[{when: "speed > 0.1 && grounded", play: "run"}, ...]. First match wins. Variables: speed, vy, grounded, swimming, state (this entity\'s script state), vars.') } },
  scatter: { doc: 'Draws the mesh or sprite of this entity many times, spread over the ground below: grass, flowers, pebbles. For the eye only: copies have no body and cost no simulation state. Keep the entity still, because they are laid out anew whenever it or the ground moves.', fields: {
    count: f.int(200, 'How many. Those that find no suitable ground are left out.', { min: 1, max: 5000 }),
    area: f.vec3([20, 10, 20], 'Size of the box around this entity that they are in. They come down from its top onto static bodies and tilemaps.'),
    on: f.str('', 'Only on ground with this tag; without it they also land on roofs and rocks.'),
    steep: f.num(40, 'Steepest ground they stand on, in degrees.', { min: 0, max: 90 }),
    scale: f.vec2([0.8, 1.25], 'Smallest and largest, times the size of the mesh or sprite.'),
    gap: f.num(0, 'At least so far apart, in metres.', { min: 0 }),
    patches: f.num(0, '0 evenly spread .. 1 in patches with bare ground between them.', { min: 0, max: 1 }),
    lean: f.num(0, '0 upright .. 1 square to the ground.', { min: 0, max: 1 }),
    turn: f.bool(true, 'Each is turned another way (3D).'),
    sink: f.num(0, 'How deep they stand in the ground, in metres.'),
    far: f.num(60, 'None are drawn farther from the camera than this, and they thin out before; 0 draws all.', { min: 0 }),
    seed: f.int(1, 'Another number gives another arrangement.') } },
  particles: { doc: 'Particle emitter. Purely visual and computed from the clock, so it costs no simulation state.', fields: {
    rate: f.num(20, 'Particles per second (continuous).', { min: 0, max: 2000 }),
    burst: f.int(0, 'Emit this many at once when the entity appears, instead of rate.', { min: 0, max: 2000 }),
    life: f.num(1, 'Seconds each particle lives.', { min: 0.01, max: 20 }),
    speed: f.num(2, 'Starting speed.'),
    dir: f.vec3([0, 1, 0], 'Main direction.'),
    spread: f.num(0.5, '0 straight .. 1 every direction.', { min: 0, max: 1 }),
    area: f.vec3([0, 0, 0], 'Size of the box particles start in.'),
    gravity: f.vec3([0, 0, 0], 'Acceleration.'),
    size: f.vec2([0.2, 0], 'Start and end size.'),
    colors: f.any(['#ffffff', '#ffffff'], '[start, end] colours.'),
    glow: f.num(1, 'Self-illumination.', { min: 0 }),
    on: f.bool(true, 'Emitting.') } },
  trail: { doc: 'A ribbon along the way this entity has come: sword swings, tyre tracks, rockets. Put it on a child to have it start there. It vanishes with its entity.', fields: {
    time: f.num(0.5, 'Seconds until a place is forgotten: how long the ribbon is.', { min: 0.02, max: 60 }),
    width: f.vec2([0.3, 0], '[at the entity, at the end].'),
    colors: f.any(['#ffffff', '#ffffff'], '[at the entity, at the end] colours.'),
    glow: f.num(1, 'Self-illumination.', { min: 0 }),
    opacity: f.num(1, '0..1', { min: 0, max: 1 }),
    soft: f.bool(true, 'Blurred edges and an end that fades. false is a clear-cut stripe.'),
    flat: f.bool(false, 'Lies on the ground like a tyre track instead of facing the camera (3D).'),
    on: f.bool(true, 'Drawing. What is there already fades when you switch it off.') } },
  sound: { doc: 'Plays a sound asset when the entity appears.', fields: {
    play: f.asset('sounds', '', 'Sound asset.'), loop: f.bool(false, 'Repeat.'),
    volume: f.num(1, '0..1', { min: 0, max: 1 }), pitch: f.num(1, '2 is an octave higher and twice as fast, 0.5 an octave lower. A script can change it while the sound goes on, such as for an engine.', { min: 0.1, max: 8 }), range: f.num(0, 'Fades out over this distance from what the camera follows, or from the camera itself; 0 plays everywhere.', { min: 0 }) } },
  life: { doc: 'Destroys the entity after a time.', fields: { seconds: f.num(1, 'Time to live.', { min: 0 }) } },
  ui: { doc: 'Screen-space interface element. Sizes are in design pixels (config.size).', fields: {
    kind: f.one(['text', 'bar', 'panel', 'button', 'image', 'toggle', 'slider', 'choice', 'field'], 'text', 'A button emits an event named after its entity when pressed: on.start(self, w), also for menu/start. toggle (a switch), slider, choice (one of several options) and field (a line to type in) emit theirs with the new value: on.volume(self, w, value).'),
    text: f.str('', 'Text, or what stands in front of a control. {name} inserts w.vars.name, e.g. "Score {score}", and {saved.best} what is in w.saved. In games for several, {you} is the number of whoever is looking, also in {score.you}.'),
    player: f.int(0, 'Only this player sees it; 0 is everybody.', { min: 0, max: 8 }),
    anchor: f.one(ANCHORS, 'top-left', 'Screen corner or edge it sticks to.'),
    offset: f.vec2(null, 'Pixels inward from the anchor. Default: 16 from an edge, 0 where centred, 8 above a followed entity.'),
    size: f.vec2([0, 0], 'Pixels; 0 fits the text.'),
    font: f.num(20, 'Text height in pixels.', { min: 4 }),
    color: f.color('#ffffff', 'Text or bar colour.'),
    back: f.any('', 'Background colour; empty is none.'),
    image: f.asset('sprites', '', 'Image to draw (kind: image).'),
    accent: f.color('#ffc857', 'Colour of what is set: a switch that is on, the filled part of a slider, and the frame around what the keys have chosen.'),
    value: f.any(0, 'Bar: how much of it is full. Toggle, slider, choice, field: what it is set to. A number, or the name of a w.vars entry such as "health", which controls change. "saved.volume" is in w.saved, so it lasts until the next visit.'),
    max: f.any(null, 'Value of a full bar or of a slider at its end: a number or the name of a w.vars entry; 1 if left out. For a field, how many letters it takes: 24 if left out, at most 200.'),
    min: f.num(0, 'Value of a slider at its beginning.'),
    step: f.num(0, 'A slider goes in steps of this size; 0 is any value.', { min: 0 }),
    options: f.any(null, 'What a choice offers: ["easy", "normal", "hard"], or {"en": "English", "de": "Deutsch"} to show something else than the value. What is shown can be "@hard", the name of a text in texts/.'),
    stack: f.one(['none', 'column', 'row'], 'none', 'Lay the children that have a ui one below the other (column) or side by side (row), and make this as large as they need. In a stack, anchor only says to which side a text goes, and offset nothing. Hiding a stack hides what is in it.'),
    gap: f.num(8, 'Pixels between the children in a stack.', { min: 0 }),
    menu: f.bool(false, 'For a stack: while it shows, arrow keys, Enter, Space and gamepads choose and press what is in it instead of playing. In a paused game they always do.'),
    follow: f.ref('Entity to float above, instead of an anchor.'),
    order: f.int(0, 'Draw order.'),
    visible: f.bool(true, 'Shown.') } },
};
export const COMPONENT_NAMES = Object.keys(COMPONENTS);
/** The component through which a player moves this entity, or its definition, if one does. */
export const steered = (e) => [e.character, e.car].find((c) => c && (c.control ?? 'input') === 'input');
/** Entity keys that aren't components. */
export const ENTITY_KEYS = ['prefab', 'parent', 'tags', 'pos', 'rot', 'scale', 'script', 'children', 'note'];
const KEYS = [...ENTITY_KEYS, ...COMPONENT_NAMES];

/** Per-component prototypes: instances hold only what differs, so state stays small and diffs stay readable. */
const PROTO = {}, OWN = {};
for (const [name, c] of Object.entries(COMPONENTS)) {
  PROTO[name] = {}; OWN[name] = [];
  for (const [k, fd] of Object.entries(c.fields)) {
    if (fd.d && typeof fd.d === 'object') OWN[name].push(k); else PROTO[name][k] = fd.d;
  }
}
/** Build a component from (already validated) data; object-typed defaults are copied so instances never share them. */
export function makeComponent(name, data = {}) {
  const c = Object.create(PROTO[name]);
  for (const k of OWN[name]) if (!(k in data)) c[k] = structuredClone(COMPONENTS[name].fields[k].d);
  for (const k in data) c[k] = data[k] && typeof data[k] === 'object' ? structuredClone(data[k]) : data[k];
  return c;
}
/** An empty component with inherited defaults, for restoring saved fields in their original order. */
export const bareComponent = (name) => Object.create(PROTO[name]);
export const isDefault = (name, key, value) => JSON.stringify(COMPONENTS[name]?.fields[key]?.d) === JSON.stringify(value);

const SHORT = { sprite: 'image', mesh: 'shape', body: 'kind', animator: 'play', sound: 'play', life: 'seconds', nav: 'target', light: 'kind', ui: 'text', attach: 'bone', zone: 'kind' };
/** Components may be written as true or as their main field alone, such as "mesh": "sphere". This is the same with fields. */
export function longForm(name, data) {
  if (data === true) return {};
  return SHORT[name] && (typeof data === 'string' || typeof data === 'number') ? { [SHORT[name]]: data } : data;
}
/** Validate the fields of one component. */
export function checkComponent(name, data, path, errors, ctx) {
  const spec = COMPONENTS[name], out = {};
  data = longForm(name, data);
  if (!data || typeof data !== 'object' || Array.isArray(data)) { errors.push({ path, msg: `expected an object of ${name} fields` }); return out; }
  for (const [k, val] of Object.entries(data)) {
    const fd = spec.fields[k];
    if (!fd) { errors.push({ path: `${path}.${k}`, msg: `${name} has no field "${k}": ${hint(k, Object.keys(spec.fields))}` }); continue; }
    out[k] = checkField(fd, val, `${path}.${k}`, errors, ctx);
  }
  if (name === 'tilemap') checkTiles(out, path, errors, ctx);
  if (out.paint) checkPaint(out.paint, `${path}.paint`, errors);
  return out;
}
/** The most letters that a field takes, and an option of a choice has: presses with more would not fit into inputs. */
export const MOST_LETTERS = 200;
/** Controls that could never be set to anything. */
function checkControl({ kind = 'text', options, min = 0, max = null, stack = 'none', menu }, kids, path, errors) {
  const offered = Object.values(typeof options === 'object' && options ? options : {});
  if (kind === 'choice' && !(offered.length && offered.every((x) => typeof x === 'string' || typeof x === 'number'))) errors.push({ path: `${path}.options`, msg: 'a choice needs options: a list such as ["easy", "hard"], or {"de": "Deutsch"} with what to show for each value' });
  if ((Array.isArray(options) ? options : Object.keys(options || {})).some((x) => [...String(x)].length > MOST_LETTERS)) errors.push({ path: `${path}.options`, msg: `an option has at most ${MOST_LETTERS} letters; to show a long text, write {"short": "the long text"}` });
  if (kind === 'slider' && typeof (max ?? 1) === 'number' && !(min < (max ?? 1))) errors.push({ path: `${path}.min`, msg: `a slider goes from min to a larger max, not from ${min} to ${max ?? 1}` });
  if (kind === 'field' && typeof max === 'number' && !(max >= 1 && max <= MOST_LETTERS)) errors.push({ path: `${path}.max`, msg: `a field takes 1 to ${MOST_LETTERS} letters, not ${max}` });
  if (stack !== 'none' && !Object.values(kids).some((k) => k.comps.ui)) errors.push({ path: `${path}.stack`, msg: 'nothing to stack: give this entity children that have a ui, e.g. "children": {"start": {"ui": {"kind": "button", "text": "Start"}}}' });
  if (menu && stack === 'none') errors.push({ path: `${path}.menu`, msg: 'a menu is a stack: add "stack": "column" and put its buttons into "children"' });
}
/** A body is made of this many parts at most: each of them may touch each part of the next thing. */
const MOST_PARTS = 64;
/** A ring isn't solid, so it becomes this many short pieces. */
export const RING_PIECES = 12;
const piecesOf = (part) => (part?.shape === 'torus' ? RING_PIECES : part?.shape === 'tube' && Array.isArray(part.path) ? part.path.length - 1 : 1);
function checkParts(mesh, path, errors, { assets }) {
  if (!mesh) { errors.push({ path, msg: 'a body made of parts needs a mesh: one from meshes/ with {"parts": [...]}, or "torus"' }); return; }
  const { shape = 'box' } = mesh, src = assets?.meshes[shape];
  if (!src) return;
  if (!src.parts) errors.push({ path, msg: `the mesh "${shape}" has no list of parts. Use "shape": "mesh" for one solid shape around it, or build it from {"parts": [...]}` });
  const solid = src.parts?.reduce((n, p) => n + piecesOf(p), 0);
  if (solid > MOST_PARTS) errors.push({ path, msg: `the mesh "${shape}" makes ${solid} solid pieces, and a body has at most ${MOST_PARTS} (a torus is ${RING_PIECES}, a tube one for each stretch of its path). Give the body a simpler shape, or show the mesh in a child and let the body use a mesh with fewer parts` });
}
function checkCar({ car, body, wheel }, kids, path, errors) {
  if (car && (!body || (body.kind ?? 'dynamic') !== 'dynamic' || body.trigger)) errors.push({ path: `${path}.car`, msg: 'a car needs a dynamic body: add "body": {"mass": 800}' });
  else if (car && !Object.values(kids).some((k) => k.comps.wheel)) errors.push({ path: `${path}.car`, msg: 'a car needs wheels: add "children": {"front_left": {"mesh": {"shape": "cylinder", "size": [0.7, 0.25, 0.7]}, "rot": [0, 0, 90], "pos": [0.8, -0.3, 1.1], "wheel": {}}, ...}' });
  if (wheel && body) errors.push({ path: `${path}.body`, msg: 'a wheel finds the ground by itself; remove its body' });
  if (!body || (body.kind ?? 'dynamic') !== 'dynamic') for (const [n, k] of Object.entries(kids)) if (k.comps.wheel) errors.push({ path: `${path}.children.${n}.wheel`, msg: 'a wheel carries its parent, so the parent needs a dynamic body: add "body": {"mass": 800} to it' });
}
function checkAttach({ bone }, mesh, path, errors, ctx) {
  if (!ctx.assets) return;
  const src = ctx.assets.meshes[mesh?.shape], names = boneNames(src);
  if (!names.length) errors.push({ path, msg: `the parent's mesh ${mesh ? `"${mesh.shape || 'box'}" ` : ''}has no bones to attach to; give its mesh asset "bones" or use a "figure"` });
  else if (!names.includes(bone)) errors.push({ path, msg: `no bone called "${bone || ''}": ${hint(bone || '', names)}. Bones: ${names.join(', ')}` });
}
/** Copies are drawn and nothing else, so what could not work with them is said at once. */
function checkScatter({ mesh, sprite, body, character }, path, errors) {
  if (!mesh && !sprite) errors.push({ path: `${path}.scatter`, msg: 'scatter draws copies of a mesh or sprite: add one to this entity, such as "mesh": {"shape": "cone", "size": [0.1, 0.4, 0.1], "color": "green"}' });
  if (body || character) errors.push({ path: `${path}.scatter`, msg: 'copies have no body. For things that one can bump into, spawn a prefab for each from a script: w.spawn("tree", {pos: [x, y, z]})' });
}
const TILE_KEYS = ['color', 'solid', 'sprite', 'height', 'glow', 'prefab'];
function checkTiles(t, path, errors, ctx) {
  const legend = t.legend || {}, unknown = new Set();
  for (const [ch, def] of Object.entries(legend)) {
    if ([...ch].length !== 1) errors.push({ path: `${path}.legend`, msg: `"${ch}" must be a single character` });
    for (const k of Object.keys(def || {})) if (!TILE_KEYS.includes(k)) errors.push({ path: `${path}.legend.${ch}`, msg: `no tile field "${k}": ${hint(k, TILE_KEYS)}` });
    if (def?.prefab && ctx.assets && !ctx.assets.prefabs[def.prefab]) errors.push({ path: `${path}.legend.${ch}`, msg: `no prefab called "${def.prefab}": ${hint(def.prefab, Object.keys(ctx.assets.prefabs))}` });
  }
  (t.rows || []).forEach((row, y) => {
    if (typeof row !== 'string') { errors.push({ path: `${path}.rows[${y}]`, msg: 'each row must be a string' }); return; }
    for (const ch of row) if (ch !== ' ' && ch !== '.' && !legend[ch]) unknown.add(ch);
  });
  for (const ch of unknown) errors.push({ path: `${path}.legend`, msg: `rows use "${ch}" but the legend doesn't define it` });
}

/** Scripts are written as "name", {use, ...props} or a list of either; this makes them all a list of {use, props}. */
export function normalizeScripts(s) {
  if (s === undefined || s === null) return [];
  return (Array.isArray(s) ? s : [s]).map((x) => {
    if (typeof x === 'string') return { use: x, props: {} };
    const { use, props, ...rest } = x || {};
    return { use, props: { ...rest, ...(props || {}) } };
  });
}
const isTable = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
/** Lay an override definition over a base: objects merge, lists replace, null removes. */
export function mergeDef(base, over) {
  const out = { ...base };
  for (const [k, given] of Object.entries(over)) {
    if (given === null) { delete out[k]; continue; }
    const short = COMPONENTS[k] && k in base && isTable(base[k]) !== isTable(given), val = short ? longForm(k, given) : given, was = short ? longForm(k, base[k]) : base[k];
    if (k === 'script') {
      const list = normalizeScripts(base.script).map((x) => ({ ...x }));
      for (const s of normalizeScripts(val)) {
        const i = list.findIndex((x) => x.use === s.use);
        if (i >= 0) list[i] = { use: s.use, props: { ...list[i].props, ...s.props } };
        else list.push(s);
      }
      out.script = list;
    } else if (k === 'tags') out.tags = [...new Set([...asTags(base.tags), ...asTags(val)])];
    else if (isTable(val) && isTable(was)) out[k] = mergeDef(was, val);
    else out[k] = val;
  }
  return out;
}
export const asTags = (t) => (typeof t === 'string' ? t.split(/[\s,]+/).filter(Boolean) : t || []);

/** Resolve a prefab chain into one flat definition. */
export function resolvePrefab(def, prefabs, path = '', errors = [], seen = []) {
  if (!def || !def.prefab) return def || {};
  const { prefab, ...rest } = def;
  if (seen.includes(prefab)) { errors.push({ path, msg: `prefab loop: ${[...seen, prefab].join(' -> ')}` }); return rest; }
  const base = prefabs[prefab];
  if (!base) { errors.push({ path: `${path}.prefab`, msg: `no prefab called "${prefab}": ${hint(prefab, Object.keys(prefabs))}` }); return rest; }
  return { ...mergeDef(resolvePrefab(base, prefabs, path, errors, [...seen, prefab]), rest), _from: prefab };
}

/**
 * Validate and normalise an entity definition, resolving its prefab.
 * ctx.assets is the project bundle; when present, asset names are checked too.
 */
export function checkEntity(raw, path, errors, ctx) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push({ path, msg: 'an entity must be an object' });
    return { comps: {}, tags: [], scripts: [], children: {} };
  }
  const def = resolvePrefab(raw, ctx.assets?.prefabs || {}, path, errors);
  const out = { from: def._from || '', tags: asTags(def.tags), parent: def.parent || '', comps: {}, scripts: [], children: {} };
  const vec = (k, d) => (def[k] === undefined ? d : checkField({ t: 'vec3', d }, def[k], `${path}.${k}`, errors));
  out.pos = vec('pos', [0, 0, 0]); out.scale = vec('scale', [1, 1, 1]);
  out.rot = typeof def.rot === 'number' ? [0, 0, def.rot] : vec('rot', [0, 0, 0]);
  for (const [k, val] of Object.entries(def)) {
    if (k === '_from') continue;
    if (COMPONENTS[k]) out.comps[k] = checkComponent(k, val, `${path}.${k}`, errors, ctx);
    else if (k === 'state') errors.push({ path: `${path}.state`, msg: 'state belongs to running scripts; pass starting values as props: "script": {"use": "name", "worth": 9}' });
    else if (!ENTITY_KEYS.includes(k)) errors.push({ path: `${path}.${k}`, msg: `unknown component "${k}": ${hint(k, KEYS)}` });
  }
  if (out.comps.scatter) checkScatter(out.comps, path, errors);
  if (out.comps.body && out.comps.character) errors.push({ path, msg: 'character already includes a collider; remove body' });
  for (const s of normalizeScripts(def.script)) {
    if (!s.use) errors.push({ path: `${path}.script`, msg: 'a script entry needs "use": "<script name>"' });
    else if (ctx.assets && !(s.use in ctx.assets.scripts)) errors.push({ path: `${path}.script`, msg: `no script called "${s.use}": ${hint(s.use, Object.keys(ctx.assets.scripts))}` });
    else out.scripts.push(s);
  }
  for (const [n, c] of Object.entries(def.children || {})) {
    const at = `${path}.children.${n}`, kid = out.children[n] = checkEntity(c, at, errors, ctx);
    if (kid.comps.attach) checkAttach(kid.comps.attach, out.comps.mesh, `${at}.attach`, errors, ctx);
  }
  checkCar(out.comps, out.children, path, errors);
  if (out.comps.body?.shape === 'parts') checkParts(out.comps.mesh, `${path}.body.shape`, errors, ctx);
  if (out.comps.ui) checkControl(out.comps.ui, out.children, `${path}.ui`, errors);
  return out;
}
