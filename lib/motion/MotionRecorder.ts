/**
 * Stage 4: keeps what the filter made, plays it back at any speed and saves it as JSON. Frames live in flat arrays that
 * grow by doubling, so recording one is only copying numbers. Holds joints, never pictures.
 */
import { J } from '@/lib/form/body';
import { JOINT_NAMES, JOINTS, MotionFrame } from '@/lib/motion/skeleton';

/** Time, tracked, then filtered joints, raw joints, confidence, state, ball. */
const JOINTS_AT = 2;
const RAW_AT = JOINTS_AT + JOINTS * 3;
const SURE_AT = RAW_AT + JOINTS * 3;
const STATE_AT = SURE_AT + JOINTS;
const BALL_AT = STATE_AT + JOINTS;
const STRIDE = BALL_AT + 3;

export const MAX_MS = 120_000;
/** A slow phone may see only a picture or two a second. Up to this long the body moves on from one to the next, ms. */
const BRIDGE_MS = 2000;
export const SPEEDS = [0.25, 0.5, 1] as const;
export type Speed = (typeof SPEEDS)[number];

export const FORMAT = 'pitchanywhere-motion';

export interface MotionJson {
  format: typeof FORMAT;
  version: 1;
  /** How to read the numbers, for anyone opening the file. */
  space: string;
  heightCm: number;
  joints: string[];
  /** t in ms; p filtered and r raw joints as x, y, z in mm; c confidence and s state per joint; b the ball. */
  frames: { t: number; on: 0 | 1; p: number[]; r: number[]; c: number[]; s: number[]; b: number[] | null }[];
}

export class MotionRecorder {
  private data = new Float32Array(STRIDE * 60 * 10);
  private count = 0;
  private from = 0;
  /** Frames with a player in them. */
  seen = 0;
  recording = false;

  playing = false;
  speed: Speed = 1;
  /** Where playback is, ms from the start. */
  position = 0;

  constructor(public heightCm = 172) {}

  get frames() {
    return this.count;
  }
  /** Milliseconds. */
  get duration() {
    return this.count ? this.data[(this.count - 1) * STRIDE] : 0;
  }
  get full() {
    return this.duration >= MAX_MS;
  }

  start() {
    this.count = 0;
    this.seen = 0;
    this.position = 0;
    this.playing = false;
    this.recording = true;
  }

  stop() {
    this.recording = false;
    this.position = 0;
  }

  clear() {
    this.stop();
    this.count = 0;
    this.seen = 0;
    this.playing = false;
  }

  /** Adds a frame while recording. Stops by itself when it's full. */
  push(f: MotionFrame) {
    if (!this.recording) return;
    if (!this.count) this.from = f.t;
    const t = f.t - this.from;
    // Time only runs forwards; the same picture twice adds nothing.
    if (this.count && t <= this.duration) return;
    if (t > MAX_MS) return this.stop();
    if ((this.count + 1) * STRIDE > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    const o = this.count * STRIDE;
    const d = this.data;
    d[o] = t;
    d[o + 1] = f.tracked ? 1 : 0;
    d.set(f.joints, o + JOINTS_AT);
    d.set(f.raw, o + RAW_AT);
    d.set(f.sure, o + SURE_AT);
    d.set(f.state, o + STATE_AT);
    d.set(f.ball, o + BALL_AT);
    this.count++;
    if (f.tracked) this.seen++;
  }

  play() {
    if (!this.count) return;
    if (this.position >= this.duration) this.position = 0;
    this.playing = true;
  }
  pause() {
    this.playing = false;
  }
  seek(ms: number) {
    this.position = Math.max(0, Math.min(this.duration, ms));
  }
  /** To the next or previous recorded frame. */
  step(by: 1 | -1) {
    this.playing = false;
    if (!this.count) return;
    const i = this.before(this.position);
    const here = this.data[i * STRIDE];
    const next = by > 0 ? i + 1 : this.position - here > 0.5 ? i : i - 1;
    this.position = this.data[Math.max(0, Math.min(this.count - 1, next)) * STRIDE];
  }
  /** Moves playback on by `ms` of real time and starts over at the end. */
  tick(ms: number) {
    if (!this.playing || this.duration <= 0) return;
    this.position += ms * this.speed;
    if (this.position >= this.duration) this.position %= this.duration;
  }

  /** The last frame at or before `ms`. */
  private before(ms: number): number {
    let lo = 0;
    let hi = this.count - 1;
    while (lo < hi) {
      const m = (lo + hi + 1) >> 1;
      if (this.data[m * STRIDE] <= ms) lo = m;
      else hi = m - 1;
    }
    return lo;
  }

  /** The body at this moment, between two frames if need be. False when there is nothing recorded. */
  at(ms: number, out: MotionFrame): boolean {
    if (!this.count) return false;
    const d = this.data;
    const i = this.before(ms);
    const a = i * STRIDE;
    const b = Math.min(this.count - 1, i + 1) * STRIDE;
    const gap = d[b] - d[a];
    const u = gap > 0 && gap < BRIDGE_MS && d[a + 1] && d[b + 1] ? Math.max(0, Math.min(1, (ms - d[a]) / gap)) : 0;
    out.t = ms;
    out.tracked = d[a + 1] > 0 && ms - d[a] < BRIDGE_MS;
    for (let k = 0; k < JOINTS * 3; k++) {
      out.joints[k] = d[a + JOINTS_AT + k] + (d[b + JOINTS_AT + k] - d[a + JOINTS_AT + k]) * u;
      out.raw[k] = d[a + RAW_AT + k] + (d[b + RAW_AT + k] - d[a + RAW_AT + k]) * u;
    }
    const near = u < 0.5 ? a : b;
    for (let k = 0; k < JOINTS; k++) {
      out.sure[k] = d[near + SURE_AT + k];
      out.state[k] = d[near + STATE_AT + k];
    }
    for (let k = 0; k < 3; k++) {
      const p = d[a + BALL_AT + k];
      const q = d[b + BALL_AT + k];
      out.ball[k] = Number.isNaN(q) ? (u < 0.5 ? p : NaN) : Number.isNaN(p) ? (u < 0.5 ? NaN : q) : p + (q - p) * u;
    }
    return true;
  }

  toJSON(): MotionJson {
    const d = this.data;
    const list = (o: number, n: number, k: number) => Array.from({ length: n }, (_, i) => Math.round(d[o + i] * k) / (k === 1000 ? 1 : k));
    return {
      format: FORMAT,
      version: 1,
      space: 'millimetres; x right as seen from the camera, y up from the pitch, z towards the camera',
      heightCm: this.heightCm,
      joints: [...JOINT_NAMES],
      frames: Array.from({ length: this.count }, (_, i) => {
        const o = i * STRIDE;
        return {
          t: Math.round(d[o] * 10) / 10,
          on: d[o + 1] ? 1 : 0,
          p: list(o + JOINTS_AT, JOINTS * 3, 1000),
          r: list(o + RAW_AT, JOINTS * 3, 1000),
          c: list(o + SURE_AT, JOINTS, 100),
          s: list(o + STATE_AT, JOINTS, 1),
          b: Number.isNaN(d[o + BALL_AT]) ? null : list(o + BALL_AT, 3, 1000),
        };
      }),
    };
  }

  /** Throws, in words for the player, when it isn't one of these recordings. */
  static fromJSON(raw: unknown): MotionRecorder {
    const bad = () => new Error('That file isn’t a PitchAnywhere motion recording.');
    const x = raw as Partial<MotionJson> | null;
    if (typeof x !== 'object' || x === null || x.format !== FORMAT || x.version !== 1 || !Array.isArray(x.frames) || !x.frames.length) throw bad();
    const numbers = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every((k) => typeof k === 'number' && Number.isFinite(k));
    const out = new MotionRecorder(typeof x.heightCm === 'number' && x.heightCm > 50 && x.heightCm < 250 ? x.heightCm : 172);
    const f = new MotionFrame();
    out.start();
    for (const r of x.frames) {
      if (typeof r !== 'object' || r === null || typeof r.t !== 'number' || !Number.isFinite(r.t)) throw bad();
      if (!numbers(r.p, JOINTS * 3) || !numbers(r.r, JOINTS * 3) || !numbers(r.c, JOINTS) || !numbers(r.s, JOINTS)) throw bad();
      f.t = r.t;
      f.tracked = Boolean(r.on);
      for (let k = 0; k < JOINTS * 3; k++) {
        f.joints[k] = r.p[k] / 1000;
        f.raw[k] = r.r[k] / 1000;
      }
      f.sure.set(r.c);
      f.state.set(r.s);
      f.ball.fill(NaN);
      if (numbers(r.b, 3)) for (let k = 0; k < 3; k++) f.ball[k] = r.b[k] / 1000;
      out.push(f);
    }
    out.stop();
    return out;
  }

  /** Fastest either foot moved, m/s, measured over about a tenth of a second so that one jittery frame doesn't count. */
  topFootSpeed(): number {
    let top = 0;
    const d = this.data;
    for (let i = 0, k = 0; i < this.count; i++) {
      while (d[i * STRIDE] - d[k * STRIDE] > 110) k++;
      const dt = (d[i * STRIDE] - d[k * STRIDE]) / 1000;
      if (dt < 0.06 || !d[i * STRIDE + 1] || !d[k * STRIDE + 1]) continue;
      for (const j of [J.lAnkle, J.rAnkle]) {
        const a = i * STRIDE + JOINTS_AT + j * 3;
        const b = k * STRIDE + JOINTS_AT + j * 3;
        top = Math.max(top, Math.hypot(d[a] - d[b], d[a + 1] - d[b + 1], d[a + 2] - d[b + 2]) / dt);
      }
    }
    return top;
  }
}
