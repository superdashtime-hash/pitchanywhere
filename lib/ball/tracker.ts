/**
 * Follows one ball from frame to frame. Positions are in picture heights (x already multiplied by the
 * picture's aspect ratio), so a circle stays a circle. `metre` is how long one metre is in those units
 * at the player's distance, which is what lets speeds and gravity be checked against real life.
 */
import { L, visible, type PoseFrame } from '@/lib/pose/geometry';
import { playerHeight } from '@/lib/pose/player';

export const GRAVITY = 9.81;

/** Somewhere the ball might be in this frame. */
export interface BallCandidate {
  x: number;
  y: number;
  r: number;
  /** 0..1 */
  score: number;
  /** The player pointed at it, so no second look is needed. */
  certain?: boolean;
}

/** Where the ball was measured to be. Guessed positions are never passed on. */
export interface BallFix {
  t: number;
  x: number;
  y: number;
  r: number;
  metre: number;
}

/** A kick much harder than this leaves the picture within a frame or two anyway. */
const MAX_SPEED = 14;
/** How long to keep looking along the ball's path before starting the search again. */
const LOST_MS = 450;
/** From a tennis ball (or rolled socks) to a size 5 held a little nearer the camera than the player. */
const RADIUS_M = [0.02, 0.2];

export class BallTracker {
  private pos: { x: number; y: number; r: number } | null = null;
  private v = { x: 0, y: 0 };
  private seenAt = 0;
  private pending: (BallCandidate & { t: number })[] = [];

  get locked() {
    return this.pos !== null;
  }

  /** Expected position at time t, or null when there is nothing to follow. */
  predict(t: number, metre: number, floor = Infinity): { x: number; y: number; r: number; reach: number; speed: number } | null {
    if (!this.pos) return null;
    const dt = Math.max(0, (t - this.seenAt) / 1000);
    // A ball at rest is held up by something, so gravity only counts for one already moving up or down.
    const g = Math.abs(this.v.y) > 0.6 * metre ? GRAVITY * metre : 0;
    let y = this.pos.y + this.v.y * dt + (g * dt * dt) / 2;
    // Hidden while it lands: it comes back up, a little slower.
    const lowest = floor - this.pos.r;
    if (y > lowest && this.pos.y < lowest) y = lowest - (y - lowest) * 0.6;
    return {
      x: this.pos.x + this.v.x * dt,
      y,
      r: this.pos.r,
      speed: Math.hypot(this.v.x, this.v.y) / metre,
      // A touch can send it anywhere, so the search area grows as fast as a ball can travel.
      reach: Math.min(1.2 * metre, 2 * this.pos.r + MAX_SPEED * metre * dt * 0.6),
    };
  }

  update(candidates: BallCandidate[], t: number, metre: number, floor?: number): BallFix | null {
    const p = this.predict(t, metre, floor);
    if (p) {
      let best: BallCandidate | null = null;
      let bestCost = Infinity;
      for (const c of candidates) {
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        if (!c.certain && (d > p.reach || c.r < p.r * 0.45 || c.r > p.r * 2.2)) continue;
        const cost = c.certain ? -1 : d / p.reach - c.score;
        if (cost < bestCost) {
          best = c;
          bestCost = cost;
        }
      }
      if (best) {
        const dt = (t - this.seenAt) / 1000;
        if (best.certain || dt <= 0) this.v = { x: 0, y: 0 };
        else {
          this.v.x += ((best.x - this.pos!.x) / dt - this.v.x) * 0.7;
          this.v.y += ((best.y - this.pos!.y) / dt - this.v.y) * 0.7;
        }
        this.pos = { x: best.x, y: best.y, r: best.certain ? best.r : this.pos!.r + (best.r - this.pos!.r) * 0.15 };
        this.seenAt = t;
        return this.fix(metre);
      }
      if (t - this.seenAt > LOST_MS) this.reset();
      return null;
    }

    // Not following anything yet. One look can be wrong (a head, a lamp), so wait for a second that agrees.
    const real = candidates.filter((c) => c.certain || (c.r / metre >= RADIUS_M[0] && c.r / metre <= RADIUS_M[1]));
    this.pending = this.pending.filter((c) => t - c.t < 350);
    for (const c of real.sort((a, b) => b.score - a.score)) {
      const before = this.pending.find((o) => o.t < t && Math.hypot(c.x - o.x, c.y - o.y) < 2 * c.r + (MAX_SPEED * metre * (t - o.t)) / 2000);
      if (!c.certain && !before) continue;
      const dt = before ? (t - before.t) / 1000 : 0;
      this.v = before && !c.certain ? { x: (c.x - before.x) / dt, y: (c.y - before.y) / dt } : { x: 0, y: 0 };
      this.pos = { x: c.x, y: c.y, r: c.r };
      this.seenAt = t;
      this.pending = [];
      return this.fix(metre);
    }
    this.pending.push(...real.map((c) => ({ ...c, t })));
    return null;
  }

  reset() {
    this.pos = null;
    this.v = { x: 0, y: 0 };
    this.pending = [];
  }

  private fix(metre: number): BallFix {
    return { t: this.seenAt, ...this.pos!, metre };
  }
}

const BONES: [number, number][] = [
  [L.lShoulder, L.lHip],
  [L.rShoulder, L.rHip],
  [L.lHip, L.lKnee],
  [L.rHip, L.rKnee],
  [L.lKnee, L.lAnkle],
  [L.rKnee, L.rAnkle],
];

/** How long one metre is in the picture (picture heights), from the player's own body. Smooth it over time. */
export function metreInPicture(pose: PoseFrame | null, aspect: number): number | null {
  if (!pose?.world) return null;
  let px = 0;
  let m = 0;
  let len = 0;
  let count = 0;
  for (const [a, b] of BONES) {
    if (!visible(pose.image[a]) || !visible(pose.image[b])) continue;
    // Both measured flat against the picture, so a leg pointing at the camera cancels out.
    px += Math.hypot((pose.image[a].x - pose.image[b].x) * aspect, pose.image[a].y - pose.image[b].y);
    m += Math.hypot(pose.world[a].x - pose.world[b].x, pose.world[a].y - pose.world[b].y);
    len += Math.hypot(pose.world[a].x - pose.world[b].x, pose.world[a].y - pose.world[b].y, pose.world[a].z - pose.world[b].z);
    count++;
  }
  if (m <= 0.5) return null;
  // The model sizes everyone as an average adult. Trunk, thigh and shin add up to 78% of a person's real height.
  const height = playerHeight();
  const size = height && count === BONES.length ? Math.max(0.6, Math.min(1.35, (2 * 0.779 * height) / len)) : 1;
  return px / (m * size);
}

/** From a tap on screen to picture coordinates (0..1), undoing the mirror and the fit. Null outside the picture. */
export function tapToPicture(tap: { x: number; y: number }, box: { w: number; h: number }, aspect: number, fit: 'cover' | 'contain'): { x: number; y: number } | null {
  const scale = (fit === 'cover' ? Math.max : Math.min)(box.w / aspect, box.h);
  const x = 0.5 - (tap.x - box.w / 2) / (aspect * scale);
  const y = 0.5 + (tap.y - box.h / 2) / scale;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}
