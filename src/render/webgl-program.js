/** Texture units. 0 to 3 belong to the surface being drawn. */
export const UNIT = { uTex: 0, uNormal: 1, uSurface: 2, uGlowMap: 3, uBones: 4, uShadow: 5, uSpots: 6, uBounce: 7, uPicture: 8, uFar: 9 };

/**
 * A program for the graphics card. Translating one can take half a second, which
 * browsers do on the side as long as nobody asks how it went. So several are
 * started at once, and each is only looked at when it is needed or done.
 */
export class Program {
  constructor(gl, vs, fs) {
    this.gl = gl; this.p = gl.createProgram(); this.places = null;
    this.parts = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, text]) => {
      const part = gl.createShader(type);
      gl.shaderSource(part, text); gl.compileShader(part); gl.attachShader(this.p, part);
      return part;
    });
    gl.linkProgram(this.p);
  }
  /** Can it be used without waiting? Where a browser can't tell, it counts as ready, and using it waits. */
  get ready() {
    const side = this.places ? null : this.gl.getExtension('KHR_parallel_shader_compile');
    return !side || !!this.gl.getProgramParameter(this.p, side.COMPLETION_STATUS_KHR);
  }
  /** The places of its inputs by name. Waits until it is translated. */
  get u() { return (this.places ??= this.finish()); }
  finish() {
    const { gl, p, parts } = this, u = {};
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(parts.map((s) => gl.getShaderInfoLog(s)).find(Boolean) || gl.getProgramInfoLog(p) || 'the graphics card refused a shader');
    for (const s of parts) gl.deleteShader(s);
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const n = gl.getActiveUniform(p, i).name.replace('[0]', '');
      u[n] = gl.getUniformLocation(p, n);
    }
    const used = gl.getParameter(gl.CURRENT_PROGRAM);
    gl.useProgram(p);
    for (const [n, unit] of Object.entries(UNIT)) if (u[n]) gl.uniform1i(u[n], unit);
    gl.useProgram(used);
    return u;
  }
}
