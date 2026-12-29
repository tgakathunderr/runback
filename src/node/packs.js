import { gzipSync } from 'node:zlib';
import { encodePng } from './png.js';
import { shrink } from './gltf-look.js';

const BLOCK = 512, NAME = 100;
/** A .tar.gz from a list of {name, data, run}. Unlike a folder written on Windows, it remembers which files are programs. */
export function tarball(files, time = Date.now()) {
  const field = (n, len) => `${n.toString(8).padStart(len - 1, '0')}\0`, parts = [];
  for (const { name, data, run } of files) {
    const body = Buffer.from(data), h = Buffer.alloc(BLOCK);
    if (Buffer.byteLength(name) > NAME) throw new Error(`the name ${name} is too long for a package`);
    h.write(name, 0); h.write(field(run ? 0o755 : 0o644, 8), 100); h.write(field(0, 8), 108); h.write(field(0, 8), 116); h.write(field(body.length, 12), 124); h.write(field(Math.floor(time / 1000), 12), 136);
    h.write('        ', 148); h.write('0', 156); h.write('ustar\x0000', 257, 'latin1');
    h.write(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
    parts.push(h, body, Buffer.alloc((BLOCK - body.length % BLOCK) % BLOCK));
  }
  return gzipSync(Buffer.concat([...parts, Buffer.alloc(BLOCK * 2)]), { level: 9 });
}
/** A Windows icon with a picture for each size. Small ones are plain bitmaps, which every tool can read. */
export function ico(image, sizes = [16, 32, 48, 256]) {
  const pics = sizes.map((n) => { const p = shrink(image, n); return { n, data: n < 256 ? bitmap(p) : encodePng(p) }; }), head = Buffer.alloc(6 + pics.length * 16);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(pics.length, 4);
  let at = head.length;
  pics.forEach(({ n, data }, i) => {
    const o = 6 + i * 16;
    head[o] = n & 255; head[o + 1] = n & 255; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(data.length, o + 8); head.writeUInt32LE(at, o + 12);
    at += data.length;
  });
  return Buffer.concat([head, ...pics.map((p) => p.data)]);
}
function bitmap({ w, h, data }) {
  const rows = w * h * 4, out = Buffer.alloc(40 + rows + Math.ceil(w / 32) * 4 * h);
  out.writeUInt32LE(40, 0); out.writeInt32LE(w, 4); out.writeInt32LE(h * 2, 8); out.writeUInt16LE(1, 12); out.writeUInt16LE(32, 14); out.writeUInt32LE(rows, 20);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, o = 40 + ((h - 1 - y) * w + x) * 4; out[o] = data[i + 2]; out[o + 1] = data[i + 1]; out[o + 2] = data[i]; out[o + 3] = data[i + 3]; }
  return out;
}
/** A Mac icon: the picture as a PNG in a tiny container. */
export function icns(image) {
  const png = encodePng(shrink(image, 512)), n = Buffer.alloc(16);
  n.write('icns', 0); n.writeUInt32BE(png.length + 16, 4); n.write('ic09', 8); n.writeUInt32BE(png.length + 8, 12);
  return Buffer.concat([n, png]);
}
