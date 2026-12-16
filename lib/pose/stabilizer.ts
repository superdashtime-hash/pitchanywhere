/**
 * Cleans up raw pose landmarks before anything is measured or drawn.
 *
 * The pose model has three weak spots in soccer drills, each handled here:
 *  - Legs (or arms) crossing: it can mix up left and right for a few frames → matched back to
 *    where each limb was heading.
 *  - One leg hiding the other: the hidden joint drops out → carried on along its path briefly.
 *  - Fast feet: plain smoothing lags behind and flattens quick taps → a One Euro filter, which
 *    smooths hard when still and barely at all when moving fast.
 */
import { dist2, L, type Landmark, type PoseFrame } from '@/lib/pose/geometry';

/** How long a hidden joint is carried on before we admit it is lost. */
const HIDDEN_MS = 350;
/** How long the last pose is kept when the model loses the player completely. */
const LOST_MS = 250;
/** A left/right mix-up lasting longer than this is taken as real (e.g. the player turned round). */
const SWAP_MS = 500;
const MIN_VISIBILITY = 0.5;

/** Left/right landmark pairs. The first two joints of each limb decide whether it was swapped. */
const LIMBS: [number, number][][] = [
  [[L.lAnkle, L.rAnkle], [L.lKnee, L.rKnee], [L.lHeel, L.rHeel], [L.lFoot, L.rFoot]],
  [[L.lWrist, L.rWrist], [L.lElbow, L.rElbow], [17, 18], [19, 20], [21, 22]],
];

const AXES = ['x', 'y', 'z'] as const;

interface Track {
  p: { x: number; y: number; z: number };
  v: { x: number; y: number; z: number };
}

const alpha = (cutoffHz: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cutoffHz * dt));

/** One Euro filter settings: how much to smooth at rest, and how quickly that fades with speed. */
const IMAGE = { min: 2, beta: 40 };
const WORLD = { min: 2, beta: 10 };

function newTrack(l: Landmark): Track {
  return { p: { x: l.x, y: l.y, z: l.z }, v: { x: 0, y: 0, z: 0 } };
}

function follow(tr: Track, l: Landmark, dt: number, cfg: { min: number; beta: number }) {
  for (const k of AXES) {
    const dv = (l[k] - tr.p[k]) / dt;
    tr.v[k] += (dv - tr.v[k]) * alpha(6, dt);
    tr.p[k] += (l[k] - tr.p[k]) * alpha(cfg.min + cfg.beta * Math.abs(tr.v[k]), dt);
  }
}

function coast(tr: Track, dt: number) {
  for (const k of AXES) {
    tr.p[k] += tr.v[k] * dt;
    tr.v[k] *= 0.8;
  }
}

export class PoseStabilizer {
  private img: Track[] = [];
  private wld: Track[] = [];
  private seenAt: number[] = [];
  private jumped: boolean[] = [];
  private swappedSince: (number | undefined)[] = [];
  private out: PoseFrame | null = null;
  private lastT = 0;

  constructor(private aspect = 1) {}

  update(frame: PoseFrame | null, t: number): PoseFrame | null {
    if (!frame) {
      if (this.out && t - this.lastT > LOST_MS) this.out = null;
      return this.out;
    }
    const dt = (t - this.lastT) / 1000;
    if (!this.out || dt <= 0 || dt > 0.5) return this.reset(frame, t);
    this.lastT = t;

    const image = [...frame.image];
    const world = frame.world && this.wld.length ? [...frame.world] : undefined;
    const shoulders = Math.max(0.02, dist2(this.point(L.lShoulder, 0), this.point(L.rShoulder, 0), this.aspect));
    LIMBS.forEach((limb, i) => this.unswap(i, limb, image, world, shoulders, t, dt));

    const visibility = image.map((l, i) => {
      const sure = (l.visibility ?? 1) >= MIN_VISIBILITY;
      const recent = t - this.seenAt[i] <= HIDDEN_MS;
      // A joint that leaps across the body for one frame is a misread; believe it if it stays there.
      const leap = recent && sure && !this.jumped[i] && dist2(l, this.point(i, dt), this.aspect) > 1.2 * shoulders * Math.max(1, dt / 0.033);
      this.jumped[i] = leap;
      if (recent && (!sure || leap)) {
        coast(this.img[i], dt);
        if (world) coast(this.wld[i], dt);
        return Math.max(MIN_VISIBILITY, l.visibility ?? 1);
      }
      if (!recent) {
        this.img[i] = newTrack(l);
        if (world) this.wld[i] = newTrack(world[i]);
      } else {
        follow(this.img[i], l, dt, IMAGE);
        if (world) follow(this.wld[i], world[i], dt, WORLD);
      }
      if (sure) this.seenAt[i] = t;
      return l.visibility;
    });

    this.out = {
      image: this.img.map((tr, i) => ({ ...tr.p, visibility: visibility[i] })),
      world: world ? this.wld.map((tr, i) => ({ ...tr.p, visibility: visibility[i] })) : undefined,
    };
    return this.out;
  }

  private reset(frame: PoseFrame, t: number): PoseFrame {
    this.lastT = t;
    this.img = frame.image.map(newTrack);
    this.wld = (frame.world ?? []).map(newTrack);
    this.seenAt = frame.image.map((l) => ((l.visibility ?? 1) >= MIN_VISIBILITY ? t : -Infinity));
    this.jumped = frame.image.map(() => false);
    this.swappedSince = [];
    this.out = frame;
    return frame;
  }

  /** Where a joint should be `dt` seconds after the last frame. */
  private point(i: number, dt: number): Landmark {
    const { p, v } = this.img[i];
    return { x: p.x + v.x * dt, y: p.y + v.y * dt, z: p.z + v.z * dt };
  }

  private unswap(limbIdx: number, limb: [number, number][], image: Landmark[], world: Landmark[] | undefined, shoulders: number, t: number, dt: number) {
    let keep = 0;
    let swap = 0;
    for (const [l, r] of limb.slice(0, 2)) {
      if (t - this.seenAt[l] > HIDDEN_MS || t - this.seenAt[r] > HIDDEN_MS) return;
      const pl = this.point(l, dt);
      const pr = this.point(r, dt);
      keep += dist2(image[l], pl, this.aspect) + dist2(image[r], pr, this.aspect);
      swap += dist2(image[r], pl, this.aspect) + dist2(image[l], pr, this.aspect);
    }
    if (!(keep > 0.5 * shoulders && swap < 0.5 * keep)) {
      this.swappedSince[limbIdx] = undefined;
      return;
    }
    const since = (this.swappedSince[limbIdx] ??= t);
    if (t - since > SWAP_MS) {
      this.swappedSince[limbIdx] = undefined;
      for (const i of limb.flat()) {
        this.img[i] = newTrack(image[i]);
        if (world) this.wld[i] = newTrack(world[i]);
      }
      return;
    }
    for (const [l, r] of limb) {
      [image[l], image[r]] = [image[r], image[l]];
      if (world) [world[l], world[r]] = [world[r], world[l]];
    }
  }
}
