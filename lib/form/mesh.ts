/**
 * Builds the 3D body for one moment: every part is a tube around a bone whose outline and thickness come from
 * the player's height, weight and build (see bodyShape). Plain numbers, so it can be tested without a screen.
 */
import { bodyShape, J, type BodyShape } from '@/lib/form/body';
import { add, cross, dot, halfway, joint, take, times, unit, type Clip, type Vec } from '@/lib/form/clip';

/** Numbers per corner: position, normal, colour, glow. */
export const STRIDE = 10;

type Rgb = [number, number, number];
const SKIN: Rgb = [0.8, 0.84, 0.9]; // A neutral mannequin, not anyone's skin.
const SHIRT: Rgb = [0.06, 0.73, 0.51];
const SHORTS: Rgb = [0.12, 0.2, 0.36];
const SOCK: Rgb = [0.93, 0.96, 0.99];
const BOOT: Rgb = [0.98, 0.55, 0.12];
const BALL: Rgb = [1, 1, 1];
const PATH: Rgb = [0.22, 0.74, 0.97];

const ROUND = 18;

export class MeshBuilder {
  data = new Float32Array(1 << 16);
  length = 0;
  private glowAt: Vec[] = [];

  reset(glow: Vec[]) {
    this.length = 0;
    this.glowAt = glow;
  }

  private corner(p: Vec, n: Vec, c: Rgb, glow: boolean) {
    if (this.length + STRIDE > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    let g = 0;
    if (glow) for (const q of this.glowAt) g = Math.max(g, Math.exp(-(((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2) / 0.013)));
    this.data.set([p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], g], this.length);
    this.length += STRIDE;
  }

  /** A closed shape around the line a–b. `outline` gives the two radii (sideways, front to back) and colour along it. */
  tube(a: Vec, b: Vec, side: Vec, rows: { u: number; rx: number; rz: number; c: Rgb }[], glow = true) {
    const axis = unit(take(b, a));
    let x = take(side, times(axis, dot(side, axis)));
    if (Math.hypot(...x) < 1e-4) x = cross(axis, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    x = unit(x);
    const z = cross(axis, x);
    const len = Math.hypot(...take(b, a));
    const rings = rows.map((r, i) => {
      const before = rows[Math.max(0, i - 1)];
      const after = rows[Math.min(rows.length - 1, i + 1)];
      const run = (after.u - before.u) * len || 1e-6;
      const slope = (after.rx + after.rz - before.rx - before.rz) / 2 / run;
      const centre = add(a, times(axis, r.u * len));
      return Array.from({ length: ROUND }, (_, k) => {
        const t = (k / ROUND) * 2 * Math.PI;
        const cs = Math.cos(t);
        const sn = Math.sin(t);
        const p = add(centre, add(times(x, cs * r.rx), times(z, sn * r.rz)));
        const flat = add(times(x, cs * r.rz), times(z, sn * r.rx));
        const n = unit(add(unit(flat), times(axis, -slope)));
        return { p, n, c: r.c };
      });
    });
    for (let i = 1; i < rings.length; i++) {
      for (let k = 0; k < ROUND; k++) {
        const q = [rings[i - 1][k], rings[i][k], rings[i][(k + 1) % ROUND], rings[i - 1][(k + 1) % ROUND]];
        for (const m of [0, 1, 2, 0, 2, 3]) this.corner(q[m].p, q[m].n, q[m].c, glow);
      }
    }
  }

  /** A limb part: rounded ends, and an outline that swells where the muscle is. */
  limb(a: Vec, b: Vec, side: Vec, r: number, shape: [u: number, k: number][], colour: (u: number) => Rgb, flat = 1) {
    const len = Math.max(0.01, Math.hypot(...take(b, a)));
    const at = (u: number) => {
      const i = Math.max(1, shape.findIndex(([x]) => x >= u));
      const [u0, k0] = shape[i - 1];
      const [u1, k1] = shape[i];
      const t = Math.max(0, Math.min(1, (u - u0) / (u1 - u0)));
      return r * (k0 + (k1 - k0) * (t * t * (3 - 2 * t)));
    };
    const rows: { u: number; rx: number; rz: number; c: Rgb }[] = [];
    const row = (u: number, rad: number) => rows.push({ u, rx: rad, rz: rad * flat, c: colour(Math.max(0, Math.min(1, u))) });
    for (const t of [90, 65, 40, 18]) row((-Math.sin((t * Math.PI) / 180) * at(0)) / len, Math.max(0.001, at(0) * Math.cos((t * Math.PI) / 180)));
    for (let i = 0; i <= 12; i++) row(i / 12, at(i / 12));
    for (const t of [18, 40, 65, 90]) row(1 + (Math.sin((t * Math.PI) / 180) * at(1)) / len, Math.max(0.001, at(1) * Math.cos((t * Math.PI) / 180)));
    this.tube(a, b, side, rows);
  }

  ball(p: Vec, r: number, c: Rgb, glow = false, stretch: Vec = [0, 1, 0], k = 1) {
    const rows = Array.from({ length: 13 }, (_, i) => {
      const t = (i / 12) * Math.PI;
      return { u: (1 - Math.cos(t)) / 2, rx: Math.max(0.0005, r * Math.sin(t)), rz: Math.max(0.0005, r * Math.sin(t)), c };
    });
    const half = times(unit(stretch), r * k);
    this.tube(take(p, half), add(p, half), [1, 0, 0.01], rows, glow);
  }
}

// Each outline is (place along the bone, share of the average radius); the averages of the squares are about 1.
const THIGH: [number, number][] = [[0, 1.12], [0.25, 1.15], [0.6, 0.98], [0.9, 0.78], [1, 0.76]];
const SHIN: [number, number][] = [[0, 0.98], [0.28, 1.28], [0.65, 0.88], [0.9, 0.66], [1, 0.68]];
const UPPER_ARM: [number, number][] = [[0, 1.12], [0.4, 1.06], [0.8, 0.88], [1, 0.84]];
const FOREARM: [number, number][] = [[0, 1.02], [0.25, 1.18], [0.7, 0.86], [1, 0.68]];

export interface Scene {
  clip: Clip;
  shape: BodyShape;
}
export const makeScene = (clip: Clip): Scene => ({ clip, shape: bodyShape(clip.body, clip.lengths) });

/** Everything at one moment. `f` may fall between two frames. */
export function drawBody(m: MeshBuilder, { clip: c, shape: s }: Scene, f: number, glow: number[], trail: number[]) {
  const f0 = Math.floor(f);
  const part = f - f0;
  const P = (j: number): Vec => {
    const a = joint(c, f0, j);
    return part ? add(a, times(take(joint(c, f0 + 1, j), a), part)) : a;
  };
  m.reset(glow.map(P));

  const hip = halfway(P(J.lHip), P(J.rHip));
  const chest = halfway(P(J.lShoulder), P(J.rShoulder));
  const up = unit(take(chest, hip));
  const hipSide = unit(take(P(J.lHip), P(J.rHip)));
  const topSide = unit(take(P(J.lShoulder), P(J.rShoulder)));
  const side = unit(add(hipSide, topSide));

  // Trunk: from just below the hips to the base of the neck.
  const w = s.trunk;
  const outline: [number, number, number, Rgb][] = [
    [-0.2, 0.02, 0.02, SHORTS], [-0.19, 0.45, 0.4, SHORTS], [-0.13, 0.8 * s.hips, 0.78, SHORTS], [0, 0.95 * s.hips, 0.95, SHORTS], [0.12, 0.93 * s.hips, 0.93, SHORTS],
    [0.14, 0.94 * s.hips, 0.95, SHIRT], [0.4, s.waist, 0.88, SHIRT], [0.62, 0.97, 1, SHIRT], [0.8, 1.04 * s.shoulders, 1.02, SHIRT], [0.93, 0.98 * s.shoulders, 0.86, SHIRT],
    [1.03, 0.72 * s.shoulders, 0.62, SHIRT], [1.09, 0.4, 0.46, SHIRT], [1.12, 0.3, 0.4, SKIN], [1.14, 0.02, 0.02, SKIN],
  ];
  m.tube(hip, chest, side, outline.map(([u, rx, rz, col]) => ({ u, rx: rx * w, rz: (rz * w) / 1.45, c: col })));

  const head = P(J.head);
  m.limb(add(chest, times(up, 0.01)), add(head, times(unit(take(head, chest)), -0.02)), side, s.head * 0.52, [[0, 1.05], [1, 0.95]], () => SKIN);
  m.ball(add(head, times(unit(take(head, chest)), s.head * 0.2)), s.head * 0.9, SKIN, true, take(head, chest), 1.24);

  for (const [sh, el, wr, hi, kn, an, he, to, out] of [
    [J.lShoulder, J.lElbow, J.lWrist, J.lHip, J.lKnee, J.lAnkle, J.lHeel, J.lToe, 1],
    [J.rShoulder, J.rElbow, J.rWrist, J.rHip, J.rKnee, J.rAnkle, J.rHeel, J.rToe, -1],
  ]) {
    const outward = times(topSide, out);
    m.ball(P(sh), s.upperArm * 1.22, SHIRT, true);
    // From the neck out to the shoulder, so the joint doesn't stick out of the trunk.
    m.limb(add(chest, times(up, 0.02)), P(sh), up, s.upperArm, [[0, 1.5], [0.6, 1.4], [1, 1.16]], () => SHIRT);
    m.limb(P(sh), P(el), outward, s.upperArm, UPPER_ARM, (u) => (u < 0.55 ? SHIRT : SKIN));
    m.limb(P(el), P(wr), outward, s.forearm, FOREARM, () => SKIN, 0.9);
    const hand = unit(take(P(wr), P(el)));
    m.ball(add(P(wr), times(hand, s.forearm * 2)), s.forearm * 0.95, SKIN, true, hand, 2);
    m.limb(P(hi), P(kn), outward, s.thigh, THIGH, (u) => (u < 0.5 ? SHORTS : SKIN));
    m.limb(P(kn), P(an), outward, s.shin, SHIN, (u) => (u < 0.14 ? SKIN : SOCK));
    // The foot: sole on the floor, widest at the ball of the foot.
    const heel = add(P(he), [0, 0.012, 0]);
    const toe = add(P(to), [0, 0.008, 0]);
    const across = cross(unit(take(toe, heel)), [0, 1, 0]);
    m.limb(heel, toe, across, s.foot, [[0, 0.8], [0.35, 0.9], [0.75, 1.02], [1, 0.72]], () => BOOT, 0.74);
    m.limb(P(an), add(heel, times(take(toe, heel), 0.38)), outward, s.foot * 0.84, [[0, 0.95], [1, 1]], () => BOOT);
  }

  // The path these joints took over the last moment.
  const back = Math.round(0.7 * c.fps);
  for (const j of trail) {
    for (let k = Math.max(1, f0 - back); k <= f0; k++) {
      const age = (f0 - k) / back;
      m.tube(joint(c, k - 1, j), joint(c, k, j), [0, 1, 0.01], [0, 1].map((u) => ({ u, rx: 0.012 * (1 - age), rz: 0.012 * (1 - age), c: PATH })), false);
    }
  }
  if (c.ball) {
    const at = (k: number): Vec => [c.ball![k * 3], c.ball![k * 3 + 1], c.ball![k * 3 + 2]];
    const a = at(f0);
    const b = f0 + 1 < c.n ? at(f0 + 1) : a;
    const p = part && !Number.isNaN(b[0]) ? add(a, times(take(b, a), part)) : a;
    if (!Number.isNaN(p[0])) m.ball(p, c.ballR, BALL);
  }
}
