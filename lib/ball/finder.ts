/**
 * Web only: finds the ball in the camera picture. Two methods cover for each other:
 *  - an object detector knows what a ball looks like, but is slow and misses blurred ones;
 *  - colour (learned from the detector, or from the player tapping the ball) is quick and runs on every frame.
 */
import { BallColor, type Pixels } from '@/lib/ball/color';
import { BallTracker, metreInPicture, type BallCandidate, type BallFix } from '@/lib/ball/tracker';
import { L, visible, type PoseFrame } from '@/lib/pose/geometry';
import { createBallDetector, type BallDetector } from '@/lib/pose/tracker';

/** Height of the small picture used for colour. A ball 3 m away is about 20 pixels wide in it. */
const SMALL = 240;
/** Input size of the detector. */
const CROP = 320;
/** Things the detector tends to call a small ball, a tennis ball or rolled socks. Trusted less than "sports ball". */
const LOOKALIKES = ['orange', 'apple'];

export type Picture = HTMLVideoElement | HTMLCanvasElement;
const sizeOf = (p: Picture) => ('videoWidth' in p ? { w: p.videoWidth, h: p.videoHeight } : { w: p.width, h: p.height });

/** Where the player's head is, in picture heights. It's round and ball-sized, so a search must not settle on it. */
function headOf(pose: PoseFrame | null, aspect: number, metre: number) {
  if (!pose || !visible(pose.image[L.nose])) return null;
  return { x: pose.image[L.nose].x * aspect, y: pose.image[L.nose].y - 0.03 * metre, r: 0.16 * metre };
}

/** The player's lower foot, in picture heights. */
function floorOf(pose: PoseFrame | null, metre: number): number | undefined {
  const ys = pose ? [L.lHeel, L.rHeel, L.lFoot, L.rFoot].filter((i) => visible(pose.image[i])).map((i) => pose.image[i].y) : [];
  return ys.length ? Math.max(...ys) + 0.03 * metre : undefined;
}

export class BallFinder {
  private detector: BallDetector | null = null;
  private tracker = new BallTracker();
  private color = new BallColor();
  private small = document.createElement('canvas');
  private crop = document.createElement('canvas');
  private metre = 0.4;
  private frame = 0;
  private look = 0;
  private detectMs = 20;
  /** Looks in a row in which the detector did not see a ball where colour says it is. */
  private misses = 0;
  private lastStamp = 0;
  /** The last few pictures, to tell a moving ball from a ball-coloured background. */
  private history: { t: number; img: Pixels }[] = [];
  private learnedAt = -Infinity;
  /** When the detector last agreed that this is the ball. */
  private confirmedAt = 0;
  /** Set once the player has tapped the ball: real size, in metres. */
  private taughtSize: number | null = null;
  private teachAt: { x: number; y: number } | null = null;
  /** The detector couldn't be loaded. Tapping the ball still works. */
  failed = false;

  get ready() {
    return this.failed || this.detector !== null;
  }

  constructor() {
    this.crop.width = CROP;
    this.crop.height = CROP;
    createBallDetector().then(
      (d) => (this.detector = d),
      () => (this.failed = true),
    );
  }

  /** The player tapped the ball, at 0..1 picture coordinates. Works for socks and anything else. */
  teach(x: number, y: number) {
    this.teachAt = { x, y };
  }

  update(video: Picture, pose: PoseFrame | null, t: number): BallFix | null {
    const { w: pw, h: ph } = sizeOf(video);
    const aspect = pw / ph;
    const m = metreInPicture(pose, aspect);
    if (m && m > 0.05) this.metre += (m - this.metre) * 0.1;
    this.frame++;

    const w = Math.round(SMALL * aspect);
    if (this.small.width !== w || this.small.height !== SMALL) {
      this.small.width = w;
      this.small.height = SMALL;
    }
    const ctx = this.small.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, w, SMALL);
    const img = ctx.getImageData(0, 0, w, SMALL);
    while (this.history.length && (t - this.history[0].t > 400 || this.history[0].img.width !== w)) this.history.shift();
    const earlier = this.history.reduce<Pixels | undefined>((m, p) => (t - p.t >= 130 ? p.img : m), undefined);
    this.history.push({ t, img });

    const candidates: BallCandidate[] = [];
    if (this.teachAt) {
      const cx = this.teachAt.x * w;
      const cy = this.teachAt.y * SMALL;
      this.teachAt = null;
      const r = this.color.teach(img, cx, cy, 5);
      const spot = this.color.usable ? this.color.find(img, r, { x: cx, y: cy, reach: r * 1.5 }) : null;
      const at = spot ?? { x: cx, y: cy };
      this.taughtSize = r / SMALL / this.metre;
      this.tracker.reset();
      candidates.push({ x: at.x / SMALL, y: at.y / SMALL, r: r / SMALL, score: 1, certain: true });
    }

    // Colour can settle on a lamp or a shirt. If the detector never agrees, let go and search again.
    if (!this.tracker.locked) this.confirmedAt = t;
    else if (this.detector && !this.taughtSize && t - this.confirmedAt > 900) this.tracker.reset();
    const floor = floorOf(pose, this.metre);
    const p = this.tracker.predict(t, this.metre, floor);
    if (p && this.color.usable) {
      // Only the part of the picture the ball can have reached.
      // First look for something that moved. Failing that, a slow ball may be where it was; a fast one is hidden or blurred.
      const moved = earlier && this.byColor(img, p, Math.max(p.reach, p.r * 3), earlier);
      const spot = moved || (p.speed < 1.2 || !earlier ? this.byColor(img, p, p.r * 1.5) : null);
      if (spot) candidates.push(spot);
    } else if (!p && this.taughtSize && this.frame % 3 === 0) {
      const r = this.taughtSize * this.metre;
      const spot = this.color.find(img, Math.max(2, r * SMALL));
      if (spot && spot.score > 0.6) candidates.push({ x: spot.x / SMALL, y: spot.y / SMALL, r, score: spot.score * 0.9 });
    }

    // Every frame while searching or when colour can't help, now and then to stay honest otherwise.
    const byColor = candidates.length > 0;
    const every = (byColor ? 2 : 1) * (this.detectMs > 45 ? 3 : this.detectMs > 20 ? 2 : 1);
    if (this.detector && this.frame % every === 0) {
      // If it isn't where we think, every other look goes wider.
      const head = this.tracker.locked ? null : headOf(pose, aspect, this.metre);
      const found = this.detect(video, aspect, pose, this.misses % 2 === 0 ? p : null).filter((c) => !head || Math.hypot(c.x - head.x, c.y - head.y) > head.r);
      let agreed = false;
      for (const c of found) {
        if (byColor) {
          // Colour already places it well, and mixing two methods makes the path jump. Only use this to correct a wrong lock.
          const same = candidates.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < Math.max(o.r, c.r) * 1.2);
          if (same) {
            agreed = true;
            this.confirmedAt = t;
            this.learn(img, c, t);
          }
          else if (!this.taughtSize && c.score > 0.35 && !found.some((o) => o !== c && o.score > c.score)) {
            // The detector knows a ball when it sees one; colour only knows something similar.
            if (p && Math.hypot(c.x - p.x, c.y - p.y) > p.reach) {
              if (this.misses < 2) continue;
              this.tracker.reset();
            }
            candidates.length = 0;
            candidates.push(c);
            agreed = true;
            this.confirmedAt = t;
          }
          continue;
        }
        const fine = this.color.usable ? this.byColor(img, c, c.r) : null;
        candidates.push(fine ? { ...c, x: fine.x, y: fine.y } : c);
      }
      this.misses = agreed || !byColor ? 0 : this.misses + 1;
      const fix = this.tracker.update(candidates, t, this.metre, floor);
      const match = fix && !byColor && found.find((c) => Math.hypot(c.x - fix.x, c.y - fix.y) < c.r);
      if (match) {
        this.confirmedAt = t;
        this.learn(img, match, t);
      }
      return fix;
    }
    return this.tracker.update(candidates, t, this.metre, floor);
  }

  private learn(img: Pixels, c: BallCandidate, t: number) {
    if (c.score < 0.4 || t - this.learnedAt < 150) return;
    this.learnedAt = t;
    this.color.learn(img, c.x * SMALL, c.y * SMALL, c.r * SMALL, this.taughtSize ? 0.05 : 0.15);
  }

  /** Everything here is in picture heights. */
  private byColor(img: Pixels, at: { x: number; y: number; r: number }, reach: number, earlier?: Pixels): BallCandidate | null {
    const spot = this.color.find(img, Math.max(2, at.r * SMALL), { x: at.x * SMALL, y: at.y * SMALL, reach: reach * SMALL }, earlier);
    return spot && { x: spot.x / SMALL, y: spot.y / SMALL, r: at.r, score: spot.score };
  }

  /** Runs the detector on one square of the picture, so a small ball isn't shrunk away. */
  private detect(video: Picture, aspect: number, pose: PoseFrame | null, p: { x: number; y: number; r: number; reach: number } | null): BallCandidate[] {
    let side = Math.min(1, aspect);
    let cx = aspect / 2;
    let cy = 0.5;
    if (p) {
      side = Math.min(side, Math.max(0.35, p.r * 8, p.reach * 2));
      cx = p.x;
      cy = p.y;
    } else {
      // Searching: take turns between the feet, the hands and everything.
      const ids = [[L.lAnkle, L.rAnkle], [L.lWrist, L.rWrist], null][this.look++ % 3];
      if (ids && pose && ids.every((i) => visible(pose.image[i], 0.3))) {
        cx = ((pose.image[ids[0]].x + pose.image[ids[1]].x) / 2) * aspect;
        cy = (pose.image[ids[0]].y + pose.image[ids[1]].y) / 2;
        side = Math.min(side, 1.3 * this.metre);
      }
    }
    const x0 = Math.max(0, Math.min(aspect - side, cx - side / 2));
    const y0 = Math.max(0, Math.min(1 - side, cy - side / 2));
    const px = sizeOf(video).h;
    const ctx = this.crop.getContext('2d');
    if (!ctx) return [];
    ctx.drawImage(video, x0 * px, y0 * px, side * px, side * px, 0, 0, CROP, CROP);
    const start = performance.now();
    this.lastStamp = Math.max(this.lastStamp + 1, start);
    const { detections } = this.detector!.detectForVideo(this.crop, this.lastStamp);
    this.detectMs += (performance.now() - start - this.detectMs) * 0.1;

    const k = side / CROP;
    const out: BallCandidate[] = [];
    for (const d of detections) {
      const b = d.boundingBox;
      const c = d.categories[0];
      if (!b || !c) continue;
      const round = b.width / b.height;
      if (round < 0.5 || round > 2) continue; // Blur stretches a ball, but not this much.
      out.push({
        x: x0 + (b.originX + b.width / 2) * k,
        y: y0 + (b.originY + b.height / 2) * k,
        // Blur makes the box longer one way, so the shorter side is closer to the truth.
        r: (Math.min(b.width, b.height) * 0.75 + Math.max(b.width, b.height) * 0.25) * 0.5 * k,
        score: LOOKALIKES.includes(c.categoryName) ? c.score * 0.6 : c.score,
      });
    }
    return out;
  }
}
