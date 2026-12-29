import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { getSprite } from '../src/assets/sprite.js';
import { renderSound, soundSlices, checkSound } from '../src/assets/sound.js';
import { buildMesh, getMesh, meshBounds, tileBox } from '../src/assets/mesh.js';
import { encodePng, decodePng } from '../src/node/png.js';
import { encodeWav } from '../src/node/wav.js';
import { importGltf } from '../src/node/gltf.js';
import { tempDir } from './tmp.js';
import { near } from './helpers.js';

const outward = (m) => { // every triangle of a convex, centred shape must face away from the middle
  for (let i = 0; i < m.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [...m.positions.slice(m.indices[i + k] * 3, m.indices[i + k] * 3 + 3)]), u = b.map((x, k) => x - a[k]), w = c.map((x, k) => x - a[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    if (Math.hypot(...n) > 1e-9 && n[0] * (a[0] + b[0] + c[0]) + n[1] * (a[1] + b[1] + c[1]) + n[2] * (a[2] + b[2] + c[2]) < -1e-6) return false;
  }
  return true;
};

test('every primitive is closed, faces outward and fills a unit box', () => {
  for (const shape of ['box', 'sphere', 'capsule', 'cylinder', 'cone', 'wedge']) {
    const m = getMesh({}, shape, [1, 2, 1]), b = meshBounds(m);
    assert.ok(outward(m), `${shape} has inside-out triangles`);
    assert.ok(near(b.lo[0], -0.5, 0.02) && near(b.hi[0], 0.5, 0.02), `${shape} spans ${b.lo} to ${b.hi}`);
  }
});
test('a mesh of parts keeps each part where it was put and in its own colour', () => {
  const m = buildMesh({ parts: [{ shape: 'box', size: 1, color: '#ff0000' }, { shape: 'box', size: 1, pos: [3, 0, 0], color: '#0000ff' }] }), b = meshBounds(m);
  assert.deepEqual([...b.hi], [3.5, 0.5, 0.5]);
  assert.deepEqual([[...m.colors.slice(0, 3)], [...m.colors.slice(-3)]], [[1, 0, 0], [0, 0, 1]]);
});
test('height maps and lathe profiles build finite geometry', () => {
  for (const src of [{ heights: [[0, 1], [1, 0]], size: [4, 1, 4] }, { profile: [[0, 0], [1, 0], [0.5, 2], [0, 2]], segments: 8 }]) {
    const m = buildMesh(src);
    assert.ok(m.indices.length > 0 && [...m.positions].every(Number.isFinite));
  }
});
test('terrain is painted with letters, which run into each other', () => {
  const heights = [[0, 0, 0], [0, 1, 0]], m = buildMesh({ heights, size: [4, 1, 4], paint: ['ab'], palette: { a: '#ff0000', b: '#0000ff' } });
  assert.deepEqual([...m.colors.slice(0, 9)], [1, 0, 0, 0.5, 0, 0.5, 0, 0, 1]); assert.equal(m.colors.length, m.positions.length); assert.equal(buildMesh({ heights }).colors, undefined);
  assert.deepEqual([...buildMesh({ heights, paint: ['w', 'k'] }).colors.slice(0, 3)], [1, 1, 1], 'letters that every sprite knows work here, too');
  assert.throws(() => buildMesh({ heights, paint: ['ab', 'a?'], palette: { a: 'red', b: 'blue' } }), /row 2 of paint uses "\?".*a, b/); assert.throws(() => buildMesh({ heights, paint: ['ab', 'a'] }), /as long as/); assert.throws(() => buildMesh({ heights, paint: 'ab' }), /list of rows/);
  assert.throws(() => buildMesh({ heights, paint: ['a'], palette: { a: 'nonsense' } }), /nonsense/);
});
test('tiled boxes repeat their texture once per tile', () => {
  const { mesh } = tileBox(3, 2, 1);
  assert.equal(Math.max(...mesh.uvs), 3);
});

test('text rows become pixels, and frames sit side by side', () => {
  const s = getSprite({ sprites: { a: { frames: [['r.'], ['.b']], palette: { r: '#ff0000', b: '#0000ff' } } } }, 'a');
  assert.deepEqual([s.w, s.h, s.frames], [4, 1, 2]);
  assert.deepEqual([[...s.data.slice(0, 4)], [...s.data.slice(12, 16)], s.data[7]], [[255, 0, 0, 255], [0, 0, 255, 255], 0]);
});
test('a letter outside the palette is named in the error', () => {
  assert.throws(() => getSprite({ sprites: { a: { rows: ['?'] } } }, 'a'), /uses "\?"/);
});
test('procedural patterns are opaque and use both colours', () => {
  for (const k of ['checker', 'stripes', 'bricks', 'noise']) {
    const s = getSprite({ sprites: { p: { [k]: ['#000000', '#ffffff'] } } }, 'p'), reds = new Set([...s.data].filter((_, i) => i % 4 === 0));
    assert.ok(reds.size >= 2, k); assert.ok(s.data[3] === 255);
  }
});

test('PNG files survive a round trip', () => {
  const data = Uint8Array.from({ length: 5 * 3 * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 37) % 256));
  const back = decodePng(encodePng({ w: 5, h: 3, data }));
  assert.deepEqual([back.w, back.h, [...back.data]], [5, 3, [...data]]);
});
test('every PNG row filter decodes', () => {
  const w = 3, rows = [[10, 20, 30], [40, 50, 60], [70, 80, 90], [15, 25, 35], [5, 100, 200]], raw = [];
  const paeth = (a, b, c) => {
    const p = a + b - c, [x, y, z] = [a, b, c].map((q) => Math.abs(p - q));
    return x <= y && x <= z ? a : y <= z ? b : c;
  };
  rows.forEach((r, y) => {
    raw.push(y);
    r.forEach((x, i) => {
      const a = i ? r[i - 1] : 0, b = y ? rows[y - 1][i] : 0, c = y && i ? rows[y - 1][i - 1] : 0;
      raw.push((x - [0, a, b, (a + b) >> 1, paeth(a, b, c)][y] + 256) & 255);
    });
  });
  const chunk = (t, d) => Buffer.concat([Buffer.from([0, 0, d.length >> 8, d.length & 255]), Buffer.from(t), d, Buffer.alloc(4)]), head = Buffer.from([0, 0, 0, w, 0, 0, 0, rows.length, 8, 0, 0, 0, 0]);
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.from(raw))), chunk('IEND', Buffer.alloc(0))]);
  assert.deepEqual([...decodePng(png).data].filter((_, i) => i % 4 === 0), rows.flat());
});
test('damaged or unsupported PNG files are refused', () => {
  const good = encodePng({ w: 2, h: 2, data: new Uint8Array(16) }), deep = Buffer.from(good), huge = Buffer.from(good);
  deep[24] = 16; huge.writeUInt32BE(60000, 16); huge.writeUInt32BE(60000, 20);
  assert.throws(() => decodePng(Buffer.from('hello')), /not a PNG/);
  assert.throws(() => decodePng(deep), /8-bit/);
  assert.throws(() => decodePng(huge), /limit/);
});

test('sounds render the length they ask for, without clipping, and end quietly', () => {
  for (const s of [{ wave: 'saw', freq: 200, to: 50, time: 0.25 }, { wave: 'noise', time: 0.1 }, { notes: 'C4 C4+E4+G4:2 - A3', bpm: 240 }, { wave: 'triangle', steps: [1, 2], vibrato: 5 }]) {
    const x = renderSound(s, 8000);
    assert.ok(x.every((y) => Math.abs(y) <= 1), JSON.stringify(s));
    assert.ok(x.some((y) => Math.abs(y) > 0.05));
    assert.ok(Math.abs(x.at(-1)) < 0.05);
  }
  assert.equal(renderSound({ time: 0.5 }, 8000).length, 4000);
  assert.equal(renderSound({ notes: 'C4 - C4:2', bpm: 60 }, 8000).length, 32000);
});
test('a long sound can be computed in small slices with the same result', () => {
  for (const src of [{ notes: 'C4+E4:4 - A3:2', bpm: 60 }, { wave: 'noise', time: 5, to: 50 }]) {
    const job = soundSlices(src, 8000); let n = 0, r;
    while (!(r = job.next()).done) n++;
    assert.ok(n >= 4, `${n} stops`); assert.deepEqual(r.value, renderSound(src, 8000));
  }
});
test('a bad note is explained', () => {
  const errors = [];
  checkSound({ notes: 'C4 H9', pitch: 3 }, 's', errors);
  assert.match(errors.map((e) => e.msg).join('\n'), /no "pitch"[\s\S]*"H9" isn't a note/);
});
test('WAV files have a correct header and samples', () => {
  const b = encodeWav([0, 1, -1, 2], 8000);
  assert.deepEqual([b.toString('latin1', 0, 4), b.readUInt32LE(24), b.readUInt32LE(40), b.readInt16LE(46), b.readInt16LE(48), b.readInt16LE(50)], ['RIFF', 8000, 8, 32767, -32767, 32767]);
});

function glb(json, bin) {
  const pad = (b, c) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, c)]), j = pad(Buffer.from(JSON.stringify(json)), 32), d = pad(bin, 0);
  const head = (n, t) => { const h = Buffer.alloc(8); h.writeUInt32LE(n, 0); h.writeUInt32LE(t, 4); return h; }, top = Buffer.alloc(12);
  top.write('glTF', 0); top.writeUInt32LE(2, 4); top.writeUInt32LE(12 + 16 + j.length + d.length, 8);
  return Buffer.concat([top, head(j.length, 0x4e4f534a), j, head(d.length, 0x004e4942), d]);
}
const TRIANGLE = (extra = {}) => glb({
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ children: [1], translation: [10, 0, 0] }, { mesh: 0, scale: [2, 2, 2] }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
  materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.25, 1, 0, 1] } }], buffers: [{ byteLength: 42 }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }], ...extra,
}, Buffer.concat([Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer), Buffer.from(new Uint16Array([0, 1, 2]).buffer)]));

test('a GLB model imports with its transforms, normals and colours', (t) => {
  const file = path.join(tempDir(t), 'a.glb');
  fs.writeFileSync(file, TRIANGLE());
  const r = importGltf(file);
  assert.deepEqual([r.vertices, r.triangles, r.mesh.positions, r.mesh.normals.slice(0, 3), r.mesh.colors.slice(0, 3)], [3, 1, [10, 0, 0, 12, 0, 0, 10, 2, 0], [0, 0, 1], [0.5, 1, 0]]);
  assert.ok(buildMesh(r.mesh).indices.length === 3);
});
test('a mirrored model keeps its faces outward', (t) => {
  const file = path.join(tempDir(t), 'a.glb');
  fs.writeFileSync(file, TRIANGLE({ nodes: [{ mesh: 0, scale: [-1, 1, 1] }] }));
  assert.deepEqual(importGltf(file).mesh.indices, [0, 2, 1]);
});
test('a model cannot pull in files from other folders', (t) => {
  const file = path.join(tempDir(t), 'a.gltf');
  fs.writeFileSync(file, JSON.stringify({ buffers: [{ uri: '../secret.bin', byteLength: 1 }] }));
  assert.throws(() => importGltf(file), /same folder/);
});
test('a part of a mesh can repeat its texture', () => {
  const most = (tile) => { const { uvs } = buildMesh({ parts: [{ shape: 'box', ...(tile && { tile }) }] }); return [0, 1].map((k) => Math.max(...uvs.filter((_, i) => i % 2 === k))); };
  assert.deepEqual(most(), [1, 1]); assert.deepEqual(most([3, 1.5]), [3, 1.5]);
  assert.throws(() => buildMesh({ parts: [{ shape: 'box', tile: 3 }] }), /tile.*\[2, 2\]/);
});
