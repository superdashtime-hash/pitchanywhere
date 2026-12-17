/** Measurements on a 3D recording, and how they are scored. Used by critique.ts and drills.ts. */
import { J, legLength } from '@/lib/form/body';
import { add, cross, dot, halfway, joint, size, take, times, unit, type Clip, type Vec } from '@/lib/form/clip';
import type { FilmKind } from '@/lib/form/moves';
import type { Experience } from '@/lib/types';

export interface Finding {
  id: string;
  kind: 'good' | 'fix';
  title: string;
  /** What was measured, and the goal for this player. */
  value: string;
  goal: string;
  tip: string;
  /** Why the goal is what it is, when their body changed it. */
  why?: string;
  /** Moment to look at, and which joints to light up. */
  frame: number;
  joints: number[];
  drillId?: string;
  /** 0..1 */
  score: number;
  weight: number;
}

export interface Report {
  /** 0..100 */
  score: number;
  reps: number;
  findings: Finding[];
  /** Things worth knowing that aren't right or wrong. */
  facts: { label: string; value: string }[];
  /** What couldn't be judged, and how to film it next time. */
  notes: string[];
  /** Named moments for the timeline. */
  moments: { label: string; frame: number }[];
}

export interface Context {
  move: FilmKind;
  /** The foot they meant to kick with. */
  foot?: 'left' | 'right';
  experience?: Experience;
}

export const deg = (r: number) => (r * 180) / Math.PI;
export const angle = (a: Vec, b: Vec) => deg(Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))));
export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
export const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);

export const SIDES = {
  left: { shoulder: J.lShoulder, elbow: J.lElbow, wrist: J.lWrist, hip: J.lHip, knee: J.lKnee, ankle: J.lAnkle, heel: J.lHeel, toe: J.lToe },
  right: { shoulder: J.rShoulder, elbow: J.rElbow, wrist: J.rWrist, hip: J.rHip, knee: J.rKnee, ankle: J.rAnkle, heel: J.rHeel, toe: J.rToe },
} as const;
export type Side = keyof typeof SIDES;
export const other = (s: Side): Side => (s === 'left' ? 'right' : 'left');
export const BOTH: Side[] = ['left', 'right'];

/** Measurements on a clip. */
export class Body {
  constructor(readonly c: Clip) {}
  at = (f: number, j: number) => joint(this.c, f, j);
  ms = (frames: number) => (frames * 1000) / this.c.fps;
  frames = (ms: number) => Math.max(1, Math.round((ms / 1000) * this.c.fps));

  /** Metres per second. */
  velocity(f: number, j: number): Vec {
    const a = Math.max(0, f - 1);
    const b = Math.min(this.c.n - 1, f + 1);
    return times(take(this.at(b, j), this.at(a, j)), this.c.fps / Math.max(1, b - a));
  }
  speed = (f: number, j: number) => size(this.velocity(f, j));
  /** 0 = straight leg. */
  kneeBend(f: number, s: Side) {
    const k = SIDES[s];
    return 180 - angle(take(this.at(f, k.hip), this.at(f, k.knee)), take(this.at(f, k.ankle), this.at(f, k.knee)));
  }
  elbowBend(f: number, s: Side) {
    const k = SIDES[s];
    return 180 - angle(take(this.at(f, k.shoulder), this.at(f, k.elbow)), take(this.at(f, k.wrist), this.at(f, k.elbow)));
  }
  hipMid = (f: number) => halfway(this.at(f, J.lHip), this.at(f, J.rHip));
  chest = (f: number) => halfway(this.at(f, J.lShoulder), this.at(f, J.rShoulder));
  /** Horizontal direction the body faces. */
  facing(f: number): Vec {
    const across = add(take(this.at(f, J.lHip), this.at(f, J.rHip)), take(this.at(f, J.lShoulder), this.at(f, J.rShoulder)));
    return unit(cross([across[0], 0, across[2]], [0, 1, 0]));
  }
  /** Trunk angle from upright: forward and towards the left, degrees. */
  lean(f: number) {
    const t = unit(take(this.chest(f), this.hipMid(f)));
    const fwd = this.facing(f);
    const left = cross([0, 1, 0], fwd);
    return { forward: deg(Math.atan2(dot(t, fwd), t[1])), left: deg(Math.atan2(dot(t, left), t[1])) };
  }
  /** Shoulders turned against the hips, degrees. */
  twist(f: number) {
    const yaw = (a: number, b: number) => {
      const v = take(this.at(f, a), this.at(f, b));
      return Math.atan2(v[2], v[0]);
    };
    const d = deg(yaw(J.lShoulder, J.rShoulder) - yaw(J.lHip, J.rHip));
    return Math.abs(((d + 540) % 360) - 180);
  }
  /** How far the knee sits inside the middle between hip and ankle, as an angle of the leg. Positive = inwards. */
  kneeIn(f: number, s: Side) {
    const k = SIDES[s];
    const left = cross([0, 1, 0], this.facing(f));
    const inward = s === 'left' ? times(left, -1) : left;
    const off = dot(take(this.at(f, k.knee), halfway(this.at(f, k.hip), this.at(f, k.ankle))), inward);
    return deg(Math.asin(clamp(off / (legLength(this.c.lengths) / 2), -1, 1)));
  }
  /** Lowest point of a foot above the floor. */
  footHeight = (f: number, s: Side) => Math.min(this.at(f, SIDES[s].heel)[1], this.at(f, SIDES[s].toe)[1]) - 0.02;
  /** How far round from facing the camera, 0 = front (or back), 90 = side. */
  view(from = 0, to = this.c.n - 1) {
    let z = 0;
    let n = 0;
    for (let f = from; f <= to; f += 3) {
      z += Math.abs(this.facing(f)[2]);
      n++;
    }
    return deg(Math.acos(clamp(z / Math.max(1, n), 0, 1)));
  }
  range = (from: number, to: number) => {
    const a = Math.max(0, Math.round(from));
    const b = Math.min(this.c.n - 1, Math.round(to));
    return Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
  };
}

export const best = (fs: number[], value: (f: number) => number) => fs.reduce((m, f) => (value(f) > value(m) ? f : m), fs[0] ?? 0);

/** Tallest points of a signal, at least `apart` frames from each other. */
export function peaks(values: number[], min: number, apart: number): number[] {
  const order = values.map((v, i) => i).filter((i) => values[i] >= min && values[i] >= (values[i - 1] ?? -Infinity) && values[i] >= (values[i + 1] ?? -Infinity));
  const out: number[] = [];
  for (const i of order.sort((a, b) => values[b] - values[a])) if (out.every((o) => Math.abs(o - i) >= apart)) out.push(i);
  return out.sort((a, b) => a - b);
}

export interface Check {
  id: string;
  value: number;
  /** Goal range. Leave one side open with ±Infinity. */
  lo: number;
  hi: number;
  /** How far outside the range scores nothing. */
  slack: number;
  show: (v: number) => string;
  weight?: number;
  frame: number;
  joints: number[];
  good: string;
  low?: [title: string, tip: string];
  high?: [title: string, tip: string];
  why?: string;
  drillId?: string;
}

export const degrees = (v: number) => `${Math.round(v)}°`;

export function judge(x: Check): Finding {
  const miss = x.value < x.lo ? x.lo - x.value : x.value > x.hi ? x.value - x.hi : 0;
  const score = clamp(1 - miss / x.slack, 0, 1);
  const goal = x.lo === -Infinity ? `up to ${x.show(x.hi)}` : x.hi === Infinity ? `at least ${x.show(x.lo)}` : `${x.show(x.lo)} to ${x.show(x.hi)}`;
  // Cameras aren't exact: a near miss is fine.
  const fix = score < 0.75 ? (x.value < x.lo ? x.low : x.high) : undefined;
  return {
    id: x.id, kind: fix ? 'fix' : 'good', title: fix ? fix[0] : x.good, tip: fix ? fix[1] : '', value: x.show(x.value), goal: !fix && miss > 0 && x.show(x.value) !== x.show(x.value < x.lo ? x.lo : x.hi) ? `${goal} (close enough)` : goal, why: x.why,
    frame: x.frame, joints: x.joints, drillId: fix ? x.drillId : undefined, score, weight: x.weight ?? 1,
  };
}

/** What counts as fast or high for this player, 1 = an adult who plays on a team. */
export function level(c: Clip, experience: Experience = 'casual') {
  const age = { u12: 0.75, teen: 0.92, adult: 1, '35plus': 0.92 }[c.body.age];
  return age * { new: 0.78, casual: 0.88, team: 1, competitive: 1.1 }[experience];
}

export type Part = Omit<Report, 'score'>;
export const empty = (note: string): Part => ({ reps: 0, findings: [], facts: [], notes: [note], moments: [] });
