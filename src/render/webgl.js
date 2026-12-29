import { getSprite } from '../assets/sprite.js';
import { lin, skyRays, TONES } from './look.js';
import { planes, touches } from './lights.js';
import { batchKey, isGlass } from './batch.js';
import { gatherLight, spareTime, BLOCKS } from './bounce.js';
import { GlPost } from './webgl-post.js';
import { DULL } from './mirror.js';
import { paintsOf } from '../assets/paint.js';
import { Program, UNIT } from './webgl-program.js';
import { BONE_ROW, meshVs, meshFs, depthVs, DEPTH_FS, FULL_VS, SKY_FS } from './glsl.js';

const FLOATS = 31, SUN_MAP = 2048, SPOT_MAP = 1024;
const MAPS = [['tex', 'uTex', 'uHasTex'], ['normal', 'uNormal', 'uHasNormal'], ['surface', 'uSurface', 'uHasSurface'], ['glowMap', 'uGlowMap', 'uHasGlowMap']];

/** Scripts could write new formulas all the time; this many different ones are kept. */
const MOST_SHADERS = 200;
/** WebGL2 renderer. Draws the same frame description as the software one, batched by instancing. */
export class GlRenderer {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser has no WebGL2.');
    this.canvas = canvas; this.meshes = new Map(); this.textures = new Map(); this.buf = new Float32Array(FLOATS * 256);
    this.shaders = new Map(); this.busy = false; this.shader('surface'); this.shader('depth'); this.sky = this.program(FULL_VS, SKY_FS);
    this.inst = gl.createBuffer(); this.empty = gl.createVertexArray();
    this.boneTex = gl.createTexture(); this.boneAt = new Map(); this.grid = { tex: null, size: '', version: 0 };
    this.fbo = gl.createFramebuffer();
    this.shadows = { sun: this.shadowMaps(1, 1), spots: this.shadowMaps(1, 1) };
    this.post = new GlPost(gl, (fs) => this.program(FULL_VS, fs), this.empty);
  }
  program(vs, fs) { return new Program(this.gl, vs, fs); }
  /** The program for a surface, its reflections (mirror) or its shadow (depth). Each paint has its own, made when it is first seen. */
  shader(kind, paint = null) {
    const key = `${kind}|${paint?.key || ''}`, hit = this.shaders.get(key);
    if (hit) return hit;
    if (this.shaders.size >= MOST_SHADERS) this.forget();
    const made = kind === 'depth' ? this.program(depthVs(paint), DEPTH_FS) : this.program(meshVs(paint), meshFs(paint, kind === 'mirror'));
    this.shaders.set(key, made); return made;
  }
  /** Let go of the paints, but not of the programs that everything else needs. */
  forget() { for (const [key, s] of this.shaders) if (!key.endsWith('|')) { this.gl.deleteProgram(s.p); this.shaders.delete(key); } }
  /** The same, but until a paint is translated, and if it can't be, things look as they would without. Null if there is nothing to draw with yet. */
  soon(kind, paint) {
    const s = this.shader(kind, paint), plain = kind === 'mirror' ? null : this.shader(kind);
    if (s.failed) return plain;
    if (!s.ready) { this.busy = true; return plain; }
    try { return s.u && s; } catch (e) { s.failed = true; console.error(`Runback can't draw this paint: ${paint?.key}\n${e.message}`); return plain; }
  }
  /** Have all the paints of a game translated ahead of time, so that none has to be waited for later. */
  prepare(bundle) {
    for (const { part, paint } of paintsOf(bundle)) {
      this.shader('surface', paint);
      if (paint.js.move) this.shader('depth', paint);
      if (part.rough < DULL || paint.js.rough) this.shader('mirror', paint);
    }
  }
  /** Start drawing surfaces of one kind. share(u) sets what only this kind needs. */
  begin(kind, f, hdr, share) { this.pass = { kind, f, hdr, share, ready: new Set() }; this.surface = null; }
  /** Switch to the program for this paint, telling it about the scene the first time. False if there is none yet. */
  use(paint) {
    const gl = this.gl, { kind, f, hdr, share, ready } = this.pass, s = this.soon(kind, paint);
    if (!s || s === this.surface) return !!s;
    if (ready.has(s)) { this.surface = s; gl.useProgram(s.p); return true; }
    ready.add(s); this.setScene(f, hdr, s); this.setGrid(); share?.(s.u);
    if (s.u.uTime) gl.uniform1f(s.u.uTime, f.time);
    return true;
  }
  /** A stack of depth pictures, one for each light that casts shadows. */
  shadowMaps(size, layers) {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT24, size, size, layers);
    for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, x);
    return { tex, size, layers };
  }
  mesh(d) {
    const hit = this.meshes.get(d.key);
    if (hit?.src === d.mesh) return hit;
    const gl = this.gl, m = d.mesh, vao = gl.createVertexArray(), buffers = [];
    if (hit) { hit.buffers.forEach((b) => gl.deleteBuffer(b)); gl.deleteVertexArray(hit.vao); }
    gl.bindVertexArray(vao);
    const fill = (target, data) => { const b = gl.createBuffer(); buffers.push(b); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); };
    const attr = (i, data, n) => {
      fill(gl.ARRAY_BUFFER, data);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0);
    };
    attr(0, m.positions, 3); attr(1, m.normals, 3); attr(2, m.uvs, 2);
    if (m.colors) attr(3, m.colors, 3);
    if (m.joints) { attr(12, m.joints, 4); attr(13, m.weights, 4); }
    fill(gl.ELEMENT_ARRAY_BUFFER, m.indices);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.inst);
    [[4, 4, 0], [5, 4, 4], [6, 4, 8], [7, 4, 12], [8, 4, 16], [9, 4, 20], [10, 4, 24], [11, 3, 28]].forEach(([i, n, o]) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, FLOATS * 4, o * 4);
      gl.vertexAttribDivisor(i, 1);
    });
    const out = { vao, n: m.indices.length, src: m, buffers };
    this.meshes.set(d.key, out);
    return out;
  }
  texture(bundle, name, smooth) {
    const s = getSprite(bundle, name), key = `${name}|${smooth}`, hit = this.textures.get(key);
    if (!s) return null;
    if (hit?.src === s) return hit.tex;
    const gl = this.gl, tex = gl.createTexture(), fine = gl.getExtension('EXT_texture_filter_anisotropic');
    if (hit) gl.deleteTexture(hit.tex);
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, s.w, s.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(s.data));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, smooth ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smooth ? gl.LINEAR_MIPMAP_LINEAR : s.frames > 1 ? gl.NEAREST : gl.NEAREST_MIPMAP_LINEAR);
    if (smooth && fine) gl.texParameterf(gl.TEXTURE_2D, fine.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    this.textures.set(key, { src: s, tex });
    return tex;
  }
  /** Send every skeleton in the picture to the graphics card and remember where each one starts. */
  bones(draws) {
    const gl = this.gl, skins = [...new Set(draws.map((d) => d.skin).filter(Boolean))];
    this.boneAt = new Map();
    if (!skins.length) return;
    const rows = Math.ceil(skins.reduce((n, s) => n + s.length, 0) / 4 / BONE_ROW), data = new Float32Array(rows * BONE_ROW * 4);
    let at = 0;
    for (const s of skins) { data.set(s, at); this.boneAt.set(s, at / 16 + 1); at += s.length; }
    gl.activeTexture(gl.TEXTURE0 + UNIT.uBones);
    gl.bindTexture(gl.TEXTURE_2D, this.boneTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, BONE_ROW, rows, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }
  /** Hand over the light that surfaces pass on to each other. Without any, an empty box satisfies the shader. */
  receive(f, spent) {
    const gl = this.gl, g = f.bounce && gatherLight(f.bounce, spareTime(spent)), n = g ? g.n : [1, 1, 1], size = n.join(), old = this.grid;
    gl.activeTexture(gl.TEXTURE0 + UNIT.uBounce);
    if (old.size !== size) {
      gl.deleteTexture(old.tex);
      this.grid = { tex: gl.createTexture(), size, data: null };
      gl.bindTexture(gl.TEXTURE_3D, this.grid.tex);
      gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA16F, n[0], n[1], n[2] * BLOCKS);
      for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, x);
    }
    gl.bindTexture(gl.TEXTURE_3D, this.grid.tex);
    if (g && (this.grid.data !== g.data || this.grid.version !== g.version)) { gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, n[0], n[1], n[2] * BLOCKS, gl.RGBA, gl.FLOAT, g.data); Object.assign(this.grid, { data: g.data, version: g.version }); }
    gl.activeTexture(gl.TEXTURE0);
    Object.assign(this.grid, { place: g ? [...g.origin, g.side] : [0, 0, 0, 0], cells: n });
  }
  setGrid() { const { gl, grid, surface: { u } } = this; gl.uniform4f(u.uGrid, ...grid.place); gl.uniform3fv(u.uCells, grid.cells); }
  /** Draw smooth surfaces once more, now that they can see the finished picture. */
  mirrors(f, picture, depth) {
    const gl = this.gl;
    for (const [unit, tex] of [[UNIT.uPicture, picture], [UNIT.uFar, depth]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }
    this.begin('mirror', f, true, (u) => { gl.uniformMatrix4fv(u.uSceneVP, false, f.vp); gl.uniform4f(u.uProj, f.proj[0], f.proj[5], f.proj[10], f.proj[14]); gl.uniform1f(u.uPower, f.effects.reflections); });
    this.runs(this.sorted(f.mirrors, this.state), this.state, this.paint);
    for (const unit of [UNIT.uPicture, UNIT.uFar]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.activeTexture(gl.TEXTURE0);
  }
  /** Draw a run of identical-state instances. */
  batch(list) {
    const gl = this.gl, need = list.length * FLOATS, first = list[0], m = this.mesh(first);
    if (this.buf.length < need) this.buf = new Float32Array(need * 2);
    list.forEach((d, i) => {
      const o = i * FLOATS, c = lin(d.color);
      this.buf.set(d.m, o);
      this.buf.set([c[0], c[1], c[2], d.opacity, ...(d.slide ? [d.slide[0], d.slide[1], d.slide[0] + 1, 1] : d.uv), d.metal, d.rough, d.glow, this.boneAt.get(d.skin) || 0, d.tile[0], d.tile[1], d.k || 0], o + 16);
    });
    gl.bindVertexArray(m.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferData(gl.ARRAY_BUFFER, this.buf.subarray(0, need), gl.DYNAMIC_DRAW);
    if (!m.src.colors) gl.vertexAttrib3f(3, 1, 1, 1);
    gl.drawElementsInstanced(gl.TRIANGLES, first.count || m.n, gl.UNSIGNED_INT, (first.at || 0) * 4, list.length);
    this.calls++;
  }
  runs(list, key, draw) { for (let i = 0; i < list.length;) {
    let j = i + 1;
    const k = key(list[i]);
    while (j < list.length && key(list[j]) === k) j++;
    draw(list.slice(i, j));
    i = j;
  } }
  sorted(list, key) { return list.map((d) => [key(d), d]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map((x) => x[1]); }

  /** Draw what each light sees, so the main picture can tell what is in shadow. */
  castShadows(f) {
    const gl = this.gl, moved = (d) => (d.paint?.js.move ? d.paint : null), shape = (d) => `${moved(d)?.key || ''}|${d.key}|${d.at || 0}`, casters = this.sorted(f.draws.filter((d) => d.shadow && !d.soft && !(d.opacity < 0.5)), shape), spots = f.lights.filter((l) => l.map).map((l) => l.map);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    for (const [kind, maps, size] of [['sun', f.sun?.maps || [], SUN_MAP], ['spots', spots, SPOT_MAP]]) {
      if (!maps.length) continue;
      gl.activeTexture(gl.TEXTURE0 + (kind === 'sun' ? UNIT.uShadow : UNIT.uSpots));
      if (this.shadows[kind].layers < maps.length || this.shadows[kind].size !== size) { gl.deleteTexture(this.shadows[kind].tex); this.shadows[kind] = this.shadowMaps(size, maps.length); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.viewport(0, 0, size, size);
      maps.forEach((m, i) => {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, this.shadows[kind].tex, 0, i);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        let now = null;
        const sides = planes(m.vp).filter((_, k) => k !== 4);
        this.runs(casters.filter((d) => touches(sides, d.ball)), shape, (l) => {
          const s = this.soon('depth', moved(l[0]));
          if (s !== now) { now = s; gl.useProgram(s.p); gl.uniformMatrix4fv(s.u.uVP, false, m.vp); if (s.u.uTime) gl.uniform1f(s.u.uTime, f.time); }
          this.batch(l);
        });
      });
    }
    for (const [kind, unit] of [['sun', UNIT.uShadow], ['spots', UNIT.uSpots]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.shadows[kind].tex); }
    gl.activeTexture(gl.TEXTURE0);
  }
  tone(u, f, hdr) {
    const gl = this.gl, e = f.effects;
    gl.uniform1i(u.uHdr, hdr ? 1 : 0); gl.uniform1i(u.uTone, TONES.indexOf(e.tone)); gl.uniform1f(u.uExposure, e.exposure); gl.uniform1f(u.uContrast, e.contrast); gl.uniform1f(u.uSaturation, e.saturation);
  }
  paintSky(f, hdr) {
    const gl = this.gl, { u, p } = this.sky, T = lin(f.sky.top), flat = f.flat || f.cam.ortho > 0;
    gl.useProgram(p); this.tone(u, f, hdr);
    gl.uniform3fv(u.uT, T); gl.uniform3fv(u.uB, lin(f.sky.bottom)); gl.uniform1i(u.uFlat, flat ? 1 : 0);
    gl.uniform4f(u.uFog, ...(f.fog ? [...f.fog.color, 1] : [0, 0, 0, 0]));
    gl.uniform4f(u.uSky, f.sun && f.sky.sun ? 1 : 0, f.sky.clouds, f.sky.stars, 0);
    gl.uniform1f(u.uDrift, f.time * 0.02);
    if (!flat) { const [r, up, a] = skyRays(f); gl.uniform3fv(u.uRight, r); gl.uniform3fv(u.uUp, up); gl.uniform3fv(u.uAhead, a); }
    if (f.sun) { gl.uniform3fv(u.uSunDir, f.sun.dir); gl.uniform3fv(u.uSunCol, f.sun.color); }
    gl.uniform3fv(u.uCloud, f.sun ? f.sun.color.map((c, i) => c * Math.max(0.25, -f.sun.dir[1]) * 0.9 + T[i] * 0.2) : [0.9, 0.9, 0.9]);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /** Everything about the scene that all its surfaces share. */
  setScene(f, hdr, program) {
    const gl = this.gl, { u, p } = this.surface = program, sun = f.sun?.maps || [], spots = f.lights.filter((l) => l.map).map((l) => l.map);
    gl.useProgram(p); this.tone(u, f, hdr);
    gl.uniformMatrix4fv(u.uVP, false, f.vp);
    gl.uniform3fv(u.uEye, f.eye); gl.uniform3f(u.uFwd, -f.view[2], -f.view[6], -f.view[10]); gl.uniform1i(u.uOrtho, f.cam.ortho > 0 ? 1 : 0);
    gl.uniform3fv(u.uSkyT, f.sky.top); gl.uniform3fv(u.uSkyB, f.sky.bottom); gl.uniform1f(u.uAmb, f.ambient);
    gl.uniform1i(u.uHasSun, f.sun ? 1 : 0); gl.uniform1i(u.uSunMaps, sun.length);
    if (f.sun) { gl.uniform3fv(u.uSunDir, f.sun.dir); gl.uniform3fv(u.uSunCol, f.sun.color); }
    if (sun.length) { gl.uniformMatrix4fv(u.uSunVP, false, sun.flatMap((m) => [...m.vp])); gl.uniform1fv(u.uSunTexel, sun.map((m) => 2 * m.r / SUN_MAP)); }
    if (spots.length) { gl.uniformMatrix4fv(u.uSpotVP, false, spots.flatMap((m) => [...m.vp])); gl.uniform1fv(u.uSpotTexel, spots.map((m) => m.spread / SPOT_MAP)); }
    gl.uniform4f(u.uFog, ...(f.fog ? [...f.fog.color, 1] : [0, 0, 0, 0])); gl.uniform2f(u.uFogR, f.fog?.near ?? 0, f.fog?.far ?? 1);
    gl.uniform1i(u.uN, f.lights.length);
    if (!f.lights.length) return;
    gl.uniform4fv(u.uLp, f.lights.flatMap((l) => [...l.p, l.range]));
    gl.uniform4fv(u.uLd, f.lights.flatMap((l) => [...(l.dir || [0, 0, 0]), l.dir ? l.cos : -1]));
    gl.uniform4fv(u.uLc, f.lights.flatMap((l) => [...l.color, l.map ? l.map.n : -1]));
  }
  /** What a run of draws with the same surface needs. */
  setSurface(bundle, d, glass) {
    const gl = this.gl, { u } = this.surface;
    MAPS.forEach(([field, , has], unit) => {
      const tex = d[field] && this.texture(bundle, d[field], unit > 0 || !!d.smooth);
      gl.uniform1i(u[has], tex ? 1 : 0);
      if (tex) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u.uLit, d.lit ? 1 : 0); gl.uniform1i(u.uSoft, d.soft ? 1 : 0); gl.uniform1i(u.uBlend, glass ? 1 : 0);
    gl.uniform1i(u.uHasGlowColor, d.glowColor ? 1 : 0);
    if (d.glowColor) gl.uniform3fv(u.uGlowColor, lin(d.glowColor));
    if (d.two) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
  }

  render(bundle, f, spent) {
    const gl = this.gl, { width: W, height: H } = this.canvas, seen = f.draws.filter((d) => d.seen);
    this.calls = 0; this.busy = false;
    this.bones(f.draws);
    if (!f.flat) this.castShadows(f);
    const hdr = this.post.begin(W, H, f);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    this.paintSky(f, hdr);
    this.receive(f, spent); this.begin('surface', f, hdr);
    const state = this.state = batchKey, dist = (d) => (d.m[12] - f.eye[0]) ** 2 + (d.m[13] - f.eye[1]) ** 2 + (d.m[14] - f.eye[2]) ** 2;
    const paint = this.paint = (l) => { if (!this.use(l[0].paint || null)) return; this.setSurface(bundle, l[0], isGlass(l[0])); this.batch(l); };
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    if (f.flat) { gl.enable(gl.BLEND); this.runs([...seen].sort((a, b) => a.layer - b.layer || a.z - b.z), state, paint); this.post.end(f, this); return; }
    gl.enable(gl.DEPTH_TEST);
    this.runs(this.sorted(seen.filter((d) => !isGlass(d)), state), state, paint);
    gl.enable(gl.BLEND); gl.depthMask(false);
    this.runs(seen.filter(isGlass).sort((a, b) => dist(b) - dist(a)), state, paint);
    gl.depthMask(true);
    this.post.end(f, this);
  }
}
