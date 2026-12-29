import { DOWN_FS, UP_FS, AO_FS, BLUR_FS, FINAL_FS } from './glsl.js';
import { BLOOM_TOP, BLOOM_LEVELS } from './look.js';

const REACH = 0.7, SAMPLES = 4;

/** Draws into a picture that can hold any brightness, then adds bloom and corner shading and brings it to the screen. */
export class GlPost {
  constructor(gl, program, empty) {
    this.gl = gl; this.empty = empty; this.size = '';
    this.float = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    this.run = { down: program(DOWN_FS), up: program(UP_FS), ao: program(AO_FS), blur: program(BLUR_FS), final: program(FINAL_FS) };
  }
  target(w, h, format) {
    const gl = this.gl, tex = gl.createTexture(), fbo = gl.createFramebuffer(), depth = format === gl.DEPTH_COMPONENT24;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    const filter = depth ? gl.NEAREST : gl.LINEAR;
    for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, depth ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }
  /** Get the surfaces to draw on, made anew when the size or kind changes. */
  prepare(W, H, hdr) {
    const key = `${W}x${H}x${hdr}`, gl = this.gl, format = hdr ? gl.RGBA16F : gl.RGBA8;
    if (key === this.size) return;
    this.free(); this.size = key;
    const most = gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES), samples = Math.min(SAMPLES, most?.[0] || 0), buffer = (f) => { const b = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, b); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, f, W, H); return b; };
    this.color = buffer(format); this.deep = buffer(gl.DEPTH_COMPONENT24);
    this.scene = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.deep);
    this.flat = this.target(W, H, format);
    this.levels = []; this.made = [this.flat]; this.mirror = null;
    if (!hdr) return;
    this.depth = this.target(W, H, gl.DEPTH_COMPONENT24);
    this.ao = [0, 1].map(() => this.target(Math.max(1, W >> 1), Math.max(1, H >> 1), format));
    this.made.push(this.depth, ...this.ao);
    for (let w = W, h = H, kept = 0; h > 8 && w > 8 && kept < BLOOM_LEVELS;) { w >>= 1; h >>= 1; this.levels.push(this.target(w, h, format)); if (h <= BLOOM_TOP) kept++; }
    this.made.push(...this.levels);
  }
  free() {
    const gl = this.gl;
    for (const t of this.made || []) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); }
    if (this.scene) { gl.deleteFramebuffer(this.scene); gl.deleteRenderbuffer(this.color); gl.deleteRenderbuffer(this.deep); }
  }
  /** Start a picture. Returns whether light brighter than white is kept. */
  begin(W, H, f) {
    const gl = this.gl;
    this.hdr = this.float && f.effects.on;
    this.prepare(W, H, this.hdr);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene);
    gl.viewport(0, 0, W, H); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
    return this.hdr;
  }
  pass(name, to, textures, set) {
    const gl = this.gl, { p, u } = this.run[name];
    gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fbo ?? null);
    gl.viewport(0, 0, to?.w ?? this.flat.w, to?.h ?? this.flat.h);
    textures.forEach(([k, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(u[k], i); });
    gl.activeTexture(gl.TEXTURE0);
    set?.(u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  end(f, renderer) {
    const gl = this.gl, { w, h } = this.flat, e = f.effects;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    this.resolve(this.flat, gl.COLOR_BUFFER_BIT);
    gl.bindVertexArray(this.empty);
    const ao = this.hdr && e.ao > 0, bloom = this.hdr && e.bloom > 0 && this.levels.length > 0;
    if (ao) this.corners(f);
    if (bloom) this.bloom();
    const mirrors = this.hdr && f.mirrors.length > 0 ? this.reflect(f, renderer, ao) : null;
    const top = this.levels.find((l) => l.h <= BLOOM_TOP);
    this.pass('final', null, [['uTex', this.flat], ['uBloomTex', bloom ? top : this.flat], ['uAoTex', ao ? this.ao[1] : this.flat], ['uMirrorTex', mirrors || this.flat]], (u) => {
      renderer.tone(u, f, this.hdr);
      gl.uniform1f(u.uBloom, bloom ? e.bloom : 0); gl.uniform1f(u.uAo, ao ? e.ao : 0); gl.uniform1f(u.uVignette, e.vignette); gl.uniform1i(u.uMirrors, mirrors ? 1 : 0);
    });
    [0, 1, 2, 3].forEach((i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }); // never leave a target bound where the next picture reads
    gl.activeTexture(gl.TEXTURE0);
    gl.viewport(0, 0, w, h);
  }
  resolve(to, what) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.scene); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.fbo);
    gl.blitFramebuffer(0, 0, to.w, to.h, 0, 0, to.w, to.h, what, gl.NEAREST);
  }
  corners(f) {
    const gl = this.gl, [raw, soft] = this.ao;
    this.resolve(this.depth, gl.DEPTH_BUFFER_BIT);
    this.pass('ao', raw, [['uDepth', this.depth]], (u) => { gl.uniform2f(u.uSize, raw.w, raw.h); gl.uniform1f(u.uReach, REACH); gl.uniform4f(u.uProj, f.proj[0], f.proj[5], f.proj[10], f.proj[14]); gl.uniform1i(u.uOrtho, f.cam.ortho > 0 ? 1 : 0); });
    this.pass('blur', soft, [['uTex', raw]], (u) => gl.uniform2f(u.uPx, 1 / raw.w, 1 / raw.h));
  }
  /** What smooth surfaces show of the rest of the picture, as light to add to it. */
  reflect(f, renderer, hasDepth) {
    const gl = this.gl;
    if (!hasDepth) this.resolve(this.depth, gl.DEPTH_BUFFER_BIT);
    if (!this.mirror) { this.mirror = this.target(this.flat.w, this.flat.h, gl.RGBA16F); this.made.push(this.mirror); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.mirror.fbo); gl.viewport(0, 0, this.flat.w, this.flat.h);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    renderer.mirrors(f, this.flat.tex, this.depth.tex);
    gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.bindVertexArray(this.empty);
    return this.mirror;
  }
  bloom() {
    const gl = this.gl;
    let from = this.flat;
    this.levels.forEach((to, i) => { this.pass('down', to, [['uTex', from]], (u) => { gl.uniform2f(u.uPx, 1 / from.w, 1 / from.h); gl.uniform1i(u.uBright, i ? 0 : 1); }); from = to; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.levels.length - 2; i >= 0 && this.levels[i].h <= BLOOM_TOP; i--) this.pass('up', this.levels[i], [['uTex', this.levels[i + 1]]], (u) => gl.uniform2f(u.uPx, 1 / this.levels[i + 1].w, 1 / this.levels[i + 1].h));
    gl.disable(gl.BLEND);
  }
}
