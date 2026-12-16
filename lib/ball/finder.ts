/**
 * Web only: finds the ball in the camera picture. Two methods cover for each other:
 *  - an object detector knows what a ball looks like, but is slow and misses blurred ones;
 *  - colour (learned from the detector, or from the player tapping the ball) is quick and runs on every frame.
 */
import { BallColor } from '@/lib/ball/color';
import { BallTracker, metreInPicture, type BallCandidate, type BallFix } from '@/lib/ball/tracker';
import { L, visible, type PoseFrame } from '@/lib/pose/geometry';
import { createBallDetector, type BallDetector } from '@/lib/pose/tracker';

/** Height of the small picture used for colour. A ball 3 m away is about 20 pixels wide in it. */
const SMALL = 240;
/** Input size of the detector. */
const CROP = 320;
/** Things the detector tends to call a small ball, a tennis ball or rolled socks. Trusted less than "sports ball". */
const LOOKALIKES = ['orange', 'apple'];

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
  private lastStamp = 0;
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

  update(video: HTMLVideoElement, pose: PoseFrame | null, t: number): BallFix | null {
    const aspect = video.videoWidth / video.videoHeight;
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

    const candidates: BallCandidate[] = [];
    if (this.teachAt) {
      const img = ctx.getImageData(0, 0, w, SMALL);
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
    else if (this.detector && !this.taughtSize && t - this.confirmedAt > 2000) this.tracker.reset();
    const p = this.tracker.predict(t, this.metre);
    if (p && this.color.usable) {
      // Only the part of the picture the ball can have reached.
      const spot = this.byColor(ctx, w, p.x * SMALL, p.y * SMALL, Math.max(p.reach, p.r * 3) * SMALL, p.r * SMALL);
      if (spot) candidates.push({ ...spot, r: p.r });
    } else if (!p && this.taughtSize && this.frame % 3 === 0) {
      const r = this.taughtSize * this.metre;
      const spot = this.color.find(ctx.getImageData(0, 0, w, SMALL), Math.max(2, r * SMALL));
      if (spot && spot.score > 0.6) candidates.push({ x: spot.x / SMALL, y: spot.y / SMALL, r, score: spot.score * 0.9 });
    }

    // Every frame while searching or when colour can't help, now and then to stay honest otherwise.
    const byColor = candidates.length > 0;
    const every = (byColor ? 5 : 1) * (this.detectMs > 45 ? 3 : this.detectMs > 25 ? 2 : 1);
    if (this.detector && this.frame % every === 0) {
      const found = this.detect(video, aspect, pose, p);
      for (const c of found) {
        if (byColor) {
          // Colour already places it well, and mixing two methods makes the path jump. Only use this to correct a wrong lock.
          const same = candidates.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < Math.max(o.r, c.r) * 1.2);
          if (same) {
            this.confirmedAt = t;
            this.learn(ctx, w, c, t);
          }
          else if (c.score > 0.5) candidates.push({ ...c, score: c.score + 0.3 });
          continue;
        }
        const fine = this.color.usable ? this.byColor(ctx, w, c.x * SMALL, c.y * SMALL, c.r * SMALL, c.r * SMALL) : null;
        candidates.push(fine ? { ...c, x: fine.x, y: fine.y } : c);
      }
      const fix = this.tracker.update(candidates, t, this.metre);
      const match = fix && !byColor && found.find((c) => Math.hypot(c.x - fix.x, c.y - fix.y) < c.r);
      if (match) {
        this.confirmedAt = t;
        this.learn(ctx, w, match, t);
      }
      return fix;
    }
    return this.tracker.update(candidates, t, this.metre);
  }

  private learn(ctx: CanvasRenderingContext2D, w: number, c: BallCandidate, t: number) {
    if (c.score < 0.4 || t - this.learnedAt < 150) return;
    this.learnedAt = t;
    const r = c.r * SMALL;
    const half = Math.ceil(r * 3 + 5);
    const x0 = Math.max(0, Math.round(c.x * SMALL) - half);
    const y0 = Math.max(0, Math.round(c.y * SMALL) - half);
    const img = ctx.getImageData(x0, y0, Math.max(1, Math.min(w - x0, half * 2)), Math.max(1, Math.min(SMALL - y0, half * 2)));
    this.color.learn(img, c.x * SMALL - x0, c.y * SMALL - y0, r, this.taughtSize ? 0.05 : 0.15);
  }

  /** Coordinates in small-picture pixels; the result is in picture heights. */
  private byColor(ctx: CanvasRenderingContext2D, w: number, cx: number, cy: number, reach: number, r: number): BallCandidate | null {
    const half = Math.ceil(reach + r * 2);
    const x0 = Math.max(0, Math.round(cx - half));
    const y0 = Math.max(0, Math.round(cy - half));
    const x1 = Math.min(w, Math.round(cx + half));
    const y1 = Math.min(SMALL, Math.round(cy + half));
    if (x1 - x0 < 4 || y1 - y0 < 4) return null;
    const spot = this.color.find(ctx.getImageData(x0, y0, x1 - x0, y1 - y0), Math.max(2, r), { x: cx - x0, y: cy - y0, reach });
    return spot && { x: (spot.x + x0) / SMALL, y: (spot.y + y0) / SMALL, r: r / SMALL, score: spot.score };
  }

  /** Runs the detector on one square of the picture, so a small ball isn't shrunk away. */
  private detect(video: HTMLVideoElement, aspect: number, pose: PoseFrame | null, p: { x: number; y: number; r: number; reach: number } | null): BallCandidate[] {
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
    const px = video.videoHeight;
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
