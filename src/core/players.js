/**
 * Several players in one input frame. Player 1's inputs are the frame itself;
 * the others are inside it: {jump: true, p2: {move: [1, 0]}, join: [3]}.
 * join and leave say that somebody arrived or left at this very tick.
 */
export const MAX_PLAYERS = 8;
const NONE = Object.freeze({}), ONCE = ['ui', 'join', 'leave'];
export const playersOf = (config) => Math.min(MAX_PLAYERS, Math.max(1, config?.players || 1));
/** Everybody a game is for: [1, 2, ...]. */
export const everyone = (config) => Array.from({ length: playersOf(config) }, (_, i) => i + 1);
/** Names an action can't have, because frames use them for something else. */
export const isReserved = (name) => /^(p\d+|join|leave|ui|pointer|wait)$/.test(name);

/** What one player does in a frame. */
export function partOf(frame, n) {
  if (n !== 1) return frame[`p${n}`] || NONE;
  if (!Object.keys(frame).some((k) => k === 'join' || k === 'leave' || /^p\d+$/.test(k))) return frame;
  return Object.fromEntries(Object.entries(frame).filter(([k]) => k !== 'join' && k !== 'leave' && !/^p\d+$/.test(k)));
}
/** One frame from what each player does, always written the same way, so equal frames are equal as text. */
export function combine(parts, { join = [], leave = [] } = {}) {
  const out = { ...parts[1] };
  for (let n = 2; n <= MAX_PLAYERS; n++) if (parts[n] && Object.keys(parts[n]).length) out[`p${n}`] = parts[n];
  if (join.length) out.join = [...join];
  if (leave.length) out.leave = [...leave];
  return out;
}
/** The same frame without what happens only once: clicks, arrivals and departures. Returns the frame itself when there is nothing of the kind. */
export function lasting(frame) {
  let out = frame;
  for (const k of Object.keys(frame)) {
    const x = frame[k], inner = /^p\d+$/.test(k) && x ? lasting(x) : x;
    if (!ONCE.includes(k) && inner === x) continue;
    if (out === frame) out = { ...frame };
    if (ONCE.includes(k)) delete out[k]; else out[k] = inner;
  }
  return out;
}
/** Write an action such as "up+jump" for another player: "p2.up+p2.jump". */
export const forPlayer = (action, n) => (n === 1 || action === 'wait' ? action : action.split('+').map((k) => `p${n}.${k}`).join('+'));
