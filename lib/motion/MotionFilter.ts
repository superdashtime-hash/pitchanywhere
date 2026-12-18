/**
 * Stage 2: from what the camera model thinks it saw to a body that moves like one. No camera, no screen: numbers in,
 * numbers out, one frame at a time and without looking ahead, so it works live.
 *
 * In order:
 *  1. The picture and the model's own 3D guess are brought together in the scene's axes (skeleton.ts).
 *  2. Left and right, mixed up by the model for a moment, are put back.
 *  3. Joints that are hidden, or leap where no joint can go, are held where their limb was instead.
 *  4. A One Euro filter per joint: calm when still, immediate when fast. Speed is capped at what a person can do.
 *  5. Every bone gets its own fixed length back. What is missing from it in the picture must be depth.
 *  6. The body is placed: across and in depth from the picture, its lowest foot on the pitch unless it really jumps.
 */
import { BONE_KEYS, FROM_LANDMARK, J, JOINT_COUNT, settleLengths, typicalLengths, type BoneLengths } from '@/lib/form/body';
import { HELD, JOINTS, LIMBS, LOST, ROOT, SEEN, SOURCE_A, SOURCE_B, toScene, type MotionFrame, type PoseSample } from '@/lib/motion/skeleton';

const N = JOINT_COUNT;

/** A phone or laptop camera sees about 68° along the long side of its picture. How far the eye is from the picture, in picture heights. */
export const focalOf = (aspect: number) => Math.max(aspect, 1) / 2 / Math.tan((34 * Math.PI) / 180);

export interface FilterSettings {
  /** One Euro: smoothing at rest, in Hz. Lower is calmer. */
  minCutoff: number;
  /** One Euro: how quickly smoothing gives way to speed, in Hz per m/s. Higher follows a kick sooner. */
  beta: number;
  /** Smoothing of the speed itself, in Hz. */
  speedCutoff: number;
  /** A joint is let go below `lose` and only believed again above `regain`, so it doesn't flicker between the two. */
  lose: number;
  regain: number;
}
export const FILTER_DEFAULTS: FilterSettings = { minCutoff: 1.6, beta: 5, speedCutoff: 3, lose: 0.35, regain: 0.5 };

/** Share of the new value to take for this cutoff and time step. */
export const euroAlpha = (cutoffHz: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoffHz * dt));

/**
 * One Euro filters (Casiez, Roussel and Vogel, 2012) for `count` points at once. The cutoff follows how fast the whole
 * point moves and not each axis on its own, which would bend its path.
 */
export class OneEuro {
  readonly p: Float32Array;
  readonly v: Float32Array;
  private readonly started: Uint8Array;

  constructor(
    count: number,
    private readonly dims = 3,
  ) {
    this.p = new Float32Array(count * dims);
    this.v = new Float32Array(count * dims);
    this.started = new Uint8Array(count);
  }

  clear() {
    this.started.fill(0);
    this.v.fill(0);
  }

  /** Puts point `i` somewhere at rest, as if it had always been there. */
  place(i: number, from: ArrayLike<number>, o: number) {
    for (let k = 0; k < this.dims; k++) {
      this.p[i * this.dims + k] = from[o + k];
      this.v[i * this.dims + k] = 0;
    }
    this.started[i] = 1;
  }

  /** Moves point `i` towards a new reading, by at most `fastest` units a second. */
  follow(i: number, from: ArrayLike<number>, o: number, dt: number, minCutoff: number, beta: number, speedCutoff: number, fastest = Infinity) {
    if (!this.started[i]) return this.place(i, from, o);
    const { dims, p, v } = this;
    const at = i * dims;
    const a = euroAlpha(speedCutoff, dt);
    let speed = 0;
    for (let k = 0; k < dims; k++) {
      v[at + k] += ((from[o + k] - p[at + k]) / dt - v[at + k]) * a;
      speed += v[at + k] * v[at + k];
    }
    const b = euroAlpha(minCutoff + beta * Math.sqrt(speed), dt);
    let step = 0;
    for (let k = 0; k < dims; k++) step += (from[o + k] - p[at + k]) ** 2;
    step = Math.sqrt(step) * b;
    const most = fastest * dt;
    const part = step > most ? (b * most) / step : b;
    for (let k = 0; k < dims; k++) p[at + k] += (from[o + k] - p[at + k]) * part;
  }
}

/** Fastest each joint can move against the hips, m/s. A top player's foot reaches about 25. */
const FASTEST = new Float32Array(N);
FROM_LANDMARK.forEach((_, j) => {
  FASTEST[j] = j === J.head ? 6 : j <= J.rShoulder ? 5 : j <= J.rElbow ? 12 : j <= J.rWrist ? 18 : j <= J.rHip ? 3 : j <= J.rKnee ? 14 : 28;
});
/** A joint further than this from where it was heading, in metres, is a misread unless it stays there. */
const LEAP = 0.45;
/** Hidden for longer than this and its place is a guess, ms. */
const LOST_MS = 1200;
/** How long the body stays up when the player isn't found at all, ms. */
const GONE_MS = 500;
/** Left and right swapped for longer than this is how it really is: the player turned round. */
const SWAP_MS = 500;
/** Pairs of joints that get mixed up together, left first. The first two pairs decide. */
const SWAPS: readonly (readonly number[])[] = [
  [J.lShoulder, J.rShoulder, J.lHip, J.rHip],
  [J.lKnee, J.rKnee, J.lAnkle, J.rAnkle, J.lHeel, J.rHeel, J.lToe, J.rToe],
  [J.lElbow, J.rElbow, J.lWrist, J.rWrist],
];
/** Bones that lie flat enough in the picture to tell how far away the player is. */
const RULERS: readonly (readonly [number, number])[] = [
  [J.lShoulder, J.lHip], [J.rShoulder, J.rHip], [J.lHip, J.lKnee], [J.rHip, J.rKnee], [J.lKnee, J.lAnkle], [J.rKnee, J.rAnkle],
];
const FEET = [J.lHeel, J.rHeel, J.lToe, J.rToe] as const;
/** Clear frames used to measure the player. */
const MEASURES = 90;
const FIRST_MEASURE = 20;
const BONES = BONE_KEYS.length;

/**
 * How far a bone points towards the camera (plus) or away (minus), in metres. `flat` is how long it looks from the
 * front, `len` how long it is, `guess` what the model says and `before` the answer a moment ago.
 *
 * The model squashes depth, often to half, so a leg swung at the camera comes out as a small step sideways. But a
 * 45 cm thigh that looks 20 cm long has to point 40 cm in or out: only the direction has to come from the model.
 */
export function boneDepth(flat: number, len: number, guess: number, before: number): number {
  const deep = Math.sqrt(Math.max(0, len * len - flat * flat));
  // A bone seen almost full length says little: there a centimetre of error across is ten in depth.
  const clear = Math.max(0, Math.min(1, (deep / len - 0.25) / 0.35));
  // Near zero the direction is a coin toss, so a bone that pointed one way goes on doing so.
  const side = Math.abs(guess) < 0.1 * len && Math.abs(before) > 0.2 * len ? Math.sign(before) : Math.sign(guess);
  // And if the model sees next to no depth while there is no memory to go by, don't jump to a conclusion.
  const known = Math.max(Math.min(1, Math.abs(guess) / (0.12 * len)), Math.min(1, Math.abs(before) / (0.3 * len)));
  return guess + (side * deep - guess) * clear * known;
}

const len3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);

export class MotionFilter {
  settings: FilterSettings;
  lengths: BoneLengths;
  private target: BoneLengths;
  /** Turns the model's metres into real ones. */
  private scale: number;

  /** The joints against the hips: as read now, smoothed, and with the right bone lengths. */
  private readonly read = new Float32Array(N * 3);
  private readonly world = new Float32Array(N * 3);
  private readonly flat = new Float32Array(N * 2);
  private readonly conf = new Float32Array(N);
  private readonly euro = new OneEuro(N);
  private readonly body = new Float32Array(N * 3);
  /** Each joint from its parent, as last believed. */
  private readonly bone = new Float32Array(N * 3);
  private readonly parent = new Int8Array(N).fill(-1);
  private readonly holding = new Uint8Array(N);
  private readonly hiddenSince = new Float64Array(N);
  private readonly leapt = new Uint8Array(N);
  private readonly swapSince = new Float64Array(SWAPS.length).fill(-1);

  /** Picture heights per metre, where the player stands across and in depth, and how high they jump. */
  private readonly zoom = new OneEuro(1, 1);
  private readonly where = new OneEuro(1, 2);
  private readonly air = new OneEuro(1, 1);
  private readonly one = new Float32Array(2);
  private readonly one3 = new Float32Array(3);
  private readonly scratch = new Float32Array(1);
  private metre = 0;
  private originX = 0;
  private usual = 0;
  private settled = 0;
  private aspect = 0;

  private floor = 0;
  private hipWas = 0;
  private hipSpeed = 0;
  private flying = 0;

  private readonly measured = new Float32Array(MEASURES * BONES);
  private readonly sorted = new Float32Array(MEASURES);
  private measures = 0;
  /** Which way the standing player points: a leaning phone makes everyone lean. Turned straight by this matrix. */
  private readonly up = new Float32Array(3);
  private readonly level = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  private levelled = false;

  private last = -1;
  private seenAt = -Infinity;

  constructor(
    private heightM = 1.72,
    settings: Partial<FilterSettings> = {},
  ) {
    this.settings = { ...FILTER_DEFAULTS, ...settings };
    this.lengths = typicalLengths(heightM);
    this.target = this.lengths;
    this.scale = heightM / 1.72;
    for (const [j, p] of LIMBS) this.parent[j] = p;
  }

  /** 0..1: how much of the player has been measured. At 1 the bone lengths are fixed. */
  get calibrated() {
    return this.measures / MEASURES;
  }

  /** Forgets the movement. `player` also forgets who it was: measure again. */
  reset(player = false) {
    this.last = -1;
    this.seenAt = -Infinity;
    this.euro.clear();
    this.zoom.clear();
    this.where.clear();
    this.air.clear();
    this.holding.fill(0);
    this.leapt.fill(0);
    this.swapSince.fill(-1);
    this.bone.fill(0);
    this.settled = 0;
    this.flying = 0;
    this.hipSpeed = 0;
    if (!player) return;
    this.lengths = typicalLengths(this.heightM);
    this.target = this.lengths;
    this.scale = this.heightM / 1.72;
    this.measures = 0;
    this.up.fill(0);
    this.level.set([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    this.levelled = false;
  }

  update(s: PoseSample, out: MotionFrame): MotionFrame {
    // Turning the phone changes the picture's shape, and with it where everything is.
    if (s.jumped || s.aspect !== this.aspect || s.t < this.last || s.t - this.last > 2000) this.reset();
    this.aspect = s.aspect;
    const t = s.t;
    out.t = t;
    out.ball.fill(NaN);
    if (!s.found) {
      // Keep the last pose for a moment; a blink of the model isn't worth a hole.
      out.tracked = this.last >= 0 && t - this.seenAt < GONE_MS;
      if (!out.tracked && this.last >= 0 && t - this.seenAt > 2 * GONE_MS) this.reset();
      for (let j = 0; j < JOINTS; j++) {
        out.sure[j] = 0;
        out.state[j] = LOST;
      }
      return out;
    }
    const first = this.last < 0;
    const dt = first ? 1 / 30 : Math.max(0.004, Math.min(0.25, (t - this.last) / 1000));
    this.last = t;
    this.seenAt = t;

    this.take(s);
    this.ruler(dt, first);
    this.blend();
    if (!first) this.unswap(t, dt);
    this.measure();
    this.gate(t, dt, first);
    this.build(dt);
    this.place(s, out, dt, first);

    for (let j = 0; j < N; j++) {
      out.sure[j] = this.conf[j];
      out.state[j] = !this.holding[j] ? SEEN : t - this.hiddenSince[j] > LOST_MS ? LOST : HELD;
    }
    out.sure[ROOT] = Math.min(this.conf[J.lHip], this.conf[J.rHip]);
    out.state[ROOT] = Math.max(out.state[J.lHip], out.state[J.rHip]);
    out.tracked = true;
    return out;
  }

  /** 1. The joints in the scene's axes, against the hips, and how sure the model is of each. */
  private take(s: PoseSample) {
    const { world, flat, conf } = this;
    for (let j = 0; j < N; j++) {
      const a = SOURCE_A[j];
      const b = SOURCE_B[j];
      for (let k = 0; k < 3; k++) this.read[k] = (s.world[a * 3 + k] + s.world[b * 3 + k]) / 2;
      toScene(this.read, 0, world, j * 3, this.scale);
      const x = (s.image[a * 2] + s.image[b * 2]) / 2;
      const y = (s.image[a * 2 + 1] + s.image[b * 2 + 1]) / 2;
      flat[j * 2] = x * s.aspect;
      flat[j * 2 + 1] = -y;
      // Outside the picture the model only guesses, however sure it sounds.
      const inside = x > -0.01 && x < 1.01 && y > -0.01 && y < 1.01;
      conf[j] = Math.min(s.sure[a], s.sure[b]) * (inside ? 1 : 0.3);
    }
    const cx = (world[J.lHip * 3] + world[J.rHip * 3]) / 2;
    const cy = (world[J.lHip * 3 + 1] + world[J.rHip * 3 + 1]) / 2;
    const cz = (world[J.lHip * 3 + 2] + world[J.rHip * 3 + 2]) / 2;
    for (let j = 0; j < N; j++) {
      world[j * 3] -= cx;
      world[j * 3 + 1] -= cy;
      world[j * 3 + 2] -= cz;
    }
  }

  /** How big a metre is in the picture at the player's distance. */
  private ruler(dt: number, first: boolean) {
    const { world, flat, conf } = this;
    let px = 0;
    let m = 0;
    for (const [a, b] of RULERS) {
      const w = Math.min(conf[a], conf[b]);
      if (w < this.settings.lose) continue;
      px += w * Math.hypot(flat[a * 2] - flat[b * 2], flat[a * 2 + 1] - flat[b * 2 + 1]);
      m += w * Math.hypot(world[a * 3] - world[b * 3], world[a * 3 + 1] - world[b * 3 + 1]);
    }
    if (m > 0.5 || (first && m > 0.1)) {
      // In logarithms, so nearer and further weigh the same.
      this.one[0] = Math.log(px / m);
      this.zoom.follow(0, this.one, 0, dt, 0.5, 1.2, 1);
      this.metre = Math.exp(this.zoom.p[0]);
    }
    if (!(this.metre > 0)) this.metre = 0.4;
  }

  /** Up, down and sideways come half from the picture, where the camera is exact. Depth only from the model. */
  private blend() {
    const { world, flat, read, metre } = this;
    const hx = (flat[J.lHip * 2] + flat[J.rHip * 2]) / 2;
    const hy = (flat[J.lHip * 2 + 1] + flat[J.rHip * 2 + 1]) / 2;
    for (let j = 0; j < N; j++) {
      read[j * 3] = (world[j * 3] + (flat[j * 2] - hx) / metre) / 2;
      read[j * 3 + 1] = (world[j * 3 + 1] + (flat[j * 2 + 1] - hy) / metre) / 2;
      read[j * 3 + 2] = world[j * 3 + 2];
    }
  }

  /** How far joint `a` as read now is from where joint `b` was heading. */
  private offPath(a: number, b: number, dt: number) {
    const { read } = this;
    const { p, v } = this.euro;
    return len3(read[a * 3] - p[b * 3] - v[b * 3] * dt, read[a * 3 + 1] - p[b * 3 + 1] - v[b * 3 + 1] * dt, (read[a * 3 + 2] - p[b * 3 + 2] - v[b * 3 + 2] * dt) * 0.5);
  }

  /** 2. Legs (or arms, or the whole body) with left and right the wrong way round. */
  private unswap(t: number, dt: number) {
    for (let g = 0; g < SWAPS.length; g++) {
      const pairs = SWAPS[g];
      let keep = 0;
      let swap = 0;
      let known = true;
      for (let i = 0; i < 4; i += 2) {
        const l = pairs[i];
        const r = pairs[i + 1];
        if (this.holding[l] || this.holding[r]) known = false;
        keep += this.offPath(l, l, dt) + this.offPath(r, r, dt);
        swap += this.offPath(r, l, dt) + this.offPath(l, r, dt);
      }
      if (!known || !(keep > 0.3 && swap < 0.5 * keep)) {
        this.swapSince[g] = -1;
        continue;
      }
      if (this.swapSince[g] < 0) this.swapSince[g] = t;
      if (t - this.swapSince[g] > SWAP_MS) {
        // It stays this way, so it's real. Go there at once instead of dragging limbs through each other.
        this.swapSince[g] = -1;
        for (const j of pairs) this.euro.place(j, this.read, j * 3);
        continue;
      }
      for (let i = 0; i < pairs.length; i += 2) this.trade(pairs[i], pairs[i + 1]);
    }
  }

  private trade(a: number, b: number) {
    for (let k = 0; k < 3; k++) {
      const x = this.read[a * 3 + k];
      this.read[a * 3 + k] = this.read[b * 3 + k];
      this.read[b * 3 + k] = x;
      const w = this.world[a * 3 + k];
      this.world[a * 3 + k] = this.world[b * 3 + k];
      this.world[b * 3 + k] = w;
      if (k === 2) continue;
      const f = this.flat[a * 2 + k];
      this.flat[a * 2 + k] = this.flat[b * 2 + k];
      this.flat[b * 2 + k] = f;
    }
    const c = this.conf[a];
    this.conf[a] = this.conf[b];
    this.conf[b] = c;
  }

  /** The player's own bone lengths, from the frames where everything was clearly in view. */
  private measure() {
    if (this.measures >= MEASURES) return;
    for (let j = J.lShoulder; j <= J.rAnkle; j++) if (this.conf[j] < 0.7) return;
    const w = this.world;
    const k = 1 / this.scale;
    const gap = (a: number, b: number) => k * len3(w[a * 3] - w[b * 3], w[a * 3 + 1] - w[b * 3 + 1], w[a * 3 + 2] - w[b * 3 + 2]);
    // The hips are at zero here, so the trunk is as long as the middle of the shoulders is far.
    const top = (c: number) => (w[J.lShoulder * 3 + c] + w[J.rShoulder * 3 + c]) / 2;
    const tx = top(0);
    const ty = top(1);
    const tz = top(2);
    const o = this.measures * BONES;
    for (let b = 0; b < BONES; b++) {
      const key = BONE_KEYS[b];
      this.measured[o + b] =
        key === 'shoulders' ? gap(J.lShoulder, J.rShoulder)
        : key === 'hips' ? gap(J.lHip, J.rHip)
        : key === 'trunk' ? k * len3(tx, ty, tz)
        : key === 'neck' ? k * len3(w[0] - tx, w[1] - ty, w[2] - tz)
        : key === 'upperArm' ? (gap(J.lShoulder, J.lElbow) + gap(J.rShoulder, J.rElbow)) / 2
        : key === 'forearm' ? (gap(J.lElbow, J.lWrist) + gap(J.rElbow, J.rWrist)) / 2
        : key === 'thigh' ? (gap(J.lHip, J.lKnee) + gap(J.rHip, J.rKnee)) / 2
        : key === 'shin' ? (gap(J.lKnee, J.lAnkle) + gap(J.rKnee, J.rAnkle)) / 2
        : key === 'heel' ? (gap(J.lAnkle, J.lHeel) + gap(J.rAnkle, J.rHeel)) / 2
        : (gap(J.lAnkle, J.lToe) + gap(J.rAnkle, J.rToe)) / 2;
    }
    this.measures++;
    this.plumb();
    if (this.measures >= FIRST_MEASURE && (this.measures % 20 === 0 || this.measures === MEASURES)) this.settle();
  }

  /** Adds this frame to what "straight up" is, if the player stands straight. */
  private plumb() {
    const r = this.read;
    const ax = (r[J.lAnkle * 3] + r[J.rAnkle * 3]) / 2;
    const ay = (r[J.lAnkle * 3 + 1] + r[J.rAnkle * 3 + 1]) / 2;
    const az = (r[J.lAnkle * 3 + 2] + r[J.rAnkle * 3 + 2]) / 2;
    const tx = (r[J.lShoulder * 3] + r[J.rShoulder * 3]) / 2;
    const ty = (r[J.lShoulder * 3 + 1] + r[J.rShoulder * 3 + 1]) / 2;
    const tz = (r[J.lShoulder * 3 + 2] + r[J.rShoulder * 3 + 2]) / 2;
    // Hips (at zero) in line between shoulders and ankles, with both legs together.
    const a = len3(ax, ay, az);
    const b = len3(tx, ty, tz);
    if (a < 0.5 || b < 0.3) return;
    const line = -(ax * tx + ay * ty + az * tz) / (a * b);
    const apart = Math.abs(r[J.lAnkle * 3 + 1] - r[J.rAnkle * 3 + 1]) + Math.abs(r[J.lAnkle * 3 + 2] - r[J.rAnkle * 3 + 2]);
    if (line < 0.96 || apart > 0.16) return;
    const l = len3(tx - ax, ty - ay, tz - az);
    this.up[0] += (tx - ax) / l;
    this.up[1] += (ty - ay) / l;
    this.up[2] += (tz - az) / l;
  }

  private settle() {
    const n = this.measures;
    const seen = {} as BoneLengths;
    for (let b = 0; b < BONES; b++) {
      for (let i = 0; i < n; i++) this.sorted[i] = this.measured[i * BONES + b];
      // Depth is usually underestimated, so the true length is a little above the middle of what was seen.
      seen[BONE_KEYS[b]] = this.sorted.subarray(0, n).sort()[Math.floor(n * 0.6)];
    }
    const { lengths, scale } = settleLengths(seen, this.heightM);
    // Same place in the picture, other metres: distances so far were in the old ones.
    const grew = scale / this.scale;
    this.zoom.p[0] -= Math.log(grew);
    this.metre /= grew;
    this.usual *= grew;
    this.originX *= grew;
    this.floor *= grew;
    this.hipWas *= grew;
    this.where.p[0] *= grew;
    this.where.p[1] *= grew;
    this.scale = scale;
    this.target = lengths;

    const [x, y, z] = this.up;
    const l = len3(x, y, z);
    if (l < 12) return; // Hardly ever stood straight.
    const angle = Math.acos(Math.max(-1, Math.min(1, y / l)));
    if (angle < 0.015 || angle > 0.5) return;
    // The turn that takes this direction to straight up, around the level axis between them.
    const side = Math.hypot(x, z) || 1;
    const kx = -z / side;
    const kz = x / side;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    this.level.set([c + kx * kx * (1 - c), -kz * s, kx * kz * (1 - c), kz * s, c, -kx * s, kx * kz * (1 - c), kx * s, c + kz * kz * (1 - c)]);
    this.levelled = true;
  }

  /** 3 and 4. Hidden and leaping joints are held on their limb; the rest is smoothed. */
  private gate(t: number, dt: number, first: boolean) {
    const { read, conf, holding, euro, settings: set } = this;
    for (let j = 0; j < N; j++) {
      let trusted = conf[j] >= (holding[j] ? set.regain : set.lose);
      if (first) {
        // Nothing to hold on to yet.
        trusted = true;
      } else if (trusted && !holding[j]) {
        // One wild frame is a misread. Twice in a row is where the joint is.
        const leap = this.offPath(j, j, dt) > LEAP * Math.max(1, dt * 30);
        trusted = !leap || this.leapt[j] === 1;
        this.leapt[j] = leap && !trusted ? 1 : 0;
      }
      if (trusted) {
        holding[j] = 0;
        euro.follow(j, read, j * 3, dt, set.minCutoff, set.beta, set.speedCutoff, FASTEST[j]);
        continue;
      }
      if (!holding[j]) this.hiddenSince[j] = t;
      holding[j] = 1;
    }
  }

  /** 5. The body from the hips outwards, every bone as long as it really is. */
  private build(dt: number) {
    const { body, euro, bone, holding, lengths: len } = this;
    // New measurements come in gently.
    const ease = 1 - Math.exp(-dt / 0.3);
    for (const k of BONE_KEYS) len[k] += (this.target[k] - len[k]) * ease;

    const p = euro.p;
    // Across the hips, then the trunk, then across the shoulders. Their middles are what the rest hangs from.
    this.span(J.lHip, J.rHip, len.hips, 0, 0, 0);
    const mx = (p[J.lShoulder * 3] + p[J.rShoulder * 3] - p[J.lHip * 3] - p[J.rHip * 3]) / 2;
    const my = (p[J.lShoulder * 3 + 1] + p[J.rShoulder * 3 + 1] - p[J.lHip * 3 + 1] - p[J.rHip * 3 + 1]) / 2;
    const mz = (p[J.lShoulder * 3 + 2] + p[J.rShoulder * 3 + 2] - p[J.lHip * 3 + 2] - p[J.rHip * 3 + 2]) / 2;
    const l = len.trunk / (len3(mx, my, mz) || 1);
    const cx = mx * l;
    const cy = my * l;
    const cz = mz * l;
    this.span(J.lShoulder, J.rShoulder, len.shoulders, cx, cy, cz);
    this.limb(J.head, cx, cy, cz, (p[J.lShoulder * 3] + p[J.rShoulder * 3]) / 2, (p[J.lShoulder * 3 + 1] + p[J.rShoulder * 3 + 1]) / 2, (p[J.lShoulder * 3 + 2] + p[J.rShoulder * 3 + 2]) / 2, len.neck, false);
    for (const [j, a, key] of LIMBS) {
      // Feet are too small in the picture to read depth from.
      this.limb(j, body[a * 3], body[a * 3 + 1], body[a * 3 + 2], p[a * 3], p[a * 3 + 1], p[a * 3 + 2], len[key], key !== 'heel' && key !== 'toe');
      if (holding[j]) {
        // Carried along with the limb, and picked up from there when it shows again.
        for (let k = 0; k < 3; k++) this.one3[k] = p[a * 3 + k] + bone[j * 3 + k];
        euro.place(j, this.one3, 0);
      }
    }
    if (!this.levelled) return;
    const m = this.level;
    for (let j = 0; j < N; j++) {
      const x = body[j * 3];
      const y = body[j * 3 + 1];
      const z = body[j * 3 + 2];
      body[j * 3] = m[0] * x + m[1] * y + m[2] * z;
      body[j * 3 + 1] = m[3] * x + m[4] * y + m[5] * z;
      body[j * 3 + 2] = m[6] * x + m[7] * y + m[8] * z;
    }
  }

  /** Two joints an exact distance apart, around a middle. */
  private span(a: number, b: number, len: number, cx: number, cy: number, cz: number) {
    const { body } = this;
    const { p } = this.euro;
    let x = p[a * 3] - p[b * 3];
    let y = p[a * 3 + 1] - p[b * 3 + 1];
    let z = p[a * 3 + 2] - p[b * 3 + 2];
    z = boneDepth(Math.hypot(x, y), len, z, this.bone[a * 3 + 2] * 2);
    const l = len / 2 / (len3(x, y, z) || 1);
    x *= l;
    y *= l;
    z *= l;
    this.bone[a * 3] = x;
    this.bone[a * 3 + 1] = y;
    this.bone[a * 3 + 2] = z;
    body[a * 3] = cx + x;
    body[a * 3 + 1] = cy + y;
    body[a * 3 + 2] = cz + z;
    body[b * 3] = cx - x;
    body[b * 3 + 1] = cy - y;
    body[b * 3 + 2] = cz - z;
  }

  /** Joint `j` at the end of a bone that starts at (ax, ay, az), where its parent was read at (px, py, pz). */
  private limb(j: number, ax: number, ay: number, az: number, px: number, py: number, pz: number, len: number, deep: boolean) {
    const { bone, body } = this;
    const { p } = this.euro;
    const o = j * 3;
    if (!this.holding[j] || (bone[o] === 0 && bone[o + 1] === 0 && bone[o + 2] === 0)) {
      const x = p[o] - px;
      const y = p[o + 1] - py;
      let z = p[o + 2] - pz;
      if (deep) z = boneDepth(Math.hypot(x, y), len, z, bone[o + 2]);
      const l = len / (len3(x, y, z) || 1);
      bone[o] = x * l;
      bone[o + 1] = y * l;
      bone[o + 2] = z * l;
    } else {
      // Same direction, but the measured length may have changed since.
      const l = len / (len3(bone[o], bone[o + 1], bone[o + 2]) || 1);
      for (let k = 0; k < 3; k++) bone[o + k] *= l;
    }
    body[o] = ax + bone[o];
    body[o + 1] = ay + bone[o + 1];
    body[o + 2] = az + bone[o + 2];
  }

  /** 6. Where the body is on the pitch. */
  private place(s: PoseSample, out: MotionFrame, dt: number, first: boolean) {
    const { flat, body, conf } = this;
    const eye = focalOf(s.aspect);
    const metre = this.metre;
    const hipX = (flat[J.lHip * 2] + flat[J.rHip * 2]) / 2;
    const hipY = (flat[J.lHip * 2 + 1] + flat[J.rHip * 2 + 1]) / 2;
    // Someone twice as far away looks half as big.
    const x = (hipX - s.aspect / 2) / metre;
    const far = eye / metre;
    if (this.settled < 1) {
      // The spot where the player started is the middle of the pitch.
      const a = first ? 1 : euroAlpha(1, dt);
      this.originX += (x - this.originX) * a;
      this.usual += (far - this.usual) * a;
      this.settled += dt;
    }
    this.one[0] = x - this.originX;
    this.one[1] = this.usual - far;
    this.where.follow(0, this.one, 0, dt, 0.9, 1.5, 1, 12);

    const up = this.jump(hipY, dt, first);
    let low = Infinity;
    for (const j of FEET) low = Math.min(low, body[j * 3 + 1]);
    const ox = this.where.p[0];
    const oz = this.where.p[1];
    const oy = up + 0.02 - low;
    for (let j = 0; j < N; j++) {
      out.joints[j * 3] = body[j * 3] + ox;
      out.joints[j * 3 + 1] = body[j * 3 + 1] + oy;
      out.joints[j * 3 + 2] = body[j * 3 + 2] + oz;
    }
    out.joints[ROOT * 3] = ox;
    out.joints[ROOT * 3 + 1] = oy;
    out.joints[ROOT * 3 + 2] = oz;

    // As it came in: only moved, so the difference is what the filter does.
    let rawLow = Infinity;
    for (const j of FEET) rawLow = Math.min(rawLow, this.world[j * 3 + 1]);
    for (let j = 0; j < N; j++) {
      out.raw[j * 3] = this.world[j * 3] + this.one[0];
      out.raw[j * 3 + 1] = this.world[j * 3 + 1] + 0.02 - rawLow;
      out.raw[j * 3 + 2] = this.world[j * 3 + 2] + this.one[1];
    }
    out.raw[ROOT * 3] = this.one[0];
    out.raw[ROOT * 3 + 1] = 0.02 - rawLow;
    out.raw[ROOT * 3 + 2] = this.one[1];

    if (Number.isNaN(s.ball[0]) || Math.max(conf[J.lHip], conf[J.rHip]) < this.settings.lose) return;
    this.ball(s.ball, out, eye, s.aspect);
  }

  /** How high the lowest foot is off the pitch. Only for a real jump: otherwise it stands. */
  private jump(hipY: number, dt: number, first: boolean): number {
    const { flat, conf, metre } = this;
    let foot = Infinity;
    for (const j of FEET) if (conf[j] >= this.settings.lose) foot = Math.min(foot, flat[j * 2 + 1]);
    const hip = (hipY + 0.5) / metre;
    if (!first) this.hipSpeed += ((hip - this.hipWas) / dt - this.hipSpeed) * euroAlpha(6, dt);
    this.hipWas = hip;
    if (foot === Infinity) {
      this.flying = 0;
      this.one[1] = 0;
      return 0;
    }
    // The pitch in metres under the middle of the picture, so it stays the same when the player comes closer.
    const ground = (foot + 0.5) / metre;
    if (first) this.floor = ground;
    const rise = ground - this.floor;
    if (!this.flying && rise > 0.05 && this.hipSpeed > 0.7) this.flying = dt;
    else if (this.flying) {
      this.flying += dt;
      // Back down, or up for longer than any jump lasts: then it was the floor that moved.
      if (rise < 0.03 || this.flying > 1) {
        this.flying = 0;
        this.floor = ground;
      }
    }
    if (!this.flying) this.floor += rise * euroAlpha(rise < 0 ? 4 : 0.8, dt);
    const was = this.scratch[0];
    const want = this.flying ? Math.max(0, rise - 0.02) : 0;
    this.scratch[0] = want;
    if (first || (!this.flying && was === 0)) this.air.place(0, this.scratch, 0);
    else this.air.follow(0, this.scratch, 0, dt, 5, 6, 3);
    return Math.max(0, this.air.p[0]);
  }

  /** The ball, as far away as the foot (or head) it is nearest to, or else as the player. */
  private ball(b: Float32Array, out: MotionFrame, eye: number, aspect: number) {
    const far = this.usual - this.where.p[1];
    const camera = -this.floor; // The camera looks level, so the middle of the picture is at its own height.
    let depth = 0;
    let near = 0.45;
    const bx = ((b[0] - aspect / 2) * far) / eye - this.originX;
    const by = camera - ((b[1] - 0.5) * far) / eye;
    for (const j of BALL_PARTS) {
      const d = Math.hypot(out.joints[j * 3] - bx, out.joints[j * 3 + 1] - by);
      if (d < near) {
        near = d;
        depth = out.joints[j * 3 + 2] - this.where.p[1];
      }
    }
    const away = Math.max(0.4, far - depth);
    out.ball[0] = ((b[0] - aspect / 2) * away) / eye - this.originX;
    out.ball[1] = Math.max((b[2] * away) / eye, camera - ((b[1] - 0.5) * away) / eye);
    out.ball[2] = this.where.p[1] + depth;
  }
}
const BALL_PARTS = [J.lToe, J.rToe, J.lKnee, J.rKnee, J.head] as const;
