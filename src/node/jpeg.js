/** JPEG decoder for model textures: baseline and progressive, 8 bits per channel. */
const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const MAX_PIXELS = 8192 * 8192;
const bad = (why) => { throw new Error(`can't read this JPEG: ${why}`); };

/** Codes of each length become a lookup from (length, code) to a value. */
function huffman(counts, values) {
  const table = new Map();
  let code = 0, k = 0;
  counts.forEach((n, i) => { for (let j = 0; j < n; j++) table.set(((i + 1) << 16) | code++, values[k++]); code <<= 1; });
  return table;
}
/** Reads single bits of a scan, skipping stuffed zeros and stopping at markers. */
class Bits {
  constructor(buf, at) { this.buf = buf; this.at = at; this.left = 0; this.byte = 0; }
  bit() {
    if (!this.left) {
      const b = this.buf[this.at];
      if (b === undefined || (b === 0xff && this.buf[this.at + 1] !== 0)) this.byte = 0; // past the data: read zeros
      else { this.byte = b; this.at += b === 0xff ? 2 : 1; }
      this.left = 8;
    }
    return (this.byte >> --this.left) & 1;
  }
  bits(n) { let x = 0; while (n--) x = (x << 1) | this.bit(); return x; }
  /** A signed number stored in n bits. */
  signed(n) { const x = n ? this.bits(n) : 0; return n && x < 1 << (n - 1) ? x - (1 << n) + 1 : x; }
  code(table) {
    let c = 0;
    for (let n = 1; n <= 16; n++) { c = (c << 1) | this.bit(); const v = table.get((n << 16) | c); if (v !== undefined) return v; }
    return bad('its data is damaged');
  }
  /** Move past a restart marker. */
  restart() {
    this.left = 0;
    if (this.buf[this.at] === 0xff && this.buf[this.at + 1] >= 0xd0 && this.buf[this.at + 1] <= 0xd7) this.at += 2;
  }
}

/** Decode to {w, h, data: RGBA}. */
export function decodeJpeg(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8) bad('it is not a JPEG file');
  const quant = [], dc = [], ac = [];
  let frame = null, every = 0, adobe = -1, p = 2;
  while (p + 4 <= buf.length) {
    if (buf[p] !== 0xff) { p++; continue; }
    const mark = buf[p + 1];
    if (mark === 0xff || mark === 0 || (mark >= 0xd0 && mark <= 0xd7)) { p += mark === 0xff ? 1 : 2; continue; }
    if (mark === 0xd9) break;
    const n = buf.readUInt16BE(p + 2), d = buf.subarray(p + 4, p + 2 + n);
    p += 2 + n;
    if (mark === 0xdb) for (let i = 0; i < d.length;) { const wide = d[i] >> 4, id = d[i++] & 15, t = quant[id] = new Int32Array(64); for (let k = 0; k < 64; k++) { t[ZIGZAG[k]] = wide ? d.readUInt16BE(i) : d[i]; i += wide ? 2 : 1; } }
    else if (mark === 0xc4) for (let i = 0; i < d.length;) { const id = d[i++], counts = [...d.subarray(i, i += 16)], total = counts.reduce((a, b) => a + b, 0); (id >> 4 ? ac : dc)[id & 15] = huffman(counts, d.subarray(i, i += total)); }
    else if (mark === 0xc0 || mark === 0xc1 || mark === 0xc2) frame = startFrame(d, mark === 0xc2);
    else if (mark > 0xc2 && mark < 0xd0 && mark !== 0xc8 && mark !== 0xcc) bad('it uses a rare kind of compression; save it as a normal JPEG or PNG');
    else if (mark === 0xdd) every = d.readUInt16BE(0);
    else if (mark === 0xee && d.toString('latin1', 0, 5) === 'Adobe') adobe = d[11];
    else if (mark === 0xda) { if (!frame) bad('its header is missing'); p = scan(buf, p, d, frame, dc, ac, every); }
  }
  if (!frame) bad('it holds no picture');
  return paint(frame, quant, adobe);
}

function startFrame(d, progressive) {
  const h = d.readUInt16BE(1), w = d.readUInt16BE(3), comps = [];
  if (d[0] !== 8) bad('only 8 bits per channel are supported');
  if (!w || !h || w * h > MAX_PIXELS) bad(`it is ${w}x${h} pixels`);
  if (d[5] !== 1 && d[5] !== 3) bad(`it has ${d[5]} colour channels; save it as RGB`);
  for (let i = 0; i < d[5]; i++) comps.push({ id: d[6 + i * 3], hs: d[7 + i * 3] >> 4, vs: d[7 + i * 3] & 15, q: d[8 + i * 3], pred: 0 });
  if (comps.some((c) => !c.hs || !c.vs || c.hs > 4 || c.vs > 4)) bad('its channel sizes make no sense');
  const H = Math.max(...comps.map((c) => c.hs)), V = Math.max(...comps.map((c) => c.vs)), across = Math.ceil(w / 8 / H), down = Math.ceil(h / 8 / V);
  for (const c of comps) Object.assign(c, { bw: across * c.hs, bh: down * c.vs, cols: Math.ceil(Math.ceil(w * c.hs / H) / 8), rows: Math.ceil(Math.ceil(h * c.vs / V) / 8), data: new Int16Array(across * c.hs * down * c.vs * 64) });
  return { w, h, comps, H, V, across, down, progressive };
}

/** Read one scan into the coefficients. Returns where the file goes on. */
function scan(buf, at, d, f, dcs, acs, every) {
  const n = d[0], parts = [], from = d[1 + n * 2], to = d[2 + n * 2], high = d[3 + n * 2] >> 4, low = d[3 + n * 2] & 15, bits = new Bits(buf, at);
  for (let i = 0; i < n; i++) {
    const c = f.comps.find((x) => x.id === d[1 + i * 2]);
    if (!c) bad('a scan names a channel that does not exist');
    c.pred = 0; parts.push({ c, dc: dcs[d[2 + i * 2] >> 4], ac: acs[d[2 + i * 2] & 15] });
  }
  const run = { eob: 0 }, read = !f.progressive ? whole : from === 0 ? (high ? refineDc : firstDc) : high ? refineAc : firstAc;
  const block = ({ c, dc, ac }, x, y) => read(bits, c.data, (y * c.bw + x) * 64, { c, dc, ac, from, to, low, run });
  const one = parts.length === 1 ? parts[0] : null, total = one ? one.c.cols * one.c.rows : f.across * f.down;
  for (let i = 0; i < total; i++) {
    if (every && i && i % every === 0) { bits.restart(); run.eob = 0; for (const p of parts) p.c.pred = 0; }
    if (one) { block(one, i % one.c.cols, Math.floor(i / one.c.cols)); continue; }
    const mx = i % f.across, my = Math.floor(i / f.across);
    for (const p of parts) for (let v = 0; v < p.c.vs; v++) for (let h = 0; h < p.c.hs; h++) block(p, mx * p.c.hs + h, my * p.c.vs + v);
  }
  let end = bits.at;
  while (end + 1 < buf.length && !(buf[end] === 0xff && buf[end + 1] !== 0 && !(buf[end + 1] >= 0xd0 && buf[end + 1] <= 0xd7))) end++;
  return end;
}
function whole(b, D, o, { c, dc, ac }) {
  D[o] = c.pred += b.signed(b.code(dc));
  for (let k = 1; k < 64; k++) {
    const rs = b.code(ac), s = rs & 15, r = rs >> 4;
    if (!s) { if (r < 15) break; k += 15; continue; }
    k += r;
    if (k > 63) break;
    D[o + ZIGZAG[k]] = b.signed(s);
  }
}
function firstDc(b, D, o, { c, dc, low }) { D[o] = (c.pred += b.signed(b.code(dc))) * (1 << low); }
function refineDc(b, D, o, { low }) { if (b.bit()) D[o] |= 1 << low; }
function firstAc(b, D, o, { ac, from, to, low, run }) {
  if (run.eob) { run.eob--; return; }
  for (let k = from; k <= to; k++) {
    const rs = b.code(ac), s = rs & 15, r = rs >> 4;
    if (!s) { if (r < 15) { run.eob = (1 << r) - 1 + b.bits(r); return; } k += 15; continue; }
    k += r;
    D[o + ZIGZAG[k]] = b.signed(s) * (1 << low);
  }
}
function refineAc(b, D, o, { ac, from, to, low, run }) {
  const step = 1 << low, more = (i) => { if (b.bit() && !(D[i] & step)) D[i] += D[i] > 0 ? step : -step; };
  let k = from;
  if (!run.eob) for (; k <= to; k++) {
    const rs = b.code(ac), s = rs & 15;
    let r = rs >> 4, fresh = 0;
    if (s) fresh = b.bit() ? step : -step;
    else if (r < 15) { run.eob = (1 << r) + b.bits(r); break; }
    for (; k <= to; k++) {
      const i = o + ZIGZAG[k];
      if (D[i]) more(i); else if (!r--) { if (fresh) D[i] = fresh; break; }
    }
  }
  if (run.eob) { for (; k <= to; k++) if (D[o + ZIGZAG[k]]) more(o + ZIGZAG[k]); run.eob--; }
}

const COS = Float64Array.from({ length: 64 }, (_, i) => Math.cos((2 * (i >> 3) + 1) * (i & 7) * Math.PI / 16) * (i & 7 ? 0.5 : Math.SQRT1_2 / 2));
/** Turn a channel's coefficients into pixels. */
function pixels(c, quant) {
  const W = c.bw * 8, out = new Uint8ClampedArray(W * c.bh * 8), t = new Float64Array(64), q = quant[c.q] || bad('a quality table is missing');
  for (let by = 0; by < c.bh; by++) for (let bx = 0; bx < c.bw; bx++) {
    const o = (by * c.bw + bx) * 64;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { let s = 0; for (let u = 0; u < 8; u++) { const k = c.data[o + y * 8 + u]; if (k) s += k * q[y * 8 + u] * COS[x * 8 + u]; } t[y * 8 + x] = s; }
    for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) { let s = 0; for (let v = 0; v < 8; v++) s += t[v * 8 + x] * COS[y * 8 + v]; out[(by * 8 + y) * W + bx * 8 + x] = s + 128; }
  }
  return { W, out };
}
function paint({ w, h, comps, H, V }, quant, adobe) {
  const px = comps.map((c) => ({ ...pixels(c, quant), kx: c.hs / H, ky: c.vs / V })), data = new Uint8ClampedArray(w * h * 4), rgb = comps.length === 3 && adobe === 0;
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    const [a, b, c] = px.map((p) => p.out[Math.floor(y * p.ky) * p.W + Math.floor(x * p.kx)]);
    if (px.length === 1) data[o] = data[o + 1] = data[o + 2] = a;
    else if (rgb) { data[o] = a; data[o + 1] = b; data[o + 2] = c; }
    else { data[o] = a + 1.402 * (c - 128); data[o + 1] = a - 0.344136 * (b - 128) - 0.714136 * (c - 128); data[o + 2] = a + 1.772 * (b - 128); }
    data[o + 3] = 255;
  }
  return { w, h, data: new Uint8Array(data.buffer) };
}
