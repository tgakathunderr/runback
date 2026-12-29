import { f, checkField, hint } from '../core/schema.js';

/** Sounds are described, not recorded: a few numbers an agent can write and reason about. */
export const SOUND_FIELDS = {
  wave: f.one(['square', 'saw', 'sine', 'triangle', 'noise'], 'square', 'Timbre.'),
  freq: f.num(440, 'Start pitch in Hz.', { min: 10, max: 12000 }), to: f.num(0, 'End pitch in Hz; 0 holds the pitch.', { min: 0, max: 12000 }),
  time: f.num(0.2, 'Length in seconds.', { min: 0.01, max: 20 }), attack: f.num(0.005, 'Fade-in seconds.', { min: 0 }), decay: f.num(1, 'How fast it fades: 0 holds, 1 linear, 3 plucky.', { min: 0 }),
  volume: f.num(0.5, '0..1', { min: 0, max: 1 }), vibrato: f.num(0, 'Pitch wobble in Hz.', { min: 0 }), steps: f.list('Pitch multipliers played in sequence, e.g. [1, 1.5, 2] for a pickup.'),
  notes: f.str('', 'A tune: "C4 E4 G4:2 - C5" (:beats, - is a rest). Chords: "C3+E3+G3:4".'), bpm: f.num(120, 'Tempo of notes.', { min: 20, max: 400 }), loop: f.bool(false, 'Repeat (music).'),
};
/** The settings that also work for a recording, whose samples are in src.audio. */
const RECORDED = ['volume', 'loop'];
export function checkSound(src, path, errors) {
  for (const [k, x] of Object.entries(src || {})) {
    if (k === 'note' || k === 'audio') continue;
    if (src.audio && SOUND_FIELDS[k] && !RECORDED.includes(k)) { errors.push({ path: `${path}.${k}`, msg: `there is a recording of that name, and for those only ${RECORDED.join(' and ')} can be set` }); continue; }
    if (!SOUND_FIELDS[k]) errors.push({ path: `${path}.${k}`, msg: `sounds have no "${k}": ${hint(k, Object.keys(SOUND_FIELDS))}` });
    else checkField(SOUND_FIELDS[k], x, `${path}.${k}`, errors);
  }
  if (src?.notes) for (const n of src.notes.trim().split(/\s+/)) if (!/^(-|[A-G][#b]?\d(\+[A-G][#b]?\d)*)(:[\d.]+)?$/.test(n)) errors.push({ path: `${path}.notes`, msg: `"${n}" isn't a note: write C4, F#3, Bb5:2, C3+E3+G3 or - for a rest` });
}
const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (n) => 440 * 2 ** ((SEMI[n[0]] + (n[1] === '#' ? 1 : n[1] === 'b' ? -1 : 0) + (Number(n.at(-1)) - 4) * 12 - 9) / 12);

/** Render a sound asset to mono samples. */
export function renderSound(src, rate) {
  const job = soundSlices(src, rate);
  for (;;) { const { done, value } = job.next(); if (done) return value; }
}
/** A long sound stops this often, in samples, so that a page can do other things in between. */
const SLICE = 8192;
/** The same as renderSound, but it stops now and then. */
export function* soundSlices(src, rate = 44100) {
  const s = Object.fromEntries(Object.entries(SOUND_FIELDS).map(([k, x]) => [k, src[k] ?? x.d]));
  if (!s.notes) { const out = new Float32Array(Math.ceil(s.time * rate)); yield* tone(out, 0, out.length, s.freq, s.to || s.freq, s, rate); return out; }
  const beat = 60 / s.bpm, seq = s.notes.trim().split(/\s+/).map((n) => {
    const [k, b] = n.split(':');
    return [k, (Number(b) || 1) * beat];
  }), out = new Float32Array(Math.ceil(seq.reduce((t, x) => t + x[1], 0) * rate));
  let at = 0;
  for (const [k, len] of seq) {
    if (k !== '-') {
      const chord = k.split('+');
      for (const n of chord) yield* tone(out, Math.floor(at * rate), Math.floor(len * rate * 0.95), pitch(n), pitch(n), { ...s, volume: s.volume / Math.sqrt(chord.length) }, rate);
    } at += len;
  }
  return out;
}
function* tone(out, from, n, f0, f1, s, rate) {
  const slide = f1 / f0;
  let ph = 0, noise = 0, seed = 12345;
  for (let i = 0; i < n && from + i < out.length; i++) {
    if (i % SLICE === SLICE - 1) yield;
    const k = i / n, step = s.steps.length ? s.steps[Math.min(s.steps.length - 1, Math.floor(k * s.steps.length))] : 1, hz = (slide === 1 ? f0 : f0 * slide ** k) * step + (s.vibrato ? Math.sin(i / rate * 2 * Math.PI * 6) * s.vibrato : 0), before = ph;
    ph = (ph + hz / rate) % 1;
    if (ph < before) { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; noise = seed / 2147483648 - 1; }
    const w = s.wave === 'square' ? (ph < 0.5 ? 0.6 : -0.6) : s.wave === 'saw' ? ph * 1.4 - 0.7 : s.wave === 'triangle' ? 1 - 4 * Math.abs(ph - 0.5) : s.wave === 'noise' ? noise * 0.8 : Math.sin(ph * 2 * Math.PI);
    const env = Math.min(1, i / (s.attack * rate || 1), (n - i) / (0.005 * rate)) * (1 - k) ** s.decay;
    out[from + i] += w * env * s.volume;
  }
}
