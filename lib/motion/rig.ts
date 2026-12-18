/**
 * The 3D character: a mannequin whose bones are turned by quaternions, never by angles around fixed axes. Plain numbers,
 * so it can be tested without a screen.
 *
 * Every bone has its own space: y runs along it, z is its front. A bone's turn is worked out from its parent's, by the
 * shortest way from where it would point at rest to where it points now. So twist is inherited from the parent instead
 * of being made up, and there is no angle at which an axis is lost (gimbal lock) and a limb spins round.
 */
import { bodyShape, J, type BodyShape, type BoneLengths } from '@/lib/form/body';
import type { BodyProfile } from '@/lib/types';

export const BONE = {
  pelvis: 0, chest: 1, head: 2,
  lUpperArm: 3, rUpperArm: 4, lForearm: 5, rForearm: 6,
  lThigh: 7, rThigh: 8, lShin: 9, rShin: 10, lFoot: 11, rFoot: 12,
  ball: 13,
} as const;
export const BONES = 14;

/** x, y, z, w. */
const HALF = Math.SQRT1_2;
const SAME = [0, 0, 0, 1];
/**
 * Each limb bone: its parent, the joints it runs between, and how it sits on its parent at rest. Arms rest pointing
 * sideways and legs down, as far as can be from the directions they can't reach: there the shortest way would be a guess.
 */
const CHAIN: readonly (readonly [bone: number, parent: number, from: number, to: number, rest: readonly number[]])[] = [
  [BONE.lUpperArm, BONE.chest, J.lShoulder, J.lElbow, [0, 0, -HALF, HALF]],
  [BONE.rUpperArm, BONE.chest, J.rShoulder, J.rElbow, [0, 0, HALF, HALF]],
  [BONE.lForearm, BONE.lUpperArm, J.lElbow, J.lWrist, SAME],
  [BONE.rForearm, BONE.rUpperArm, J.rElbow, J.rWrist, SAME],
  [BONE.lThigh, BONE.pelvis, J.lHip, J.lKnee, [0, 0, 1, 0]],
  [BONE.rThigh, BONE.pelvis, J.rHip, J.rKnee, [0, 0, 1, 0]],
  [BONE.lShin, BONE.lThigh, J.lKnee, J.lAnkle, SAME],
  [BONE.rShin, BONE.rThigh, J.rKnee, J.rAnkle, SAME],
  // From pointing down the shin to pointing forwards.
  [BONE.lFoot, BONE.lShin, J.lHeel, J.lToe, [HALF, 0, 0, HALF]],
  [BONE.rFoot, BONE.rShin, J.rHeel, J.rToe, [HALF, 0, 0, HALF]],
];
/** The joints at both ends of each bone, for showing how sure it is. */
export const ENDS: readonly (readonly [number, number])[] = [
  [J.lHip, J.rHip], [J.lShoulder, J.rShoulder], [J.head, J.head],
  [J.lShoulder, J.lElbow], [J.rShoulder, J.rElbow], [J.lElbow, J.lWrist], [J.rElbow, J.rWrist],
  [J.lHip, J.lKnee], [J.rHip, J.rKnee], [J.lKnee, J.lAnkle], [J.rKnee, J.rAnkle], [J.lHeel, J.lToe], [J.rHeel, J.rToe],
];

/** q = a * b: first b, then a. Safe when the output is one of the inputs. */
export function multiplyQ(a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number, q: Float32Array, o: number) {
  const ax = a[ai];
  const ay = a[ai + 1];
  const az = a[ai + 2];
  const aw = a[ai + 3];
  const bx = b[bi];
  const by = b[bi + 1];
  const bz = b[bi + 2];
  const bw = b[bi + 3];
  q[o] = aw * bx + ax * bw + ay * bz - az * by;
  q[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  q[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  q[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** A point turned by q. */
export function rotate(q: ArrayLike<number>, i: number, x: number, y: number, z: number, out: Float32Array) {
  const qx = q[i];
  const qy = q[i + 1];
  const qz = q[i + 2];
  const qw = q[i + 3];
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  out[0] = x + qw * tx + qy * tz - qz * ty;
  out[1] = y + qw * ty + qz * tx - qx * tz;
  out[2] = z + qw * tz + qx * ty - qy * tx;
}

/** The turn that makes x, y and z point along these three directions (each of length 1, square to each other). */
export function fromAxes(xx: number, xy: number, xz: number, yx: number, yy: number, yz: number, zx: number, zy: number, zz: number, q: Float32Array, o: number) {
  const sum = xx + yy + zz;
  let x: number;
  let y: number;
  let z: number;
  let w: number;
  // Always divides by the largest of the four, so it never comes near zero.
  if (sum > 0) {
    const s = Math.sqrt(sum + 1) * 2;
    w = s / 4;
    x = (yz - zy) / s;
    y = (zx - xz) / s;
    z = (xy - yx) / s;
  } else if (xx > yy && xx > zz) {
    const s = Math.sqrt(1 + xx - yy - zz) * 2;
    w = (yz - zy) / s;
    x = s / 4;
    y = (yx + xy) / s;
    z = (zx + xz) / s;
  } else if (yy > zz) {
    const s = Math.sqrt(1 + yy - xx - zz) * 2;
    w = (zx - xz) / s;
    x = (yx + xy) / s;
    y = s / 4;
    z = (zy + yz) / s;
  } else {
    const s = Math.sqrt(1 + zz - xx - yy) * 2;
    w = (xy - yx) / s;
    x = (zx + xz) / s;
    y = (zy + yz) / s;
    z = s / 4;
  }
  q[o] = x;
  q[o + 1] = y;
  q[o + 2] = z;
  q[o + 3] = w;
}

export class Rig {
  /** Four numbers per bone: its turn as a quaternion (x, y, z, w). */
  readonly rot = new Float32Array(BONES * 4);
  /** Where each bone starts, and how much longer it is than at rest (1 unless the raw landmarks are shown). */
  readonly pos = new Float32Array(BONES * 4);
  readonly shape: BodyShape;
  /** Length of each bone as modelled. */
  readonly rest = new Float32Array(BONES).fill(1);
  private readonly v = new Float32Array(3);
  private readonly arc = new Float32Array(4);

  constructor(
    body: BodyProfile,
    readonly lengths: BoneLengths,
    readonly ballR = 0.11,
  ) {
    this.shape = bodyShape(body, lengths);
    const l = lengths;
    this.rest[BONE.pelvis] = this.rest[BONE.chest] = l.trunk;
    this.rest[BONE.head] = l.neck;
    this.rest[BONE.lUpperArm] = this.rest[BONE.rUpperArm] = l.upperArm;
    this.rest[BONE.lForearm] = this.rest[BONE.rForearm] = l.forearm;
    this.rest[BONE.lThigh] = this.rest[BONE.rThigh] = l.thigh;
    this.rest[BONE.lShin] = this.rest[BONE.rShin] = l.shin;
    this.rest[BONE.lFoot] = this.rest[BONE.rFoot] = footLength(l);
    for (let b = 0; b < BONES; b++) this.rot[b * 4 + 3] = this.pos[b * 4 + 3] = 1;
  }

  /** Turns every bone to fit these joints (three numbers each, starting at `o`). */
  solve(p: Float32Array, o = 0) {
    const at = (j: number, k: number) => p[o + j * 3 + k];
    const hx = (at(J.lHip, 0) + at(J.rHip, 0)) / 2;
    const hy = (at(J.lHip, 1) + at(J.rHip, 1)) / 2;
    const hz = (at(J.lHip, 2) + at(J.rHip, 2)) / 2;
    const cx = (at(J.lShoulder, 0) + at(J.rShoulder, 0)) / 2;
    const cy = (at(J.lShoulder, 1) + at(J.rShoulder, 1)) / 2;
    const cz = (at(J.lShoulder, 2) + at(J.rShoulder, 2)) / 2;
    const trunk = Math.hypot(cx - hx, cy - hy, cz - hz) || 1e-6;
    const ux = (cx - hx) / trunk;
    const uy = (cy - hy) / trunk;
    const uz = (cz - hz) / trunk;
    this.block(BONE.pelvis, ux, uy, uz, at(J.lHip, 0) - at(J.rHip, 0), at(J.lHip, 1) - at(J.rHip, 1), at(J.lHip, 2) - at(J.rHip, 2));
    this.block(BONE.chest, ux, uy, uz, at(J.lShoulder, 0) - at(J.rShoulder, 0), at(J.lShoulder, 1) - at(J.rShoulder, 1), at(J.lShoulder, 2) - at(J.rShoulder, 2));
    this.start(BONE.pelvis, hx, hy, hz, trunk);
    this.start(BONE.chest, cx, cy, cz, trunk);
    this.limb(BONE.head, BONE.chest, SAME, cx, cy, cz, at(J.head, 0), at(J.head, 1), at(J.head, 2));
    for (const [bone, parent, a, b, rest] of CHAIN) this.limb(bone, parent, rest, at(a, 0), at(a, 1), at(a, 2), at(b, 0), at(b, 1), at(b, 2));
  }

  /** Puts the ball down. */
  ballAt(x: number, y: number, z: number) {
    this.start(BONE.ball, x, y, z, 1);
  }

  private start(b: number, x: number, y: number, z: number, length: number) {
    this.pos[b * 4] = x;
    this.pos[b * 4 + 1] = y;
    this.pos[b * 4 + 2] = z;
    this.pos[b * 4 + 3] = length / this.rest[b];
  }

  /** Pelvis and chest: y up the trunk, x towards the player's left, so z is the way they face. */
  private block(b: number, ux: number, uy: number, uz: number, sx: number, sy: number, sz: number) {
    let dot = sx * ux + sy * uy + sz * uz;
    let x = sx - dot * ux;
    let y = sy - dot * uy;
    let z = sz - dot * uz;
    let l = Math.hypot(x, y, z);
    if (l < 1e-4) {
      // Both hips in one spot: keep facing the same way.
      rotate(this.rot, b * 4, 1, 0, 0, this.v);
      dot = this.v[0] * ux + this.v[1] * uy + this.v[2] * uz;
      x = this.v[0] - dot * ux;
      y = this.v[1] - dot * uy;
      z = this.v[2] - dot * uz;
      l = Math.hypot(x, y, z) || 1;
    }
    x /= l;
    y /= l;
    z /= l;
    fromAxes(x, y, z, ux, uy, uz, y * uz - z * uy, z * ux - x * uz, x * uy - y * ux, this.rot, b * 4);
  }

  private limb(b: number, parent: number, rest: readonly number[], ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const { rot, v, arc } = this;
    const o = b * 4;
    const len = Math.hypot(bx - ax, by - ay, bz - az);
    this.start(b, ax, ay, az, len);
    multiplyQ(rot, parent * 4, rest, 0, rot, o);
    if (len < 1e-5) return;
    const x = (bx - ax) / len;
    const y = (by - ay) / len;
    const z = (bz - az) / len;
    rotate(rot, o, 0, 1, 0, v);
    const w = 1 + v[0] * x + v[1] * y + v[2] * z;
    if (w < 1e-4) {
      // Exactly backwards: over the side, like a joint would.
      rotate(rot, o, 1, 0, 0, v);
      arc[0] = v[0];
      arc[1] = v[1];
      arc[2] = v[2];
      arc[3] = 0;
    } else {
      arc[0] = v[1] * z - v[2] * y;
      arc[1] = v[2] * x - v[0] * z;
      arc[2] = v[0] * y - v[1] * x;
      arc[3] = w;
      const l = 1 / Math.hypot(arc[0], arc[1], arc[2], w);
      for (let k = 0; k < 4; k++) arc[k] *= l;
    }
    multiplyQ(arc, 0, rot, o, rot, o);
    // Rounding adds up over a chain of bones.
    const l = 1 / Math.hypot(rot[o], rot[o + 1], rot[o + 2], rot[o + 3]);
    for (let k = 0; k < 4; k++) rot[o + k] *= l;
  }
}

/** Heel to toe, with the ankle above and between them. */
const footLength = (l: BoneLengths) => l.heel * 0.7 + Math.sqrt(Math.max(0.0001, l.toe ** 2 - (l.heel * 0.7) ** 2));

/** Numbers per corner: position, normal, colour, then which bones it hangs on (bone, second bone, share of the second, distance between them). */
export const CORNER = 13;
export interface BodyMesh {
  data: Float32Array;
  /** Corners of the body, and after those the ones of the ball. */
  body: number;
  ball: number;
}

type Rgb = readonly [number, number, number];
type V3 = readonly [number, number, number];
const SKIN: Rgb = [0.8, 0.84, 0.9]; // A neutral mannequin, not anyone's skin.
const SHIRT: Rgb = [0.06, 0.73, 0.51];
const SHORTS: Rgb = [0.12, 0.2, 0.36];
const SOCK: Rgb = [0.93, 0.96, 0.99];
/** Left and right are told apart by their boots. */
export const LEFT_BOOT: Rgb = [0.2, 0.6, 1];
export const RIGHT_BOOT: Rgb = [0.98, 0.55, 0.12];
const ROUND = 18;

// Each outline is (place along the bone, share of the average radius); the averages of the squares are about 1.
const THIGH = [[0, 1.12], [0.25, 1.15], [0.6, 0.98], [0.9, 0.78], [1, 0.76]] as const;
const SHIN = [[0, 0.98], [0.28, 1.28], [0.65, 0.88], [0.9, 0.66], [1, 0.68]] as const;
const UPPER_ARM = [[0, 1.12], [0.4, 1.06], [0.8, 0.88], [1, 0.84]] as const;
const FOREARM = [[0, 1.02], [0.25, 1.18], [0.7, 0.86], [1, 0.68]] as const;

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mix = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const crossed = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => mix([0, 0, 0], a, 1 / (Math.hypot(...a) || 1));

interface Row {
  /** Place along the line, 0..1 and beyond. */
  u: number;
  rx: number;
  rz: number;
  c: Rgb;
}

/** Builds the body once, each part in its bone's own space. From then on only the bones move. */
export function buildMesh(rig: Rig): BodyMesh {
  const out: number[] = [];
  const { shape: s, lengths: l, rest } = rig;
  let bone = 0;

  /** A closed shape around the line a–b. `second` lets it bend between two bones, as the trunk does. */
  const tube = (a: V3, b: V3, side: V3, rows: Row[], second?: { bone: number; off: number }, round = ROUND) => {
    const len = Math.hypot(...sub(b, a));
    const axis = unit(sub(b, a));
    const x = unit(mix(side, axis, -(side[0] * axis[0] + side[1] * axis[1] + side[2] * axis[2])));
    const z = crossed(x, axis);
    const ring = (i: number, k: number) => {
      const r = rows[i];
      const before = rows[Math.max(0, i - 1)];
      const after = rows[Math.min(rows.length - 1, i + 1)];
      const slope = (after.rx + after.rz - before.rx - before.rz) / 2 / ((after.u - before.u) * len || 1e-6);
      const t = (k / round) * 2 * Math.PI;
      const cs = Math.cos(t);
      const sn = Math.sin(t);
      const p = mix(mix(mix(a, axis, r.u * len), x, cs * r.rx), z, sn * r.rz);
      const n = unit(mix(unit(mix(mix([0, 0, 0], x, cs * r.rz), z, sn * r.rx)), axis, -slope));
      const u = Math.max(0, Math.min(1, r.u));
      out.push(...p, ...n, ...r.c, bone, second?.bone ?? bone, second ? u * u * (3 - 2 * u) : 0, second?.off ?? 0);
    };
    for (let i = 1; i < rows.length; i++)
      for (let k = 0; k < round; k++) {
        for (const [di, dk] of [[-1, 0], [0, 0], [0, 1], [-1, 0], [0, 1], [-1, 1]]) ring(i + di, (k + dk) % round);
      }
  };
  /** A limb part: rounded ends, and an outline that swells where the muscle is. */
  const limb = (a: V3, b: V3, side: V3, r: number, outline: readonly (readonly [number, number])[], colour: (u: number) => Rgb, flat = 1) => {
    const len = Math.max(0.01, Math.hypot(...sub(b, a)));
    const thick = (u: number) => {
      const i = Math.max(1, outline.findIndex(([x]) => x >= u));
      const [u0, k0] = outline[i - 1];
      const [u1, k1] = outline[i];
      const t = Math.max(0, Math.min(1, (u - u0) / (u1 - u0)));
      return r * (k0 + (k1 - k0) * (t * t * (3 - 2 * t)));
    };
    const rows: Row[] = [];
    const row = (u: number, rad: number) => rows.push({ u, rx: rad, rz: rad * flat, c: colour(Math.max(0, Math.min(1, u))) });
    const ends = [90, 65, 40, 18].map((d) => (d * Math.PI) / 180);
    for (const t of ends) row((-Math.sin(t) * thick(0)) / len, Math.max(0.001, thick(0) * Math.cos(t)));
    for (let i = 0; i <= 12; i++) row(i / 12, thick(i / 12));
    for (const t of [...ends].reverse()) row(1 + (Math.sin(t) * thick(1)) / len, Math.max(0.001, thick(1) * Math.cos(t)));
    tube(a, b, side, rows);
  };
  const sphere = (p: V3, r: number, c: Rgb, k = 1) => {
    const rows = Array.from({ length: 13 }, (_, i) => {
      const t = (i / 12) * Math.PI;
      const rad = Math.max(0.0005, r * Math.sin(t));
      return { u: (1 - Math.cos(t)) / 2, rx: rad, rz: rad, c };
    });
    tube(mix(p, [0, 1, 0], -r * k), mix(p, [0, 1, 0], r * k), [1, 0, 0], rows);
  };
  const X: V3 = [1, 0, 0];

  // Trunk: from just below the hips to the base of the neck. The hips turn one end, the shoulders the other.
  bone = BONE.pelvis;
  const w = s.trunk;
  const outline: [number, number, number, Rgb][] = [
    [-0.2, 0.02, 0.02, SHORTS], [-0.19, 0.45, 0.4, SHORTS], [-0.13, 0.8 * s.hips, 0.78, SHORTS], [0, 0.95 * s.hips, 0.95, SHORTS], [0.12, 0.93 * s.hips, 0.93, SHORTS],
    [0.14, 0.94 * s.hips, 0.95, SHIRT], [0.4, s.waist, 0.88, SHIRT], [0.62, 0.97, 1, SHIRT], [0.8, 1.04 * s.shoulders, 1.02, SHIRT], [0.93, 0.98 * s.shoulders, 0.86, SHIRT],
    [1.03, 0.72 * s.shoulders, 0.62, SHIRT], [1.09, 0.4, 0.46, SHIRT], [1.12, 0.3, 0.4, SKIN], [1.14, 0.02, 0.02, SKIN],
  ];
  tube([0, 0, 0], [0, l.trunk, 0], X, outline.map(([u, rx, rz, c]) => ({ u, rx: rx * w, rz: (rz * w) / 1.45, c })), { bone: BONE.chest, off: l.trunk });

  bone = BONE.chest;
  for (const side of [1, -1]) {
    const shoulder: V3 = [(side * l.shoulders) / 2, 0, 0];
    sphere(shoulder, s.upperArm * 1.22, SHIRT);
    // From the neck out to the shoulder, so the joint doesn't stick out of the trunk.
    limb([0, 0.02, 0], shoulder, [0, 1, 0], s.upperArm, [[0, 1.5], [0.6, 1.4], [1, 1.16]], () => SHIRT);
  }

  bone = BONE.head;
  limb([0, 0.01, 0], [0, l.neck - 0.02, 0], X, s.head * 0.52, [[0, 1.05], [1, 0.95]], () => SKIN);
  sphere([0, l.neck + s.head * 0.2, 0], s.head * 0.9, SKIN, 1.24);
  // A nose, to see which way they look.
  sphere([0, l.neck + s.head * 0.08, s.head * 0.9], s.head * 0.17, SKIN, 1.5);

  for (const [upper, fore, thigh, shin, foot, boot] of [
    [BONE.lUpperArm, BONE.lForearm, BONE.lThigh, BONE.lShin, BONE.lFoot, LEFT_BOOT],
    [BONE.rUpperArm, BONE.rForearm, BONE.rThigh, BONE.rShin, BONE.rFoot, RIGHT_BOOT],
  ] as const) {
    bone = upper;
    limb([0, 0, 0], [0, l.upperArm, 0], X, s.upperArm, UPPER_ARM, (u) => (u < 0.55 ? SHIRT : SKIN));
    bone = fore;
    limb([0, 0, 0], [0, l.forearm, 0], X, s.forearm, FOREARM, () => SKIN, 0.9);
    sphere([0, l.forearm + s.forearm * 2, 0], s.forearm * 0.95, SKIN, 2);
    bone = thigh;
    limb([0, 0, 0], [0, l.thigh, 0], X, s.thigh, THIGH, (u) => (u < 0.5 ? SHORTS : SKIN));
    bone = shin;
    limb([0, 0, 0], [0, l.shin, 0], X, s.shin, SHIN, (u) => (u < 0.14 ? SKIN : SOCK));
    // The foot: sole on the floor, widest at the ball of the foot. Here y runs to the toes and z is up.
    bone = foot;
    const long = rest[foot];
    const ankle: V3 = [0, l.heel * 0.7, l.heel * 0.75];
    limb([0, 0, 0.012], [0, long, 0.008], X, s.foot, [[0, 0.8], [0.35, 0.9], [0.75, 1.02], [1, 0.72]], () => boot, 0.74);
    limb(ankle, [0, long * 0.38, 0.015], X, s.foot * 0.84, [[0, 0.95], [1, 1]], () => boot);
  }
  const body = out.length / CORNER;

  // The ball, with dark patches where the twelve corners of an icosahedron are.
  bone = BONE.ball;
  const g = (1 + Math.sqrt(5)) / 2;
  const spots = [-1, 1].flatMap((a) => [-g, g].flatMap((b) => [unit([0, a, b]), unit([a, b, 0]), unit([b, 0, a])]));
  const rings = 28;
  const r = rig.ballR;
  const point = (i: number, k: number): V3 => {
    const t = (i / rings) * Math.PI;
    const f = (k / (rings * 2)) * 2 * Math.PI;
    return [Math.sin(t) * Math.cos(f), Math.cos(t), Math.sin(t) * Math.sin(f)];
  };
  for (let i = 0; i < rings; i++)
    for (let k = 0; k < rings * 2; k++) {
      const middle = point(i + 0.5, k + 0.5);
      const c: Rgb = spots.some((q) => q[0] * middle[0] + q[1] * middle[1] + q[2] * middle[2] > 0.93) ? [0.1, 0.12, 0.16] : [1, 1, 1];
      for (const [di, dk] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
        const n = point(i + di, k + dk);
        out.push(n[0] * r, n[1] * r, n[2] * r, ...n, ...c, bone, bone, 0, 0);
      }
    }
  return { data: new Float32Array(out), body, ball: out.length / CORNER - body };
}

/** Where a corner of the mesh ends up, as the graphics card works it out. For tests. */
export function cornerAt(rig: Rig, m: BodyMesh, i: number, out: Float32Array) {
  const d = m.data;
  const o = i * CORNER;
  const put = (b: number, off: number) => {
    rotate(rig.rot, b * 4, d[o], (d[o + 1] - off) * rig.pos[b * 4 + 3], d[o + 2], out);
    for (let k = 0; k < 3; k++) out[k] += rig.pos[b * 4 + k];
  };
  put(d[o + 9], 0);
  const [x, y, z] = out;
  put(d[o + 10], d[o + 12]);
  const w = d[o + 11];
  out[0] = x + (out[0] - x) * w;
  out[1] = y + (out[1] - y) * w;
  out[2] = z + (out[2] - z) * w;
}
