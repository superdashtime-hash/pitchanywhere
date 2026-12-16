/** Web only: draws the 3D body on a canvas with WebGL 2. No library needed for one person, a floor and a ball. */
import { drawBody, makeScene, MeshBuilder, STRIDE, type Scene } from '@/lib/form/mesh';
import { joint, type Clip, type Vec } from '@/lib/form/clip';
import { J } from '@/lib/form/body';

export interface Eye {
  /** Radians: 0 looks at the player from where the phone stood. */
  yaw: number;
  pitch: number;
  /** Metres from the player. */
  far: number;
}

const BODY_VS = `#version 300 es
layout(location=0) in vec3 pos; layout(location=1) in vec3 nor; layout(location=2) in vec3 col; layout(location=3) in float glow;
uniform mat4 view; uniform float flat_;
out vec3 n; out vec3 c; out vec3 w; out float g;
void main(){
  vec3 p = pos;
  // Shadow: everything pressed onto the floor, away from the light.
  if (flat_ > 0.5) { p.xz += p.y * vec2(0.28, 0.2); p.y = 0.004; }
  n = nor; c = col; w = p; g = glow; gl_Position = view * vec4(p, 1.0);
}`;
const BODY_FS = `#version 300 es
precision highp float;
in vec3 n; in vec3 c; in vec3 w; in float g; uniform vec3 eye; uniform float flat_; uniform vec3 glowCol; out vec4 o;
void main(){
  if (flat_ > 0.5) { o = vec4(0.0, 0.0, 0.0, 0.38); return; }
  vec3 N = normalize(n), V = normalize(eye - w), S = normalize(V * 0.75 + vec3(-0.35, 1.0, 0.2)); // The light walks along with the viewer.
  if (dot(N, V) < 0.0) N = -N;
  float sun = max(0.0, dot(N, S)), sky = 0.5 + 0.5 * N.y, rim = pow(1.0 - max(0.0, dot(N, V)), 3.0);
  float shine = pow(max(0.0, dot(N, normalize(S + V))), 34.0) * 0.16;
  vec3 k = mix(c, glowCol, min(1.0, g * 1.1));
  o = vec4(k * (0.26 + 0.3 * sky + 0.62 * sun) + shine + rim * vec3(0.12, 0.17, 0.24) + glowCol * g * 0.2, 1.0);
}`;
const FLOOR_VS = `#version 300 es
layout(location=0) in vec2 p; uniform mat4 view; uniform vec2 mid; out vec2 w;
void main(){ w = p * 7.0 + mid; gl_Position = view * vec4(w.x, 0.0, w.y, 1.0); }`;
const FLOOR_FS = `#version 300 es
precision highp float;
in vec2 w; uniform vec2 mid; out vec4 o;
void main(){
  vec2 g = abs(fract(w * 2.0 - 0.5) - 0.5) / fwidth(w * 2.0);
  vec2 m = abs(fract(w - 0.5) - 0.5) / fwidth(w);
  float line = max((1.0 - min(1.0, min(g.x, g.y))) * 0.35, (1.0 - min(1.0, min(m.x, m.y))) * 0.8);
  float fade = smoothstep(5.0, 1.0, length(w - mid));
  o = vec4(mix(vec3(0.05, 0.2, 0.17), vec3(0.2, 0.75, 0.55), line), fade * 0.9);
}`;

type Mat = Float32Array;
function multiply(a: Mat, b: Mat): Mat {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

function lookFrom(eye: Vec, at: Vec, aspect: number): Mat {
  const z = norm([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]);
  const x = norm([z[2], 0, -z[0]]);
  const y: Vec = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const d = (v: Vec) => -(v[0] * eye[0] + v[1] * eye[1] + v[2] * eye[2]);
  const view = new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1]);
  const f = 1 / Math.tan(0.32);
  // On narrow screens keep the width of the scene in view instead of its height.
  const fy = aspect < 0.8 ? f * (aspect / 0.8) : f;
  const near = 0.1;
  const far = 40;
  return multiply(new Float32Array([fy / aspect, 0, 0, 0, 0, fy, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0]), view);
}
const norm = (v: Vec): Vec => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

export class BodyView {
  private gl: WebGL2RenderingContext;
  private body: WebGLProgram;
  private floor: WebGLProgram;
  private mesh = new MeshBuilder();
  private buffer: WebGLBuffer;
  private bodyArray: WebGLVertexArrayObject;
  private floorArray: WebGLVertexArrayObject;
  private scene: Scene;

  /** Throws when the browser has no WebGL 2. */
  constructor(
    private canvas: HTMLCanvasElement,
    private clip: Clip,
  ) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, stencil: true });
    if (!gl) throw new Error('This browser can’t show 3D.');
    this.gl = gl;
    this.scene = makeScene(clip);
    this.body = this.program(BODY_VS, BODY_FS);
    this.floor = this.program(FLOOR_VS, FLOOR_FS);
    this.buffer = gl.createBuffer()!;
    this.bodyArray = gl.createVertexArray()!;
    gl.bindVertexArray(this.bodyArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    [3, 3, 3, 1].reduce((at, n, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, at * 4);
      return at + n;
    }, 0);
    this.floorArray = gl.createVertexArray()!;
    gl.bindVertexArray(this.floorArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  private program(vs: string, fs: string): WebGLProgram {
    const { gl } = this;
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('This browser can’t show 3D.');
    return p;
  }

  /** Follows the player slowly, so the picture doesn't shake with every step. */
  private centre(f: number): Vec {
    const { clip: c } = this;
    const reach = Math.round(c.fps * 0.6);
    let x = 0;
    let z = 0;
    let n = 0;
    for (let i = Math.max(0, Math.floor(f) - reach); i <= Math.min(c.n - 1, f + reach); i++, n++) {
      const [a, b] = [joint(c, i, J.lHip), joint(c, i, J.rHip)];
      x += (a[0] + b[0]) / 2;
      z += (a[2] + b[2]) / 2;
    }
    return [x / n, (c.body.heightCm / 100) * 0.5, z / n];
  }

  draw(f: number, eye: Eye, look: { glow: number[]; good: boolean; trail: number[] }) {
    const { gl, canvas } = this;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * ratio);
    const h = Math.round(canvas.clientHeight * ratio);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const mid = this.centre(f);
    const from: Vec = [mid[0] + eye.far * Math.sin(eye.yaw) * Math.cos(eye.pitch), mid[1] + eye.far * Math.sin(eye.pitch), mid[2] + eye.far * Math.cos(eye.yaw) * Math.cos(eye.pitch)];
    const view = lookFrom(from, mid, w / h);

    gl.viewport(0, 0, w, h);
    gl.clearColor(0.04, 0.07, 0.13, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.floor);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.floor, 'view'), false, view);
    gl.uniform2f(gl.getUniformLocation(this.floor, 'mid'), mid[0], mid[2]);
    gl.bindVertexArray(this.floorArray);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthMask(true);

    drawBody(this.mesh, this.scene, f, look.glow, look.trail);
    gl.useProgram(this.body);
    const u = (name: string) => gl.getUniformLocation(this.body, name);
    gl.uniformMatrix4fv(u('view'), false, view);
    gl.uniform3f(u('eye'), from[0], from[1], from[2]);
    gl.uniform3f(u('glowCol'), ...((look.good ? [0.2, 0.95, 0.6] : [1, 0.45, 0.1]) as Vec));
    gl.bindVertexArray(this.bodyArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.mesh.data.subarray(0, this.mesh.length), gl.DYNAMIC_DRAW);
    // The shadow first. The stencil makes sure each spot is only darkened once.
    gl.depthFunc(gl.LEQUAL);
    if (eye.pitch > -0.02) {
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 255);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.depthMask(false);
      gl.uniform1f(u('flat_'), 1);
      gl.drawArrays(gl.TRIANGLES, 0, this.mesh.length / STRIDE);
      gl.depthMask(true);
      gl.disable(gl.STENCIL_TEST);
    }
    gl.uniform1f(u('flat_'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, this.mesh.length / STRIDE);
  }

  close() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
