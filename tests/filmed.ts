/** A made-up player with exact joint angles, filmed by a made-up shaky camera model. Shared by the 3D tests. */
import { ADULT, typicalLengths } from '@/lib/form/body';
import { buildClip, type RawFrame, type Vec } from '@/lib/form/clip';
import { focalOf } from '@/lib/motion/MotionFilter';
import type { Landmark, PoseFrame } from '@/lib/pose/geometry';
import type { BodyProfile } from '@/lib/types';

export const RAD = Math.PI / 180;
export const ASPECT = 0.75;
/** Picture heights per metre. */
export const ZOOM = 0.4;

export interface Pose {
  /** Knee bend and thigh lift (forwards), degrees, per leg. */
  kneeL?: number;
  kneeR?: number;
  hipL?: number;
  hipR?: number;
  lean?: number;
  /** Feet off the floor, metres. */
  air?: number;
  /** Knees pushed inwards, metres. */
  valgus?: number;
  elbow?: number;
  /** 0 faces the camera, 90 shows the left side of the picture. */
  turn?: number;
  x?: number;
}

/** A person with exact joint angles, as the camera model would report them. */
export function person(p: Pose, height = 1.8): { frame: PoseFrame; joints: Record<string, Vec> } {
  const b = typicalLengths(height);
  const turn = (p.turn ?? 0) * RAD;
  // Own directions: l = to their left, u = up, f = forwards.
  const place = (l: number, u: number, f: number): Vec => [l * Math.cos(turn) + f * Math.sin(turn), u, -l * Math.sin(turn) + f * Math.cos(turn)];
  const pts: Record<string, [number, number, number]> = {};
  for (const [s, sgn, hip, knee] of [['l', 1, p.hipL ?? 0, p.kneeL ?? 0], ['r', -1, p.hipR ?? 0, p.kneeR ?? 0]] as const) {
    const h: [number, number, number] = [(sgn * b.hips) / 2, 0, 0];
    const inward = -sgn * (p.valgus ?? 0);
    const drop = Math.sqrt(b.thigh ** 2 - inward ** 2);
    const k: [number, number, number] = [h[0] + inward, -drop * Math.cos(hip * RAD), drop * Math.sin(hip * RAD)];
    const shin = Math.sqrt(b.shin ** 2 - inward ** 2);
    const a: [number, number, number] = [h[0], k[1] - shin * Math.cos((hip - knee) * RAD), k[2] + shin * Math.sin((hip - knee) * RAD)];
    pts[`${s}Hip`] = h;
    pts[`${s}Knee`] = k;
    pts[`${s}Ankle`] = a;
    pts[`${s}Heel`] = [a[0], a[1] - 0.04, a[2] - 0.04];
    pts[`${s}Toe`] = [a[0], a[1] - 0.04, a[2] + Math.sqrt(b.toe ** 2 - 0.0016)];
    const lean = (p.lean ?? 0) * RAD;
    const sh: [number, number, number] = [(sgn * b.shoulders) / 2, b.trunk * Math.cos(lean), b.trunk * Math.sin(lean)];
    pts[`${s}Shoulder`] = sh;
    const e: [number, number, number] = [sh[0] + sgn * 0.05, sh[1] - b.upperArm, sh[2]];
    pts[`${s}Elbow`] = e;
    const eb = (p.elbow ?? 20) * RAD;
    pts[`${s}Wrist`] = [e[0], e[1] - b.forearm * Math.cos(eb), e[2] + b.forearm * Math.sin(eb)];
  }
  const lean = (p.lean ?? 0) * RAD;
  pts.head = [0, (b.trunk + b.neck) * Math.cos(lean), (b.trunk + b.neck) * Math.sin(lean)];
  const low = Math.min(pts.lHeel[1], pts.rHeel[1], pts.lToe[1], pts.rToe[1]);
  const joints = Object.fromEntries(Object.entries(pts).map(([k, v]) => [k, place(...v)]));
  const lift = -low + (p.air ?? 0);
  const image: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.3, z: 0, visibility: 0.99 }));
  const world: Landmark[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0.99 }));
  // The camera model thinks everyone is average-sized.
  const k = 1.65 / height;
  const ids: [string, number[]][] = [
    ['head', [0, 7, 8]], ['lShoulder', [11]], ['rShoulder', [12]], ['lElbow', [13]], ['rElbow', [14]], ['lWrist', [15, 17, 19, 21]], ['rWrist', [16, 18, 20, 22]],
    ['lHip', [23]], ['rHip', [24]], ['lKnee', [25]], ['rKnee', [26]], ['lAnkle', [27]], ['rAnkle', [28]], ['lHeel', [29]], ['rHeel', [30]], ['lToe', [31]], ['rToe', [32]],
  ];
  for (const [name, list] of ids)
    for (const i of list) {
      const v = joints[name];
      image[i] = { x: 0.5 + ((v[0] + (p.x ?? 0)) * ZOOM) / ASPECT, y: 0.92 - (v[1] + lift) * ZOOM, z: 0, visibility: 0.99 };
      world[i] = { x: v[0] * k, y: -v[1] * k, z: -v[2] * k, visibility: 0.99 };
    }
  return { frame: { image, world }, joints };
}

let seed = 7;
export const noise = (a: number) => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * a;
export const STAND = 1200;

/** Stands tall, then does the movement. 30 pictures a second with shaky joints. */
export function film(
  secs: number,
  f: (t: number) => Pose,
  opts: { height?: number; fault?: (fr: RawFrame, t: number) => RawFrame; ball?: (t: number) => Vec | null; turn?: number; closer?: (t: number) => number } = {},
): RawFrame[] {
  const out: RawFrame[] = [];
  // The camera is 1.05 m up, level, and the player normally stands where 1 m is ZOOM picture heights.
  const usual = focalOf(ASPECT) / ZOOM;
  for (let t = 0; t < STAND + secs * 1000; t += 33.3) {
    const m = t - STAND;
    const { frame } = person({ turn: opts.turn, ...(m < 0 ? {} : f(m)) }, opts.height);
    const near = m < 0 ? 0 : (opts.closer?.(m) ?? 0);
    if (near) {
      const k = usual / (usual - near);
      for (const l of frame.image) {
        l.x = 0.5 + (l.x - 0.5) * k;
        l.y = 0.5 + (l.y - 0.5) * k;
      }
    }
    frame.image.forEach((l) => ((l.x += noise(0.003)), (l.y += noise(0.003))));
    frame.world!.forEach((l) => ((l.x += noise(0.012)), (l.y += noise(0.012)), (l.z += noise(0.03))));
    const b = m >= 0 ? opts.ball?.(m) : null;
    const bz = b ? usual / (usual - b[2]) : 1;
    const raw: RawFrame = { t, ...frame, ball: b ? { x: 0.5 * ASPECT + b[0] * ZOOM * bz, y: 0.5 + (0.42 - b[1] * ZOOM) * bz, r: 0.11 * ZOOM * bz } : null };
    out.push(m > 0 && opts.fault ? opts.fault(raw, m) : raw);
  }
  return out;
}
export const tall: BodyProfile = { ...ADULT, heightCm: 180, weightKg: 75 };
export const build = (raw: RawFrame[], body = tall) => buildClip(raw, { aspect: ASPECT, body, standUntil: STAND })!;
export const wave = (t: number, period: number) => (1 - Math.cos((t / period) * 2 * Math.PI)) / 2;
export const squats = (deep: number, lean = 25) => (t: number): Pose => {
  const w = wave(t, 2500);
  return { kneeL: deep * w, kneeR: deep * w, hipL: deep * 0.55 * w, hipR: deep * 0.55 * w, lean: lean * w };
};
