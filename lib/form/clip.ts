/**
 * Turns a recording's camera poses into a 3D movement with the player's own proportions.
 *
 * Unlike live tracking this can look ahead as well as back, so every joint is placed using the frames on
 * both sides of it: left/right mix-ups are solved over the whole recording at once, misreads are outvoted
 * and hidden joints are bridged without lag.
 *
 * Space: metres, y up from the floor, x to the right of the picture, z towards the camera.
 */
import { fitLengths, FROM_LANDMARK, J, JOINT_COUNT, type BoneLengths } from '@/lib/form/body';
import { L, type Landmark } from '@/lib/pose/geometry';
import type { BodyProfile } from '@/lib/types';

export interface RawFrame {
  /** Milliseconds. */
  t: number;
  image?: Landmark[];
  world?: Landmark[];
  /** In picture heights, like everywhere else in lib/ball. */
  ball?: { x: number; y: number; r: number } | null;
}

export type Vec = [number, number, number];

export interface Clip {
  fps: number;
  n: number;
  /** n × 17 × 3 coordinates. */
  joints: Float32Array;
  /** n × 3, NaN where the ball wasn't seen. Null when it was never followed. */
  ball: Float32Array | null;
  ballR: number;
  lengths: BoneLengths;
  body: BodyProfile;
  /** Share of the recording each joint was clearly seen, 0..1. */
  sure: number[];
  /** Pictures per second that were studied. */
  seenFps: number;
  /** Share of the time (0 to 1) lost in gaps without a picture of the player, where movement is only guessed. */
  missed?: number;
}

export const joint = (c: Clip, f: number, j: number): Vec => {
  const i = (Math.max(0, Math.min(c.n - 1, f)) * JOINT_COUNT + j) * 3;
  return [c.joints[i], c.joints[i + 1], c.joints[i + 2]];
};
export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const take = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const times = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const size = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec): Vec => times(a, 1 / (size(a) || 1));
export const halfway = (a: Vec, b: Vec): Vec => times(add(a, b), 0.5);

const MIRROR = (i: number) => (i === 0 ? 0 : i <= 10 ? i : i % 2 ? i + 1 : i - 1);
const GROUPS = [
  [L.lShoulder, L.rShoulder, L.lHip, L.rHip],
  [L.lKnee, L.rKnee, L.lAnkle, L.rAnkle, L.lHeel, L.rHeel, L.lFoot, L.rFoot],
  [L.lElbow, L.rElbow, L.lWrist, L.rWrist],
];
/** Changing your mind about which leg is which costs this many metres of sudden movement. */
const SWITCH_COST = 0.2;

/** Finds where the model mixed up left and right: whichever labelling makes every limb travel least over the whole recording. */
export function untangle(frames: RawFrame[], aspect: number): RawFrame[] {
  const idx = frames.flatMap((f, i) => (f.image && f.world ? [i] : []));
  const out = frames.map((f) => ({ ...f, image: f.image && [...f.image], world: f.world && [...f.world] }));
  if (idx.length < 3) return out;
  for (const group of GROUPS) {
    const key = group.slice(0, 4);
    const travel = (a: RawFrame, b: RawFrame, crossed: boolean) => {
      let sum = 0;
      for (const i of key) {
        const k = crossed ? MIRROR(i) : i;
        const torso = Math.max(0.05, Math.hypot((b.image![L.lShoulder].x - b.image![L.lHip].x) * aspect, b.image![L.lShoulder].y - b.image![L.lHip].y));
        const sure = Math.min(a.image![i].visibility ?? 1, b.image![k].visibility ?? 1);
        sum += (sure * 0.5 * Math.hypot((a.image![i].x - b.image![k].x) * aspect, a.image![i].y - b.image![k].y)) / torso;
        sum += sure * Math.hypot(a.world![i].x - b.world![k].x, a.world![i].y - b.world![k].y, (a.world![i].z - b.world![k].z) * 0.5);
      }
      return sum / key.length;
    };
    // state 0 = labels as given, 1 = swapped. Being swapped costs a little, so the model's own labels win ties.
    let cost = [0, 0.2];
    const from: [number, number][] = [];
    for (let n = 1; n < idx.length; n++) {
      const a = frames[idx[n - 1]];
      const b = frames[idx[n]];
      const same = travel(a, b, false);
      const crossed = travel(a, b, true);
      const next = [0, 1].map((s) => {
        const stay = cost[s] + same;
        const change = cost[1 - s] + crossed + SWITCH_COST;
        return { c: Math.min(stay, change) + s * 0.004, f: stay <= change ? s : 1 - s };
      });
      from.push([next[0].f, next[1].f]);
      cost = [next[0].c, next[1].c];
    }
    let s = cost[0] <= cost[1] ? 0 : 1;
    for (let n = idx.length - 1; n >= 0; n--) {
      if (s === 1) {
        const f = frames[idx[n]];
        for (const i of group) {
          out[idx[n]].image![i] = f.image![MIRROR(i)];
          out[idx[n]].world![i] = f.world![MIRROR(i)];
        }
        if (group === GROUPS[2]) for (let i = 17; i <= 22; i++) out[idx[n]].image![i] = f.image![MIRROR(i)];
      }
      if (n > 0) s = from[n - 1][s];
    }
  }
  return out;
}

interface Series {
  t: number[];
  v: number[];
  w: number[];
}

/** Local curve through the points around `t`: follows quick movements, ignores the odd wild one. Width in ms. */
function curveAt(s: Series, trust: number[], t: number, width: number): number {
  for (let wide = width; wide < width * 10; wide *= 1.7) {
    // Binary search for the window.
    let lo = 0;
    let hi = s.t.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (s.t[m] < t - 2.6 * wide) lo = m + 1;
      else hi = m;
    }
    const S = [0, 0, 0, 0, 0];
    const T = [0, 0, 0];
    let left = 0;
    let right = 0;
    for (let i = lo; i < s.t.length && s.t[i] <= t + 2.6 * wide; i++) {
      const x = (s.t[i] - t) / wide;
      const w = s.w[i] * trust[i] * Math.exp(-0.5 * x * x);
      if (x <= 0) left += w;
      if (x >= 0) right += w;
      let p = w;
      for (let k = 0; k < 5; k++) {
        S[k] += p;
        if (k < 3) T[k] += p * s.v[i];
        p *= x;
      }
    }
    if (S[0] < 1) continue;
    const mean = T[0] / S[0];
    // At an edge or a gap a curve would shoot off, so use the plain average or a line there.
    if (Math.min(left, right) < 0.25 * S[0]) {
      const det = S[0] * (S[2] + 0.4 * S[0]) - S[1] * S[1];
      return det > 1e-9 ? (T[0] * (S[2] + 0.4 * S[0]) - T[1] * S[1]) / det : mean;
    }
    const e = 0.02 * S[0];
    const a = S[2] + e;
    const b = S[4] + e;
    const det = S[0] * (a * b - S[3] * S[3]) - S[1] * (S[1] * b - S[3] * S[2]) + S[2] * (S[1] * S[3] - a * S[2]);
    if (Math.abs(det) < 1e-9) return mean;
    return (T[0] * (a * b - S[3] * S[3]) - S[1] * (T[1] * b - S[3] * T[2]) + S[2] * (T[1] * S[3] - a * T[2])) / det;
  }
  // Nothing near: the closest point there is.
  let best = 0;
  let gap = Infinity;
  s.t.forEach((x, i) => {
    if (s.w[i] > 0.05 && Math.abs(x - t) < gap) {
      gap = Math.abs(x - t);
      best = s.v[i];
    }
  });
  return best;
}

/** Sharpest real turn, per unit of reading error. */
const TURN = 10_000;

/**
 * How believable each point is. A misread jumps away and comes back; a real movement, however fast, keeps going. So what
 * counts is how far a point lies outside its neighbours on both sides, with room for real turning points further apart.
 */
function trustIn(s: Series, scale: number): number[] {
  let trust = s.t.map(() => 1);
  for (let round = 0; round < 2; round++) {
    const off = s.t.map((_, i) => {
      let worst = 0;
      let before = i;
      let after = i;
      for (let k = 0; k < 3; k++) {
        do before--;
        while (before >= 0 && trust[before] * s.w[before] < 0.1);
        do after++;
        while (after < s.t.length && trust[after] * s.w[after] < 0.1);
        if (before < 0 || after >= s.t.length) break;
        // Even a kicking foot can only turn round so sharply: about 12 g.
        const half = (s.t[after] - s.t[before]) / 2000;
        const room = (TURN * scale * half * half) / 2;
        const lo = Math.min(s.v[before], s.v[after]);
        const hi = Math.max(s.v[before], s.v[after]);
        worst = Math.max(worst, lo - s.v[i] - room, s.v[i] - hi - room);
      }
      return worst;
    });
    const typical = Math.max(scale, 1.5 * [...off].sort((a, b) => a - b)[Math.floor(off.length * 0.6)]);
    trust = off.map((r) => Math.max(0, 1 - (r / (5 * typical)) ** 2) ** 2);
  }
  return trust;
}

const WIDTH = 42;

/** Smooths hard where little happens and barely at all in a fast swing. `scale` is the usual error of one reading. */
function smooth(t: number[], v: number[], w: number[], at: number[], scale: number, width = WIDTH): number[] {
  const s = { t, v, w };
  const trust = trustIn(s, scale);
  return at.map((x) => {
    const speed = Math.abs(curveAt(s, trust, x + 20, width) - curveAt(s, trust, x - 20, width)) / 0.04;
    return curveAt(s, trust, x, width * (1 - 0.45 * Math.min(1, speed / (250 * scale))));
  });
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

/** The tree every pose is rebuilt from: joint, parent, bone. Hips and shoulders are placed first. */
const TREE: [number, number, keyof BoneLengths][] = [
  [J.lElbow, J.lShoulder, 'upperArm'], [J.rElbow, J.rShoulder, 'upperArm'], [J.lWrist, J.lElbow, 'forearm'], [J.rWrist, J.rElbow, 'forearm'],
  [J.lKnee, J.lHip, 'thigh'], [J.rKnee, J.rHip, 'thigh'], [J.lAnkle, J.lKnee, 'shin'], [J.rAnkle, J.rKnee, 'shin'],
  [J.lHeel, J.lAnkle, 'heel'], [J.rHeel, J.rAnkle, 'heel'], [J.lToe, J.lAnkle, 'toe'], [J.rToe, J.rAnkle, 'toe'],
];

/**
 * How far both feet are off the floor, from how far they rose in the picture. Only a real jump counts: the hips go up
 * with the feet and come down within a second. Feet that seem to rise while the player sinks were just misplaced, and
 * so were feet that hang in the air for longer than gravity allows at that height.
 */
export function jumpHeights(rise: number[], hips: number[], fps: number): number[] {
  const out = rise.map(() => 0);
  const NOISE = 0.03;
  for (let a = 0; a < rise.length; a++) {
    if (rise[a] <= NOISE) continue;
    let b = a;
    while (b + 1 < rise.length && rise[b + 1] > NOISE) b++;
    const high = Math.max(...rise.slice(a, b + 1));
    const lift = Math.max(...hips.slice(a, b + 1)) - Math.min(hips[Math.max(0, a - 1)], hips[Math.min(hips.length - 1, b + 1)]);
    const seconds = (b - a + 1) / fps;
    const needs = (9.81 * seconds ** 2) / 8;
    if (seconds < 1.1 && lift > 0.4 * high && high > 0.4 * needs) for (let i = a; i <= b; i++) out[i] = rise[i] - NOISE;
    a = b;
  }
  return out;
}

export interface BuildOptions {
  aspect: number;
  body: BodyProfile;
  /** The player stood tall and still until this time, which shows which way is up. Not part of the result. */
  standUntil?: number;
}

/** Null when the player wasn't seen for long enough to build anything. */
export function buildClip(raw: RawFrame[], { aspect, body, standUntil = -Infinity }: BuildOptions): Clip | null {
  const frames = untangle(raw, aspect);
  const seen = frames.filter((f) => f.image && f.world);
  const moving = seen.filter((f) => f.t > standUntil);
  if (moving.length < 12 || moving[moving.length - 1].t - moving[0].t < 700) return null;

  const height = body.heightCm / 100;
  const clear = seen.filter((f) => [L.lShoulder, L.rShoulder, L.lHip, L.rHip, L.lKnee, L.rKnee, L.lAnkle, L.rAnkle].every((i) => (f.image![i].visibility ?? 1) > 0.6));
  const still = clear.filter((f) => f.t <= standUntil);
  const { lengths, scale } = fitLengths((still.length >= 8 ? still : clear).map((f) => f.world!), height);

  // Picture heights per real metre, from the player's own bones. Their distance changes slowly.
  const ts = seen.map((f) => f.t);
  const perMetre = seen.map((f) => {
    let px = 0;
    let m = 0;
    for (const [a, b] of [[L.lShoulder, L.lHip], [L.rShoulder, L.rHip], [L.lHip, L.lKnee], [L.rHip, L.rKnee], [L.lKnee, L.lAnkle], [L.rKnee, L.rAnkle]]) {
      px += Math.hypot((f.image![a].x - f.image![b].x) * aspect, f.image![a].y - f.image![b].y);
      m += Math.hypot(f.world![a].x - f.world![b].x, f.world![a].y - f.world![b].y);
    }
    return { v: px / Math.max(0.1, m) / scale, w: m > 0.8 ? 1 : 0.05 };
  });

  const gaps = moving.slice(1).map((f, i) => f.t - moving[i].t);
  const seenFps = 1000 / Math.max(1, median(gaps));
  const fps = seenFps > 42 ? 60 : 30;
  const missed = gaps.filter((g) => g > 200).reduce((a, g) => a + g, 0) / (moving[moving.length - 1].t - moving[0].t);
  const t0 = moving[0].t;
  const n = Math.floor(((moving[moving.length - 1].t - t0) / 1000) * fps) + 1;
  const at = Array.from({ length: n }, (_, i) => t0 + (i * 1000) / fps);
  // The standing part is rebuilt too, to find out which way is up.
  const stillAt = still.length >= 8 ? still.filter((_, i) => i % 3 === 0).map((f) => f.t) : [];
  const want = [...stillAt, ...at];

  const metre = smooth(ts, perMetre.map((p) => p.v), perMetre.map((p) => p.w), want, 0.005, 260);

  // Smooth every joint, in the picture and in the model's own 3D guess.
  const curves = FROM_LANDMARK.map((ids) => {
    const pick = (f: RawFrame, k: 'image' | 'world', axis: 'x' | 'y' | 'z') => ids.reduce((s, i) => s + f[k]![i][axis], 0) / ids.length;
    const w = seen.map((f) => Math.max(0.02, Math.min(...ids.map((i) => f.image![i].visibility ?? 1)) ** 2));
    const run = (k: 'image' | 'world', axis: 'x' | 'y' | 'z', tolerance: number) => smooth(ts, seen.map((f) => pick(f, k, axis)), w, want, tolerance, axis === 'z' ? WIDTH * 1.4 : WIDTH);
    return { ix: run('image', 'x', 0.004), iy: run('image', 'y', 0.004), wx: run('world', 'x', 0.012), wy: run('world', 'y', 0.012), wz: run('world', 'z', 0.02) };
  });

  /** Direction from one joint to another at frame f, `len` metres long. */
  const bone = (f: number, len: number, w: Vec, picture: [number, number] | null): Vec => {
    const guess = times(w, scale);
    if (!picture) return times(unit(guess), len);
    // Up, down and sideways come from the picture, where the camera is exact. What's missing from the
    // bone's known length must point towards or away from the camera.
    let x = (guess[0] + picture[0]) / 2;
    let y = (guess[1] + picture[1]) / 2;
    const flat = Math.hypot(x, y);
    const deep = Math.sqrt(Math.max(0, len * len - flat * flat));
    const agree = Math.min(1, Math.abs(guess[2]) / (0.25 * len)); // Near zero the direction is a coin toss.
    const z = guess[2] * (1 - 0.5 * agree) + Math.sign(guess[2]) * deep * 0.5 * agree;
    if (flat > len) {
      x *= len / flat;
      y *= len / flat;
    }
    return times(unit([x, y, z]), len);
  };

  const pose = (f: number): Vec[] => {
    const W = (j: number): Vec => [curves[j].wx[f], -curves[j].wy[f], -curves[j].wz[f]];
    const P = (j: number): [number, number] => [(curves[j].ix[f] * aspect) / metre[f], -curves[j].iy[f] / metre[f]];
    const way = (a: number, b: number): [number, number] => [P(b)[0] - P(a)[0], P(b)[1] - P(a)[1]];
    const p: Vec[] = Array.from({ length: JOINT_COUNT }, () => [0, 0, 0]);
    const hipAcross = bone(f, lengths.hips, take(W(J.lHip), W(J.rHip)), way(J.rHip, J.lHip));
    p[J.lHip] = times(hipAcross, 0.5);
    p[J.rHip] = times(hipAcross, -0.5);
    const mid2 = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const hipP = mid2(P(J.lHip), P(J.rHip));
    const topP = mid2(P(J.lShoulder), P(J.rShoulder));
    const top = bone(f, lengths.trunk, take(halfway(W(J.lShoulder), W(J.rShoulder)), halfway(W(J.lHip), W(J.rHip))), [topP[0] - hipP[0], topP[1] - hipP[1]]);
    const across = bone(f, lengths.shoulders, take(W(J.lShoulder), W(J.rShoulder)), way(J.rShoulder, J.lShoulder));
    p[J.lShoulder] = add(top, times(across, 0.5));
    p[J.rShoulder] = add(top, times(across, -0.5));
    p[J.head] = add(top, bone(f, lengths.neck, take(W(J.head), halfway(W(J.lShoulder), W(J.rShoulder))), [P(J.head)[0] - topP[0], P(J.head)[1] - topP[1]]));
    for (const [j, parent, key] of TREE) {
      // Feet are too small in the picture for the length trick.
      const foot = key === 'heel' || key === 'toe';
      p[j] = add(p[parent], bone(f, lengths[key], take(W(j), W(parent)), foot ? null : way(parent, j)));
    }
    return p;
  };

  const poses = want.map((_, f) => pose(f));

  // A phone leaning against something looks slightly up, and the model tends to lean people. Standing tall shows by how much.
  const lean = stillAt.map((_, f) => unit(take(halfway(poses[f][J.lShoulder], poses[f][J.rShoulder]), halfway(poses[f][J.lAnkle], poses[f][J.rAnkle]))));
  if (lean.length) {
    const up = unit(lean.reduce((a, b) => add(a, b)));
    const angle = Math.acos(Math.max(-1, Math.min(1, up[1])));
    if (angle > 0.01 && angle < 0.5) {
      const axis = unit(cross(up, [0, 1, 0]));
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      for (const p of poses) p.forEach((v, j) => (p[j] = add(add(times(v, c), times(cross(axis, v), s)), times(axis, dot(axis, v) * (1 - c)))));
    }
  }

  // Where the floor is in the picture: the lowest a foot has been around that time.
  const footY = want.map((_, f) => Math.max(...[J.lHeel, J.rHeel, J.lToe, J.rToe].map((j) => curves[j].iy[f])));
  const reach = Math.round(1.1 * fps);
  const floor = want.map((_, f) => {
    if (f < stillAt.length) return footY[f];
    const near = footY.slice(Math.max(stillAt.length, f - reach), f + reach + 1).sort((a, b) => a - b);
    return near[Math.floor(near.length * 0.85)];
  });
  const originX = median(at.map((_, i) => ((curves[J.lHip].ix[i + stillAt.length] + curves[J.rHip].ix[i + stillAt.length]) / 2) * aspect));

  const air = jumpHeights(
    at.map((_, i) => (floor[i + stillAt.length] - footY[i + stillAt.length]) / metre[i + stillAt.length]),
    at.map((_, i) => -(curves[J.lHip].iy[i + stillAt.length] + curves[J.rHip].iy[i + stillAt.length]) / 2 / metre[i + stillAt.length]),
    fps,
  );
  const joints = new Float32Array(n * JOINT_COUNT * 3);
  for (let i = 0; i < n; i++) {
    const f = i + stillAt.length;
    const p = poses[f];
    const lowest = Math.min(...[J.lHeel, J.rHeel, J.lToe, J.rToe].map((j) => p[j][1])) - 0.02;
    const hipX = (((curves[J.lHip].ix[f] + curves[J.rHip].ix[f]) / 2) * aspect - originX) / metre[f];
    const move: Vec = [hipX, air[i] - lowest, 0];
    p.forEach((v, j) => joints.set(add(v, move), (i * JOINT_COUNT + j) * 3));
  }

  // The ball has no depth of its own, so it goes as far from the camera as the nearest foot.
  const balls = raw.filter((f) => f.ball);
  let ball: Float32Array | null = null;
  let ballR = 0.11;
  if (balls.length >= 5) {
    ball = new Float32Array(n * 3).fill(NaN);
    ballR = Math.max(0.03, Math.min(0.13, median(balls.map((b) => b.ball!.r)) / median(metre)));
    let k = 0;
    for (let i = 0; i < n; i++) {
      while (k < balls.length - 2 && balls[k + 1].t < at[i]) k++;
      const a = balls[k];
      const b = balls[k + 1];
      const f = i + stillAt.length;
      // Gaps are short enough to bridge with a straight line; gravity over 0.2 s is a few centimetres.
      if (at[i] < a.t - 20 || at[i] > b.t + 20 || b.t - a.t > 220) continue;
      const u = Math.max(0, Math.min(1, (at[i] - a.t) / Math.max(1, b.t - a.t)));
      const x = ((a.ball!.x + (b.ball!.x - a.ball!.x) * u) - originX) / metre[f];
      const y = Math.max(ballR, (floor[f] - (a.ball!.y + (b.ball!.y - a.ball!.y) * u)) / metre[f]);
      const feet = [J.lToe, J.rToe].map((j) => Array.from(joints.subarray((i * JOINT_COUNT + j) * 3, (i * JOINT_COUNT + j) * 3 + 3)) as Vec);
      const near = feet.reduce((m, v) => (Math.hypot(v[0] - x, v[1] - y) < Math.hypot(m[0] - x, m[1] - y) ? v : m));
      ball.set([x, y, near[2]], i * 3);
    }
  }

  // The model also guesses joints outside the picture. Those don't count as seen.
  const clearly = (l: Landmark) => (l.visibility ?? 1) > 0.5 && l.y < 1 && l.y > 0 && l.x > 0 && l.x < 1;
  const sure = FROM_LANDMARK.map((ids) => moving.filter((f) => ids.every((i) => clearly(f.image![i]))).length / Math.max(1, raw.filter((f) => f.t > standUntil).length));
  return { fps, n, joints, ball, ballR, lengths, body, sure, seenFps: Math.round(seenFps), missed: Math.round(missed * 100) / 100 };
}
