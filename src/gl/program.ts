import type { M3, V3 } from '../core/math';

// the very shaders the Android app draws with
const files = import.meta.glob<string>('../../android/app/src/main/assets/shaders/*', { query: '?raw', import: 'default', eager: true });
const sources = new Map(Object.entries(files).map(([p, s]) => [p.slice(p.lastIndexOf('/') + 1), s]));
const source = (name: string): string => sources.get(name)!.replace(/^#include (\w+)$/gm, (_, n) => source(`${n}.glsl`));

type GL = WebGL2RenderingContext;
/** A linked shader pair, with its uniforms looked up by name */
export class Program {
  private id: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  constructor(private gl: GL, vert: string, frag: string) {
    const compile = (type: number, name: string, head: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, `#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n${head}${source(name)}`);
      gl.compileShader(s);
      return s;
    };
    const v = compile(gl.VERTEX_SHADER, `${vert}.vert`, ''), f = compile(gl.FRAGMENT_SHADER, `${frag}.frag`, 'out vec4 fragColor;\n');
    this.id = gl.createProgram()!;
    gl.attachShader(this.id, v); gl.attachShader(this.id, f); gl.linkProgram(this.id);
    if (!gl.getProgramParameter(this.id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`${vert}/${frag}: ${gl.getShaderInfoLog(v)} ${gl.getShaderInfoLog(f)} ${gl.getProgramInfoLog(this.id)}`);
    gl.deleteShader(v); gl.deleteShader(f);
  }
  use() { this.gl.useProgram(this.id); }
  attribute(name: string) { return this.gl.getAttribLocation(this.id, name); }
  private loc(name: string) {
    let l = this.at.get(name);
    if (l === undefined) this.at.set(name, (l = this.gl.getUniformLocation(this.id, name)));
    return l;
  }
  set(name: string, v: number | boolean) { this.gl.uniform1f(this.loc(name), +v); }
  set2(name: string, x: number, y: number) { this.gl.uniform2f(this.loc(name), x, y); }
  set3(name: string, v: V3) { this.gl.uniform3f(this.loc(name), v[0], v[1], v[2]); }
  matrix3(name: string, m: M3) { this.gl.uniformMatrix3fv(this.loc(name), true, m); }
  matrix4(name: string, m: Float32Array) { this.gl.uniformMatrix4fv(this.loc(name), false, m); }
  sampler(name: string, unit: number, t: WebGLTexture) { const g = this.gl; g.activeTexture(g.TEXTURE0 + unit); g.bindTexture(g.TEXTURE_2D, t); g.uniform1i(this.loc(name), unit); }
}
