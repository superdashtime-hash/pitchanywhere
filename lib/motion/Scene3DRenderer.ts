/**
 * Stage 3, web only: draws the rig on a pitch with WebGL 2. The body is sent to the graphics card once; after that a
 * frame is 14 quaternions and 14 places. Knows nothing about cameras, models or filters: it's given joints.
 */
import { J } from '@/lib/form/body';
import { BONES, buildMesh, CORNER, ENDS, Rig, type BodyMesh } from '@/lib/motion/rig';
import { JOINTS, levelOf, type MotionFrame } from '@/lib/motion/skeleton';

const BODY_VS = `#version 300 es
layout(location=0) in vec3 pos; layout(location=1) in vec3 nor; layout(location=2) in vec3 col; layout(location=3) in vec4 hang;
uniform mat4 view; uniform float shadow; uniform vec4 rot[${BONES}]; uniform vec4 place[${BONES}]; uniform vec4 tint[${BONES}];
out vec3 n; out vec3 c; out vec3 w;
vec3 turn(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main(){
  int a = int(hang.x), b = int(hang.y);
  vec3 p = mix(turn(rot[a], vec3(pos.x, pos.y * place[a].w, pos.z)) + place[a].xyz,
               turn(rot[b], vec3(pos.x, (pos.y - hang.w) * place[b].w, pos.z)) + place[b].xyz, hang.z);
  n = mix(turn(rot[a], nor), turn(rot[b], nor), hang.z);
  vec4 t = mix(tint[a], tint[b], hang.z);
  c = mix(col, t.rgb, t.a);
  // Shadow: everything pressed onto the floor, away from the light.
  if (shadow > 0.5) { p.xz += p.y * vec2(0.28, 0.2); p.y = 0.004; }
  w = p; gl_Position = view * vec4(p, 1.0);
}`;
const BODY_FS = `#version 300 es
precision highp float;
in vec3 n; in vec3 c; in vec3 w; uniform vec3 eye; uniform float shadow; uniform vec3 glowCol; uniform vec4 glow[6]; out vec4 o;
void main(){
  if (shadow > 0.5) { o = vec4(0.0, 0.0, 0.0, 0.38); return; }
  vec3 N = normalize(n), V = normalize(eye - w), S = normalize(V * 0.75 + vec3(-0.35, 1.0, 0.2)); // The light walks along with the viewer.
  if (dot(N, V) < 0.0) N = -N;
  float g = 0.0;
  for (int i = 0; i < 6; i++) { vec3 d = w - glow[i].xyz; g = max(g, glow[i].w * exp(-dot(d, d) / 0.013)); }
  float sun = max(0.0, dot(N, S)), sky = 0.5 + 0.5 * N.y, rim = pow(1.0 - max(0.0, dot(N, V)), 3.0);
  float shine = pow(max(0.0, dot(N, normalize(S + V))), 34.0) * 0.16;
  vec3 k = mix(c, glowCol, min(1.0, g * 1.1));
  o = vec4(k * (0.26 + 0.3 * sky + 0.62 * sun) + shine + rim * vec3(0.12, 0.17, 0.24) + glowCol * g * 0.2, 1.0);
}`;
const FLOOR_VS = `#version 300 es
layout(location=0) in vec2 p; uniform mat4 view; uniform vec2 mid; out vec2 w;
void main(){ w = p * 9.0 + mid; gl_Position = view * vec4(w.x, 0.0, w.y, 1.0); }`;
const FLOOR_FS = `#version 300 es
precision highp float;
in vec2 w; uniform vec2 mid; out vec4 o;
void main(){
  vec2 g = abs(fract(w * 2.0 - 0.5) - 0.5) / fwidth(w * 2.0);
  vec2 m = abs(fract(w - 0.5) - 0.5) / fwidth(w);
  float line = max((1.0 - min(1.0, min(g.x, g.y))) * 0.22, (1.0 - min(1.0, min(m.x, m.y))) * 0.5);
  // Halfway line, and a circle of 2 m around where the player started.
  float r = length(w), chalk = max(1.0 - smoothstep(0.02, 0.02 + fwidth(w.y), abs(w.y)), 1.0 - smoothstep(0.02, 0.02 + fwidth(r), abs(r - 2.0)));
  float mown = step(0.5, fract(w.y * 0.5)) * 0.03;
  vec3 grass = mix(vec3(0.05, 0.2 + mown, 0.17), vec3(0.2, 0.75, 0.55), line);
  o = vec4(mix(grass, vec3(0.85, 0.95, 0.92), chalk * 0.55), smoothstep(7.0, 1.5, length(w - mid)) * 0.9);
}`;
const PLAIN_VS = `#version 300 es
layout(location=0) in vec4 p; uniform mat4 view; out float a;
void main(){ a = p.w; gl_Position = view * vec4(p.xyz, 1.0); }`;
const PLAIN_FS = `#version 300 es
precision mediump float;
in float a; uniform vec3 colour; out vec4 o;
void main(){ o = vec4(colour, a); }`;
const DOT_VS = `#version 300 es
uniform mat4 view; uniform vec4 dots[${JOINTS}]; uniform vec4 paint[${JOINTS}]; uniform float size; out vec4 c;
void main(){ c = paint[gl_VertexID]; gl_Position = view * vec4(dots[gl_VertexID].xyz, 1.0); gl_PointSize = size / gl_Position.w; }`;
const DOT_FS = `#version 300 es
precision mediump float;
in vec4 c; out vec4 o;
void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0 || c.a < 0.01) discard; o = vec4(mix(c.rgb, vec3(0.03, 0.05, 0.1), smoothstep(0.72, 0.8, r)), c.a); }`;

const LEVELS = { good: [0.2, 0.85, 0.45], fair: [1, 0.8, 0.2], poor: [0.98, 0.3, 0.35] } as const;
const GOOD_GLOW = [0.2, 0.95, 0.6] as const;
const FIX_GLOW = [1, 0.45, 0.1] as const;
/** Trails: how many, and how many points each. */
const TRAILS = 2;
const TRAIL_POINTS = 64;

/**
 * The viewer's own camera: drag to go round, two fingers (or the right button, or shift) to move along, pinch or scroll
 * to come closer, double tap to go back.
 */
export class OrbitCamera {
  /** Radians: 0 looks at the player from where the phone stood. */
  yaw = 0;
  pitch = 0.14;
  /** Metres. */
  far = 3.6;
  /** Shows everything like a mirror, to match a selfie picture next to it. The data stays as it is. */
  mirror = false;
  /** Where it looks, and how far that was moved from the player. */
  readonly target = new Float32Array([0, 0.9, 0]);
  readonly pan = new Float32Array(3);
  readonly eye = new Float32Array(3);
  readonly view = new Float32Array(16);

  private readonly want = { yaw: 0, pitch: 0.14, far: 3.6 };
  private readonly home = { yaw: 0, pitch: 0.14, far: 3.6 };
  private readonly right = new Float32Array(3);
  private readonly up = new Float32Array(3);
  private detach = () => {};

  constructor(yaw = 0) {
    this.yaw = this.want.yaw = this.home.yaw = yaw;
  }

  /** Turns to this side, the short way round. */
  lookFrom(yaw: number, pitch = 0.1) {
    const way = ((((yaw - this.yaw + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
    this.want.yaw = this.yaw + way;
    this.want.pitch = pitch;
  }

  reset() {
    this.lookFrom(this.home.yaw, this.home.pitch);
    this.want.far = this.home.far;
    this.pan.fill(0);
  }

  zoom(by: number) {
    this.want.far = Math.max(1.2, Math.min(9, this.want.far * by));
  }

  /** Follows the player. `dt` in seconds; 0 jumps there. */
  follow(x: number, y: number, z: number, dt: number) {
    // One bad number would stick and leave the view empty for good.
    if (!Number.isFinite(x + y + z)) return;
    const k = dt > 0 ? 1 - Math.exp(-dt / 0.35) : 1;
    this.target[0] += (x - this.target[0]) * k;
    this.target[1] += (y - this.target[1]) * k;
    this.target[2] += (z - this.target[2]) * k;
  }

  /** Moves the view smoothly to where it was asked to be and works out what's on screen. */
  update(dt: number, aspect: number) {
    const k = 1 - Math.exp(-dt * 10);
    this.yaw += (this.want.yaw - this.yaw) * k;
    this.pitch += (this.want.pitch - this.pitch) * k;
    this.far += (this.want.far - this.far) * k;
    const { eye, target, pan, right, up, view } = this;
    const zx = Math.sin(this.yaw) * Math.cos(this.pitch);
    const zy = Math.sin(this.pitch);
    const zz = Math.cos(this.yaw) * Math.cos(this.pitch);
    const tx = target[0] + pan[0];
    const ty = target[1] + pan[1];
    const tz = target[2] + pan[2];
    eye[0] = tx + zx * this.far;
    eye[1] = ty + zy * this.far;
    eye[2] = tz + zz * this.far;
    right[0] = Math.cos(this.yaw);
    right[1] = 0;
    right[2] = -Math.sin(this.yaw);
    up[0] = zy * right[2];
    up[1] = zz * right[0] - zx * right[2];
    up[2] = -zy * right[0];
    const f = 1 / Math.tan(0.32);
    // On narrow screens keep the width of the scene in view instead of its height.
    const fy = aspect < 0.8 ? f * (aspect / 0.8) : f;
    const fx = (fy / aspect) * (this.mirror ? -1 : 1);
    const near = 0.1;
    const far = 40;
    const a = (far + near) / (near - far);
    const b = (2 * far * near) / (near - far);
    const dx = -(right[0] * eye[0] + right[1] * eye[1] + right[2] * eye[2]);
    const dy = -(up[0] * eye[0] + up[1] * eye[1] + up[2] * eye[2]);
    const dz = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    // Projection times view, written out.
    view[0] = fx * right[0];
    view[1] = fy * up[0];
    view[2] = a * zx;
    view[3] = -zx;
    view[4] = fx * right[1];
    view[5] = fy * up[1];
    view[6] = a * zy;
    view[7] = -zy;
    view[8] = fx * right[2];
    view[9] = fy * up[2];
    view[10] = a * zz;
    view[11] = -zz;
    view[12] = fx * dx;
    view[13] = fy * dy;
    view[14] = a * dz + b;
    view[15] = -dz;
  }

  private moveAlong(dx: number, dy: number, height: number) {
    const m = (this.far * 0.66) / Math.max(1, height);
    const x = -dx * m * (this.mirror ? -1 : 1);
    for (let k = 0; k < 3; k++) this.pan[k] = Math.max(-4, Math.min(4, this.pan[k] + this.right[k] * x + this.up[k] * dy * m));
  }

  /** Listens to fingers and mouse on this element, until `release`. */
  attach(el: HTMLElement) {
    this.detach();
    const fingers = new Map<number, { x: number; y: number }>();
    let moving = false;
    const spread = () => {
      const [a, b] = [...fingers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    const on = new AbortController();
    const opt = { signal: on.signal };
    el.addEventListener(
      'pointerdown',
      (e) => {
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        moving = e.button === 2 || e.button === 1 || e.shiftKey;
        el.setPointerCapture(e.pointerId);
      },
      opt,
    );
    el.addEventListener(
      'pointermove',
      (e) => {
        const f = fingers.get(e.pointerId);
        if (!f) return;
        const dx = e.clientX - f.x;
        const dy = e.clientY - f.y;
        if (fingers.size === 1) {
          if (moving) this.moveAlong(dx, dy, el.clientHeight);
          else {
            this.want.yaw -= dx * 0.009 * (this.mirror ? -1 : 1);
            this.want.pitch = Math.max(-0.05, Math.min(1.45, this.want.pitch + dy * 0.006));
          }
          f.x = e.clientX;
          f.y = e.clientY;
        } else if (fingers.size === 2) {
          const before = spread();
          f.x = e.clientX;
          f.y = e.clientY;
          this.zoom(before / Math.max(1, spread()));
          // Each finger moves the middle by half.
          this.moveAlong(dx / 2, dy / 2, el.clientHeight);
        }
      },
      opt,
    );
    const up = (e: PointerEvent) => void fingers.delete(e.pointerId);
    el.addEventListener('pointerup', up, opt);
    el.addEventListener('pointercancel', up, opt);
    el.addEventListener('contextmenu', (e) => e.preventDefault(), opt);
    el.addEventListener('dblclick', () => this.reset(), opt);
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.001));
      },
      { ...opt, passive: false },
    );
    this.detach = () => on.abort();
  }

  release() {
    this.detach();
    this.detach = () => {};
  }
}

type Places = Record<string, WebGLUniformLocation | null>;
interface Program {
  id: WebGLProgram;
  at: Places;
}

export class Scene3DRenderer {
  readonly camera: OrbitCamera;
  /** Up to six spots on the body that light up (x, y, z, strength). */
  readonly glow = new Float32Array(6 * 4);
  glowGood = true;
  /** Colours every bone by how sure its joints are, and puts a dot on each joint. */
  debug = false;

  private gl: WebGL2RenderingContext;
  private bodyProgram!: Program;
  private floorProgram!: Program;
  private plainProgram!: Program;
  private dotProgram!: Program;
  private bodyArray!: WebGLVertexArrayObject;
  private floorArray!: WebGLVertexArrayObject;
  private trailArray!: WebGLVertexArrayObject;
  private dotArray!: WebGLVertexArrayObject;
  private bodyBuffer!: WebGLBuffer;
  private floorBuffer!: WebGLBuffer;
  private trailBuffer!: WebGLBuffer;

  private mesh: BodyMesh;
  private readonly tint = new Float32Array(BONES * 4);
  private readonly dots = new Float32Array(JOINTS * 4);
  private readonly paint = new Float32Array(JOINTS * 4);
  private readonly trail = new Float32Array(TRAILS * TRAIL_POINTS * 3);
  private readonly trailLength = new Int32Array(TRAILS);
  private readonly ribbon = new Float32Array(TRAIL_POINTS * 2 * 4);
  private ballShown = false;
  private bodyShown = false;
  private lost = false;
  private gone = false;
  private readonly onLost = (e: Event) => {
    e.preventDefault(); // Otherwise the browser never gives it back.
    this.lost = true;
  };
  private readonly onBack = () => {
    this.lost = false;
    this.load();
  };

  /** Throws when the browser has no WebGL 2. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private rig: Rig,
    camera = new OrbitCamera(),
  ) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, stencil: true });
    if (!gl) throw new Error('This browser can’t show 3D.');
    this.gl = gl;
    this.camera = camera;
    this.mesh = buildMesh(rig);
    this.load();
    camera.attach(canvas);
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onBack);
  }

  private program(vs: string, fs: string, names: string[]): Program {
    const { gl } = this;
    const id = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(id, s);
      gl.deleteShader(s); // Goes away together with the program.
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error('This browser can’t show 3D.');
    const at: Places = {};
    for (const n of names) at[n] = gl.getUniformLocation(id, n);
    return { id, at };
  }

  /** Everything the graphics card has to know once. */
  private load() {
    const { gl } = this;
    this.bodyProgram = this.program(BODY_VS, BODY_FS, ['view', 'shadow', 'rot', 'place', 'tint', 'eye', 'glowCol', 'glow']);
    this.floorProgram = this.program(FLOOR_VS, FLOOR_FS, ['view', 'mid']);
    this.plainProgram = this.program(PLAIN_VS, PLAIN_FS, ['view', 'colour']);
    this.dotProgram = this.program(DOT_VS, DOT_FS, ['view', 'dots', 'paint', 'size']);

    this.bodyArray = gl.createVertexArray()!;
    this.bodyBuffer = gl.createBuffer()!;
    gl.bindVertexArray(this.bodyArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bodyBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.mesh.data, gl.STATIC_DRAW);
    [3, 3, 3, 4].reduce((at, n, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, CORNER * 4, at * 4);
      return at + n;
    }, 0);

    this.floorArray = gl.createVertexArray()!;
    this.floorBuffer = gl.createBuffer()!;
    gl.bindVertexArray(this.floorArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.floorBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.trailArray = gl.createVertexArray()!;
    this.trailBuffer = gl.createBuffer()!;
    gl.bindVertexArray(this.trailArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.trailBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.ribbon.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

    this.dotArray = gl.createVertexArray()!;
    gl.bindVertexArray(null);
  }

  /** Another player, or the same one measured better. */
  setRig(rig: Rig) {
    this.rig = rig;
    this.mesh = buildMesh(rig);
    if (this.lost) return;
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.bodyBuffer);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, this.mesh.data, this.gl.STATIC_DRAW);
  }

  /** Poses the body from bare joints, three numbers each. */
  setJoints(joints: Float32Array, o = 0) {
    this.rig.solve(joints, o);
    this.bodyShown = true;
  }

  /** NaN hides the ball. */
  setBall(x: number, y: number, z: number) {
    this.ballShown = !Number.isNaN(x);
    if (this.ballShown) this.rig.ballAt(x, y, z);
  }

  /** Poses the body from a tracked moment, either cleaned up or as the model gave it. */
  setFrame(f: MotionFrame, raw = false) {
    this.bodyShown = f.tracked;
    const p = raw ? f.raw : f.joints;
    if (f.tracked) this.rig.solve(p);
    this.setBall(f.tracked ? f.ball[0] : NaN, f.ball[1], f.ball[2]);
    if (!this.debug) return;
    for (let j = 0; j < JOINTS; j++) {
      for (let k = 0; k < 3; k++) {
        this.dots[j * 4 + k] = p[j * 3 + k];
        this.paint[j * 4 + k] = LEVELS[levelOf(f.sure[j])][k];
      }
      this.paint[j * 4 + 3] = 1;
    }
    for (let b = 0; b < ENDS.length; b++) {
      const c = LEVELS[levelOf(Math.min(f.sure[ENDS[b][0]], f.sure[ENDS[b][1]]))];
      for (let k = 0; k < 3; k++) this.tint[b * 4 + k] = c[k];
      this.tint[b * 4 + 3] = 0.6;
    }
  }

  clearTrail(which: number) {
    this.trailLength[which] = 0;
  }
  /** Adds a point to the end of a trail. The oldest goes when it's full. */
  addTrail(which: number, x: number, y: number, z: number) {
    const o = which * TRAIL_POINTS * 3;
    if (this.trailLength[which] === TRAIL_POINTS) {
      this.trail.copyWithin(o, o + 3, o + TRAIL_POINTS * 3);
      this.trailLength[which]--;
    }
    const i = o + this.trailLength[which]++ * 3;
    this.trail[i] = x;
    this.trail[i + 1] = y;
    this.trail[i + 2] = z;
  }

  /** Draws it. `dt` is the time since the last drawing, in seconds. Follows the size of the canvas on the page by itself. */
  draw(dt: number) {
    const { gl, canvas, camera } = this;
    if (this.lost || this.gone) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * ratio);
    const h = Math.round(canvas.clientHeight * ratio);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    camera.update(dt, w / h);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.04, 0.07, 0.13, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.floorProgram.id);
    gl.uniformMatrix4fv(this.floorProgram.at.view, false, camera.view);
    gl.uniform2f(this.floorProgram.at.mid, camera.target[0] + camera.pan[0], camera.target[2] + camera.pan[2]);
    gl.bindVertexArray(this.floorArray);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthMask(true);

    const first = this.bodyShown ? 0 : this.mesh.body;
    const count = (this.bodyShown ? this.mesh.body : 0) + (this.ballShown ? this.mesh.ball : 0);
    if (count) {
      const { id, at } = this.bodyProgram;
      gl.useProgram(id);
      gl.uniformMatrix4fv(at.view, false, camera.view);
      gl.uniform3fv(at.eye, camera.eye);
      gl.uniform4fv(at.rot, this.rig.rot);
      gl.uniform4fv(at.place, this.rig.pos);
      if (!this.debug) this.tint.fill(0);
      gl.uniform4fv(at.tint, this.tint);
      gl.uniform4fv(at.glow, this.glow);
      const g = this.glowGood ? GOOD_GLOW : FIX_GLOW;
      gl.uniform3f(at.glowCol, g[0], g[1], g[2]);
      gl.bindVertexArray(this.bodyArray);
      // The shadow first. The stencil makes sure each spot is only darkened once.
      if (camera.pitch > -0.02) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.EQUAL, 0, 255);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        gl.depthMask(false);
        gl.uniform1f(at.shadow, 1);
        gl.drawArrays(gl.TRIANGLES, first, count);
        gl.depthMask(true);
        gl.disable(gl.STENCIL_TEST);
      }
      gl.uniform1f(at.shadow, 0);
      gl.drawArrays(gl.TRIANGLES, first, count);
    }
    for (let i = 0; i < TRAILS; i++) if (this.trailLength[i] > 1) this.drawTrail(i);
    if (this.debug && this.bodyShown) {
      const { id, at } = this.dotProgram;
      gl.useProgram(id);
      gl.uniformMatrix4fv(at.view, false, camera.view);
      gl.uniform4fv(at.dots, this.dots);
      gl.uniform4fv(at.paint, this.paint);
      gl.uniform1f(at.size, h * 0.1);
      gl.bindVertexArray(this.dotArray);
      gl.disable(gl.DEPTH_TEST);
      gl.drawArrays(gl.POINTS, 0, JOINTS);
    }
    gl.bindVertexArray(null);
  }

  /** A ribbon that always shows its broad side and gets thinner and fainter towards its tail. */
  private drawTrail(which: number) {
    const { gl, trail, ribbon } = this;
    const { eye } = this.camera;
    const n = this.trailLength[which];
    const o = which * TRAIL_POINTS * 3;
    for (let i = 0; i < n; i++) {
      const a = o + Math.max(0, i - 1) * 3;
      const b = o + Math.min(n - 1, i + 1) * 3;
      const p = o + i * 3;
      const dx = trail[b] - trail[a];
      const dy = trail[b + 1] - trail[a + 1];
      const dz = trail[b + 2] - trail[a + 2];
      const vx = eye[0] - trail[p];
      const vy = eye[1] - trail[p + 1];
      const vz = eye[2] - trail[p + 2];
      const x = dy * vz - dz * vy;
      const y = dz * vx - dx * vz;
      const z = dx * vy - dy * vx;
      const age = i / (n - 1);
      const r = (0.014 * age) / (Math.hypot(x, y, z) || 1);
      for (let s = 0; s < 2; s++) {
        const q = (i * 2 + s) * 4;
        const k = s ? -r : r;
        ribbon[q] = trail[p] + x * k;
        ribbon[q + 1] = trail[p + 1] + y * k;
        ribbon[q + 2] = trail[p + 2] + z * k;
        ribbon[q + 3] = age * 0.9;
      }
    }
    gl.useProgram(this.plainProgram.id);
    gl.uniformMatrix4fv(this.plainProgram.at.view, false, this.camera.view);
    gl.uniform3f(this.plainProgram.at.colour, 0.22, 0.74, 0.97);
    gl.bindVertexArray(this.trailArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.trailBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, ribbon, 0, n * 8);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, n * 2);
  }

  /** Follows the hips. `dt` 0 jumps there. */
  follow(dt: number, height: number) {
    const { pos } = this.rig;
    if (this.bodyShown) this.camera.follow(pos[0], height * 0.5, pos[2], dt);
  }

  dispose() {
    if (this.gone) return;
    this.gone = true;
    const { gl, canvas } = this;
    this.camera.release();
    canvas.removeEventListener('webglcontextlost', this.onLost);
    canvas.removeEventListener('webglcontextrestored', this.onBack);
    for (const p of [this.bodyProgram, this.floorProgram, this.plainProgram, this.dotProgram]) gl.deleteProgram(p.id);
    for (const a of [this.bodyArray, this.floorArray, this.trailArray, this.dotArray]) gl.deleteVertexArray(a);
    for (const b of [this.bodyBuffer, this.floorBuffer, this.trailBuffer]) gl.deleteBuffer(b);
    // Browsers only allow a few of these at a time. A canvas still on the page may be used again, so that one keeps its own.
    if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** The way the player faces, as a yaw for the camera to look at them from the front. */
export function facing(joints: Float32Array, o = 0): number {
  const l = J.lHip * 3 + o;
  const r = J.rHip * 3 + o;
  const a = J.lShoulder * 3 + o;
  const b = J.rShoulder * 3 + o;
  const x = joints[l] - joints[r] + joints[a] - joints[b];
  const z = joints[l + 2] - joints[r + 2] + joints[a + 2] - joints[b + 2];
  return Math.atan2(-z, x);
}
