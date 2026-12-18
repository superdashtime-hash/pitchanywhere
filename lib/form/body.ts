/**
 * The player's body in numbers: how long each bone is, how heavy each part is and so how thick to draw it.
 * Starting points are the standard body tables used in movement science (Winter: segment lengths as a
 * share of height, segment masses as a share of weight), then corrected with what the camera measured.
 */
import { L, type Landmark } from '@/lib/pose/geometry';
import type { BodyProfile } from '@/lib/types';

/** The joints kept in a recording. `head` sits between the ears. */
export const J = {
  head: 0,
  lShoulder: 1, rShoulder: 2, lElbow: 3, rElbow: 4, lWrist: 5, rWrist: 6,
  lHip: 7, rHip: 8, lKnee: 9, rKnee: 10, lAnkle: 11, rAnkle: 12, lHeel: 13, rHeel: 14, lToe: 15, rToe: 16,
} as const;
export const JOINT_COUNT = 17;
/** Which camera landmark is which joint. The head is worked out from both ears. */
export const FROM_LANDMARK: number[][] = [
  [7, 8], [L.lShoulder], [L.rShoulder], [L.lElbow], [L.rElbow], [L.lWrist], [L.rWrist],
  [L.lHip], [L.rHip], [L.lKnee], [L.rKnee], [L.lAnkle], [L.rAnkle], [L.lHeel], [L.rHeel], [L.lFoot], [L.rFoot],
];

export interface BoneLengths {
  shoulders: number;
  hips: number;
  trunk: number;
  neck: number;
  upperArm: number;
  forearm: number;
  thigh: number;
  shin: number;
  /** Ankle to heel, and ankle to toes. */
  heel: number;
  toe: number;
}

/** Share of standing height. Joint centres, not skin. */
const SHARE: BoneLengths = { shoulders: 0.215, hips: 0.12, trunk: 0.288, neck: 0.118, upperArm: 0.186, forearm: 0.146, thigh: 0.245, shin: 0.246, heel: 0.045, toe: 0.11 };
/** Ankle height plus the top of the head above the ears: the parts of a person's height no bone here covers. */
const REST = 0.103;

export const ADULT: BodyProfile = { heightCm: 172, weightKg: 70, foot: 'right', build: 'average', age: 'adult', units: 'metric' };

/** Upright reach of the bones that stack up to a person's height. */
const stack = (b: BoneLengths) => b.trunk + b.neck + b.thigh + b.shin;

export function typicalLengths(heightM: number): BoneLengths {
  return Object.fromEntries(Object.entries(SHARE).map(([k, v]) => [k, v * heightM])) as unknown as BoneLengths;
}

const d3 = (a: Landmark, b: Landmark) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const between = (a: Landmark, b: Landmark): Landmark => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

/** One pose's bone lengths. Left and right are averaged: nobody's legs differ by what a camera gets wrong. */
function lengthsIn(w: Landmark[]): BoneLengths {
  const both = (a: number, b: number) => (d3(w[a], w[b]) + d3(w[a + 1], w[b + 1])) / 2;
  const top = between(w[L.lShoulder], w[L.rShoulder]);
  return {
    shoulders: d3(w[L.lShoulder], w[L.rShoulder]),
    hips: d3(w[L.lHip], w[L.rHip]),
    trunk: d3(top, between(w[L.lHip], w[L.rHip])),
    neck: d3(between(w[7], w[8]), top),
    upperArm: both(L.lShoulder, L.lElbow),
    forearm: both(L.lElbow, L.lWrist),
    thigh: both(L.lHip, L.lKnee),
    shin: both(L.lKnee, L.lAnkle),
    heel: both(L.lAnkle, L.lHeel),
    toe: both(L.lAnkle, L.lFoot),
  };
}

/** How much the camera's own measurements count against the tables. */
const TRUST = 0.55;

/**
 * This player's bones, in metres. The camera knows proportions (long legs, short trunk) but not size; the
 * player's real height settles that. `scale` turns the camera's metres into real ones.
 */
export function fitLengths(poses: Landmark[][], heightM: number): { lengths: BoneLengths; scale: number } {
  const typical = typicalLengths(heightM);
  if (poses.length < 5) return { lengths: typical, scale: heightM / 1.72 };
  const all = poses.map(lengthsIn);
  // Depth is usually underestimated, so the true length is a little above the middle of what was seen.
  const seen = Object.fromEntries(BONE_KEYS.map((k) => [k, all.map((a) => a[k]).sort((a, b) => a - b)[Math.floor(all.length * 0.6)]])) as unknown as BoneLengths;
  return settleLengths(seen, heightM);
}

export const BONE_KEYS = Object.keys(SHARE) as (keyof BoneLengths)[];

/** From the lengths a camera measured to this player's: in real metres, and never unlike a person. */
export function settleLengths(seen: BoneLengths, heightM: number): { lengths: BoneLengths; scale: number } {
  const typical = typicalLengths(heightM);
  const keys = BONE_KEYS;
  const scale = Math.max(0.5, Math.min(1.6, ((1 - REST) * heightM) / stack(seen)));
  const lengths = { ...typical };
  for (const k of keys) {
    // Nobody is more than a quarter away from the tables; beyond that the camera was wrong.
    const measured = Math.max(0.75 * typical[k], Math.min(1.25 * typical[k], seen[k] * scale));
    lengths[k] = typical[k] + (measured - typical[k]) * TRUST;
  }
  const fix = ((1 - REST) * heightM) / stack(lengths);
  for (const k of ['trunk', 'neck', 'thigh', 'shin'] as const) lengths[k] *= fix;
  return { lengths, scale };
}

/** Each part's share of body weight (both sides together are twice this). */
export const MASS = { trunk: 0.497, head: 0.081, upperArm: 0.028, forearm: 0.016, hand: 0.006, thigh: 0.1, shin: 0.0465, foot: 0.0145 };

/** How each build carries the same weight: share of the weight in trunk and limbs, and the trunk's outline. */
const BUILD = {
  slim: { trunk: 0.97, legs: 1.02, arms: 1.02, shoulders: 0.97, waist: 0.8, hips: 0.95 },
  average: { trunk: 1, legs: 1, arms: 1, shoulders: 1, waist: 0.84, hips: 0.98 },
  athletic: { trunk: 0.94, legs: 1.08, arms: 1.15, shoulders: 1.1, waist: 0.74, hips: 0.93 },
  broad: { trunk: 1.05, legs: 0.97, arms: 1, shoulders: 1.04, waist: 0.98, hips: 1.04 },
} as const;

const DENSITY = 1030;
/** Radius of a round bar with this weight and length. */
const radius = (kg: number, length: number) => Math.sqrt(kg / (DENSITY * Math.PI * length));

export interface BodyShape {
  /** Average radius of each limb part, metres. */
  upperArm: number;
  forearm: number;
  thigh: number;
  shin: number;
  foot: number;
  head: number;
  /** Half the trunk's width at the chest; the waist and hips are shares of it. */
  trunk: number;
  shoulders: number;
  waist: number;
  hips: number;
}

export function bodyShape(p: BodyProfile, l: BoneLengths): BodyShape {
  const b = BUILD[p.build];
  const kg = p.weightKg;
  return {
    upperArm: radius(MASS.upperArm * b.arms * kg, l.upperArm),
    forearm: radius(MASS.forearm * b.arms * kg, l.forearm),
    thigh: radius(MASS.thigh * b.legs * kg, l.thigh),
    shin: radius(MASS.shin * b.legs * kg, l.shin),
    foot: radius(MASS.foot * kg, l.toe + l.heel) * 1.15,
    head: Math.cbrt((3 * MASS.head * kg) / (4 * Math.PI * DENSITY)) * (kg > 90 ? 0.94 : 1),
    // The trunk is an oval about 1.45 times as wide as it is deep.
    trunk: radius(MASS.trunk * b.trunk * kg, l.trunk * 1.12) * Math.sqrt(1.45),
    shoulders: b.shoulders,
    waist: b.waist,
    hips: b.hips,
  };
}

/** How far the player's thighs are from typical for their trunk: 0.1 = 10% longer. */
export const thighExcess = (l: BoneLengths) => l.thigh / l.trunk / (SHARE.thigh / SHARE.trunk) - 1;
export const legLength = (l: BoneLengths) => l.thigh + l.shin;

export const toFeet = (cm: number) => {
  const inches = Math.round(cm / 2.54);
  return { ft: Math.floor(inches / 12), inch: inches % 12 };
};
export const toPounds = (kg: number) => Math.round(kg * 2.20462);
export const heightText = (p: BodyProfile) => (p.units === 'metric' ? `${Math.round(p.heightCm)} cm` : `${toFeet(p.heightCm).ft}′${toFeet(p.heightCm).inch}″`);
export const weightText = (kg: number, p: BodyProfile) => (p.units === 'metric' ? `${Math.round(kg)} kg` : `${toPounds(kg)} lb`);
export const speedText = (mps: number, p: BodyProfile) => (p.units === 'metric' ? `${Math.round(mps * 3.6)} km/h` : `${Math.round(mps * 2.237)} mph`);
export const lengthText = (m: number, p: BodyProfile) => (p.units === 'metric' ? `${Math.round(m * 100)} cm` : `${Math.round(m * 39.37)} in`);

/** Anything outside these is a typing mistake. */
export const LIMITS = { heightCm: [90, 230], weightKg: [15, 220] } as const;
export const validBody = (p: BodyProfile) =>
  p.heightCm >= LIMITS.heightCm[0] && p.heightCm <= LIMITS.heightCm[1] && p.weightKg >= LIMITS.weightKg[0] && p.weightKg <= LIMITS.weightKg[1];
