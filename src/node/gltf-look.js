import { decodePng } from './png.js';
import { decodeJpeg } from './jpeg.js';

const tidy = (x) => Math.round(x * 1000) / 1000;

/** Materials as Runback writes them, and the images they use. */
export function importMaterials(r) {
  const { json } = r, cache = new Map(), images = [];
  const picture = (ref) => {
    const i = ref === undefined ? undefined : json.textures?.[ref.index]?.source;
    if (i === undefined) return undefined;
    if (!cache.has(i)) cache.set(i, load(r, i, images));
    return cache.get(i);
  };
  const materials = (json.materials || []).map((m) => {
    const p = m.pbrMetallicRoughness || {}, out = {}, surface = picture(p.metallicRoughnessTexture), glow = Math.max(...(m.emissiveFactor || [0])) * (m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1);
    const put = (k, x, usual) => { if (x !== undefined && x !== usual) out[k] = x; };
    put('texture', picture(p.baseColorTexture)); put('normal', picture(m.normalTexture)); put('surface', surface);
    put('metal', tidy(p.metallicFactor ?? 1), 0); put('rough', tidy(p.roughnessFactor ?? 1));
    if (glow > 0) { put('glow', tidy(glow)); put('glowMap', picture(m.emissiveTexture)); if (!out.glowMap && !out.texture) out.glowColor = m.emissiveFactor.map((x) => tidy(Math.sqrt(x / Math.max(...m.emissiveFactor)))); }
    if (m.alphaMode === 'BLEND' && (p.baseColorFactor?.[3] ?? 1) < 1) out.opacity = tidy(p.baseColorFactor[3]);
    if (m.doubleSided) out.two = true;
    if (!Object.keys(p).length && !out.normal && !out.glow) { delete out.metal; delete out.rough; }
    return out;
  });
  return { materials, images };
}
function load(r, i, images) {
  const img = r.json.images[i], label = (img.name || String(i + 1)).toLowerCase().replace(/\.\w+$/, '').replace(/[^\w-]+/g, '_').slice(0, 40), taken = new Set(images.map((x) => x.name));
  let name = `${r.name}_${label}`;
  for (let k = 2; taken.has(name); k++) name = `${r.name}_${label}_${k}`;
  try {
    const buf = img.bufferView !== undefined ? r.view(img.bufferView) : r.near(img.uri), jpeg = buf[0] === 0xff && buf[1] === 0xd8, png = buf[0] === 0x89 && buf[1] === 0x50;
    if (!jpeg && !png) throw new Error(`${(img.mimeType || 'this kind of image').replace('image/', '')} images are not supported; save it as PNG or JPEG`);
    images.push({ name, ...shrink(jpeg ? decodeJpeg(buf) : decodePng(buf), r.textureSize) });
    return name;
  } catch (e) { r.notes.add(`texture "${label}" was left out: ${e.message}`); return undefined; }
}
/** Average pixels down until the longer side fits. */
export function shrink({ w, h, data }, max) {
  const k = Math.max(w, h) / max;
  if (k <= 1) return { w, h, data };
  const W = Math.max(1, Math.round(w / k)), H = Math.max(1, Math.round(h / k)), out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const x0 = Math.floor(x * w / W), x1 = Math.max(x0 + 1, Math.floor((x + 1) * w / W)), y0 = Math.floor(y * h / H), y1 = Math.max(y0 + 1, Math.floor((y + 1) * h / H)), sum = [0, 0, 0, 0];
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) for (let c = 0; c < 4; c++) sum[c] += data[(j * w + i) * 4 + c];
    sum.forEach((s, c) => { out[(y * W + x) * 4 + c] = Math.round(s / ((x1 - x0) * (y1 - y0))); });
  }
  return { w: W, h: H, data: out };
}
