import { deflateSync, inflateSync } from 'node:zlib';

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), sum = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};

/** Encode {w, h, data: RGBA} as a PNG. It only has an alpha channel when some pixel needs one. */
export function encodePng({ w, h, data }) {
  let ch = 3;
  for (let i = 3; i < data.length && ch === 3; i += 4) if (data[i] !== 255) ch = 4;
  const raw = Buffer.alloc((w * ch + 1) * h);
  for (let y = 0, o = 0; y < h; y++) {
    raw[o++] = y ? 2 : 0; // "up" filter: flat areas compress to almost nothing
    for (let x = 0; x < w; x++) for (let k = 0; k < ch; k++) { const i = (y * w + x) * 4 + k; raw[o++] = y ? data[i] - data[i - w * 4] : data[i]; }
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = ch === 4 ? 6 : 2;
  return Buffer.concat([SIG, chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}

const MAX_PIXELS = 4096 * 4096;
/** [width, height] from the header, without decoding anything. */
export function pngSize(buf) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(SIG)) throw new Error('not a PNG file');
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}
/** Decode 8-bit, non-interlaced PNGs to {w, h, data: RGBA}. */
export function decodePng(buf) {
  const [w, h] = pngSize(buf), depth = buf[24], type = buf[25], ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (depth !== 8 || !ch || buf[28]) throw new Error('only 8-bit, non-interlaced PNGs are supported');
  if (!w || !h || w * h > MAX_PIXELS) throw new Error(`PNG is ${w}x${h}; the limit is 4096x4096`);
  const idat = []; let pal = null, alpha = null;
  for (let p = 8; p + 12 <= buf.length;) {
    const n = buf.readUInt32BE(p), t = buf.toString('latin1', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + n);
    if (t === 'IDAT') idat.push(d);
    if (t === 'PLTE') pal = d;
    if (t === 'tRNS') alpha = d;
    if (t === 'IEND') break;
    p += n + 12;
  }
  const bpr = w * ch, raw = inflateSync(Buffer.concat(idat), { maxOutputLength: (bpr + 1) * h }), px = Buffer.alloc(bpr * h), data = new Uint8Array(w * h * 4);
  if (raw.length < (bpr + 1) * h) throw new Error('PNG data is truncated');
  for (let y = 0; y < h; y++) {
    const f = raw[y * (bpr + 1)];
    for (let i = 0; i < bpr; i++) {
      const a = i >= ch ? px[y * bpr + i - ch] : 0, b = y ? px[(y - 1) * bpr + i] : 0, c = y && i >= ch ? px[(y - 1) * bpr + i - ch] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      px[y * bpr + i] = raw[y * (bpr + 1) + 1 + i] + (f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0);
    }
  }
  for (let i = 0; i < w * h; i++) {
    const s = i * ch, o = i * 4;
    if (type === 3) {
      const k = px[s];
      if (!pal || k * 3 + 2 >= pal.length) throw new Error('PNG palette is damaged');
      data.set([pal[k * 3], pal[k * 3 + 1], pal[k * 3 + 2], alpha?.[k] ?? 255], o);
    }
    else if (ch < 3) data.set([px[s], px[s], px[s], ch === 2 ? px[s + 1] : 255], o);
    else data.set([px[s], px[s + 1], px[s + 2], ch === 4 ? px[s + 3] : 255], o);
  }
  return { w, h, data };
}
