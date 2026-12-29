/** File endings of recordings, and how to tell from the first bytes that a file is one. */
const KINDS = {
  '.mp3': ['MP3', (b) => b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)],
  '.ogg': ['Ogg', (b) => b.toString('latin1', 0, 4) === 'OggS'],
  '.wav': ['WAV', (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE'],
  '.m4a': ['M4A', (b) => b.toString('latin1', 4, 8) === 'ftyp'],
};
export const RECORDINGS = Object.keys(KINDS);
export function checkRecording(data, ext) {
  const [name, fits] = KINDS[ext];
  if (!fits(data)) throw new Error(`isn't really in the format ${name}`);
}
export const describeRecording = (data, ext) => `${KINDS[ext][0]} recording, ${Math.max(1, Math.round(data.length / 1024))} KB`;
