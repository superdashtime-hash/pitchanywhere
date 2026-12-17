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
  /** Only something that moved, so on its own no proof that the ball changed direction. */
  vague?: boolean;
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
const LOST_MS = 600;
/** A high ball leaves the picture and comes back down the same path. */
const OUTSIDE_MS = 2200;
/** From a tennis ball (or rolled socks) to a size 5 held a little nearer the camera than the player. */
const RADIUS_M = [0.02, 0.2];
/** Off its path a candidate has to be this convincing for its distance. */
const ENOUGH = 0.45;
/** How unevenly a free ball speeds up or slows down (spin, bumps, a wrong scale), m/s². */
const WOBBLE = 9;

export interface Expected {
  x: number;
  y: number;
  r: number;
  /** As far as it can be if something hit it since. */
  reach: number;
  /** As far as it can be if nothing did. */
  near: number;
  /** m/s */
  speed: number;
  /** Expected to be out of view. */
  outside: boolean;
}

export class BallTracker {
  private pos: { x: number; y: number; r: number } | null = null;
  private v = { x: 0, y: 0 };
  /** How unsure the place and speed are, as variances in metres: place, both together, speed. */
  private p = { xx: 0, xv: 0, vv: 0 };
  /** How far off the last guesses were, with and without gravity. A falling ball and one that rolls or is held move differently. */
  private off = { flying: 0, level: 0 };
  private seenAt = 0;
  private pending: (BallCandidate & { t: number })[] = [];
  /** Lying still, or held still. */
  still = false;
  /** Moving things off the path. Two in a row in a straight line from where the ball was: it was kicked. */
  private hints: { t: number; x: number; y: number }[] = [];
  /** Where it was measured lately. */
  private path: { t: number; x: number; y: number }[] = [];

  /** `aspect` is the picture's width over its height; without it the ball is never expected to leave the picture. */
  constructor(
    private aspect = Infinity,
    private lostMs = LOST_MS,
  ) {}

  get locked() {
    return this.pos !== null;
  }

  private move(dt: number, gravity: boolean, metre: number, floor: number) {
    const g = gravity ? GRAVITY * metre : 0;
    const { pos, v } = this;
    let y = pos!.y + v.y * dt + (g * dt * dt) / 2;
    let vy = v.y + g * dt;
    // Hidden while it lands: it comes back up, a little slower.
    const lowest = floor - pos!.r;
    if (y > lowest && pos!.y < lowest && vy > 0) {
      y = lowest - (y - lowest) * 0.6;
      vy *= -0.6;
    }
    return { x: pos!.x + v.x * dt, y, vy };
  }

  private get flying() {
    return this.off.flying <= this.off.level;
  }

  /** Expected position at time t, or null when there is nothing to follow. */
  predict(t: number, metre: number, floor = Infinity): Expected | null {
    if (!this.pos) return null;
    const dt = Math.max(0, (t - this.seenAt) / 1000);
    const { x, y } = this.move(dt, this.flying, metre, floor);
    const { r } = this.pos;
    const unsure = Math.sqrt(this.p.xx + 2 * dt * this.p.xv + dt * dt * this.p.vv + (WOBBLE * dt * dt) ** 2 / 4);
    // Far enough to include a ball that was stopped dead.
    const reach = Math.min(1.2 * metre, 2 * r + Math.max(MAX_SPEED * 0.6 * metre, Math.hypot(this.v.x, this.v.y)) * dt);
    return {
      x,
      y,
      r,
      speed: Math.hypot(this.v.x, this.v.y) / metre,
      // A touch can send it anywhere, so the search area grows as fast as a ball can travel.
      reach,
      near: Math.min(reach, 0.6 * r + 3 * unsure * metre),
      outside: y < -r || x < -r || x > this.aspect + r,
    };
  }

  update(candidates: BallCandidate[], t: number, metre: number, floor = Infinity): BallFix | null {
    const p = this.predict(t, metre, floor);
    if (p) {
      let best: BallCandidate | null = null;
      let bestCost = Infinity;
      for (const c of candidates) {
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        if (!c.certain && (d > p.reach || c.r < p.r * 0.45 || c.r > p.r * 2.2)) continue;
        // On its path it needs no explaining. Off it, something must have hit it.
        const on = d <= p.near;
        const led = !on && !c.certain && this.leadsOn(c, t);
        if (c.vague && !on && !led) continue;
        const cost = c.certain ? -1 : led ? 0.3 - c.score : (on ? (0.2 * d) / p.near : 0.35 + (0.8 * d) / p.reach) - c.score;
        if (cost < bestCost && (on || led || cost < ENOUGH)) {
          best = c;
          bestCost = cost;
        }
      }
      this.hints = best ? [] : [...this.hints.filter((h) => t - h.t < 110), ...candidates.filter((c) => Math.hypot(c.x - p.x, c.y - p.y) > p.near).map((c) => ({ t, x: c.x, y: c.y }))];
      if (best) {
        this.follow(best, p, t, metre, floor);
        return this.fix(metre);
      }
      if (t - this.seenAt > (this.overTheTop(t, metre, floor) ? OUTSIDE_MS : this.lostMs)) this.reset();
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
      this.start(metre, dt);
      this.seenAt = t;
      this.path = before && !c.certain ? [{ t: before.t, x: before.x, y: before.y }, { t, x: c.x, y: c.y }] : [{ t, x: c.x, y: c.y }];
      this.pending = [];
      return this.fix(metre);
    }
    this.pending.push(...real.map((c) => ({ ...c, t })));
    return null;
  }

  /** Whether the ball could have flown straight from where it was last seen, past an earlier hint, to here. */
  private leadsOn(c: BallCandidate, t: number): boolean {
    const from = this.pos!;
    // Stopped dead: something still arrives where it was last seen.
    if (Math.hypot(c.x - from.x, c.y - from.y) < from.r * 0.8) return true;
    return this.hints.some((h) => {
      const k = (t - this.seenAt) / (h.t - this.seenAt);
      const step = Math.hypot(h.x - from.x, h.y - from.y);
      return k > 1 && step > from.r && Math.hypot(from.x + (h.x - from.x) * k - c.x, from.y + (h.y - from.y) * k - c.y) < from.r + step * 0.35;
    });
  }

  /** After a lock or a touch the place is known but the speed is a first guess. */
  private start(metre: number, dt: number) {
    this.still = false;
    const place = (0.2 * this.pos!.r) / metre;
    const speed = dt > 0 ? Math.max(1.2, (2 * place) / dt) : 3;
    this.p = { xx: place * place, xv: 0, vv: speed * speed };
    // Something already moving up or down is probably in the air; something still is held up by the floor or a hand.
    const falls = Math.abs(this.v.y) > 0.6 * metre;
    this.off = { flying: falls ? 0 : 0.02, level: falls ? 0.02 : 0 };
  }

  private follow(c: BallCandidate, p: Expected, t: number, metre: number, floor: number) {
    const dt = (t - this.seenAt) / 1000;
    const pos = this.pos!;
    if (c.certain || dt <= 0) {
      this.v = { x: 0, y: 0 };
      this.pos = { x: c.x, y: c.y, r: c.certain ? c.r : pos.r };
      this.start(metre, 0);
    } else if (Math.hypot(c.x - p.x, c.y - p.y) > p.near) {
      // It was hit: what it did before says nothing about where it goes now.
      this.v = { x: (c.x - pos.x) / dt, y: (c.y - pos.y) / dt };
      this.pos = { x: c.x, y: c.y, r: pos.r + (c.r - pos.r) * 0.1 };
      this.start(metre, dt);
    } else {
      const fly = this.move(dt, true, metre, floor);
      const level = this.move(dt, false, metre, floor);
      const keep = 0.75;
      const was = this.flying;
      this.off = {
        flying: this.off.flying * keep + (Math.hypot(c.x - fly.x, c.y - fly.y) / metre) * (1 - keep),
        level: this.off.level * keep + (Math.hypot(c.x - level.x, c.y - level.y) / metre) * (1 - keep),
      };
      const m = was ? fly : level;
      // A standard Kalman step, the same in both directions.
      const q = (WOBBLE * dt) ** 2 * 0.5;
      const xx = this.p.xx + 2 * dt * this.p.xv + dt * dt * this.p.vv + (q * dt * dt) / 4;
      const xv = this.p.xv + dt * this.p.vv + (q * dt) / 2;
      const vv = this.p.vv + q;
      // Half out of the picture, its middle can't be measured.
      const cut = c.y < pos.r * 0.9 || c.x < pos.r * 0.9 || c.x > this.aspect - pos.r * 0.9;
      const noise = ((cut ? 1.5 : c.score < 0.4 ? 0.35 : 0.15) * pos.r) / metre;
      const s = xx + noise * noise;
      const k = { x: xx / s, v: xv / s };
      this.v = { x: this.v.x + k.v * (c.x - m.x), y: m.vy + k.v * (c.y - m.y) };
      this.p = { xx: (1 - k.x) * xx, xv: (1 - k.x) * xv, vv: vv - k.v * xv };
      // What is passed on is what was measured: smoothing would round off the corners that show a touch.
      this.pos = cut ? { x: m.x + k.x * (c.x - m.x), y: m.y + k.x * (c.y - m.y), r: pos.r } : { x: c.x, y: c.y, r: pos.r + (c.r - pos.r) * 0.15 };
    }
    this.seenAt = t;
    this.path.push({ t, x: this.pos!.x, y: this.pos!.y });
    while (t - this.path[0].t > 900) this.path.shift();
    this.still = this.resting(t, metre);
    if (this.still) {
      // Held up by something. The little it seems to move is the measuring, not the ball.
      this.v = { x: 0, y: 0 };
      this.p = { xx: this.p.xx, xv: 0, vv: 0.05 };
      this.off = { flying: 0.02, level: 0 };
    }
  }

  /** Hasn't moved for a fifth of a second. Even at the top of its flight a ball moves 4 cm in that time. */
  private resting(t: number, metre: number): boolean {
    const recent = this.path.filter((p) => t - p.t <= 230);
    if (recent.length < 4 || t - recent[0].t < 180) return false;
    const xs = recent.map((p) => p.x);
    const ys = recent.map((p) => p.y);
    return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 0.025 * metre;
  }

  /** Whether the ball went out over the top, and should still be up there or only just be back. */
  private overTheTop(t: number, metre: number, floor: number): boolean {
    for (let s = t; s > this.seenAt && s > t - 350; s -= 50) {
      const p = this.predict(s, metre, floor)!;
      if (p.y < -p.r && p.x > -0.3 && p.x < this.aspect + 0.3) return true;
    }
    return false;
  }

  /** How far apart the ends of the path over the last `ms` are, in metres. Null when it hasn't been followed that long. */
  travelled(t: number, metre: number, ms: number): number | null {
    const recent = this.path.filter((p) => t - p.t <= ms);
    if (recent.length < 4 || t - recent[0].t < ms * 0.6) return null;
    const xs = recent.map((p) => p.x);
    const ys = recent.map((p) => p.y);
    return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / metre;
  }

  /** Whether some stretch of the recent path can only be something thrown or kicked: a curve bent by gravity and nothing else. */
  ballistic(metre: number): boolean {
    const s = this.path;
    for (let to = s.length; to >= 6; to--) {
      const part = s.slice(Math.max(0, to - 9), to);
      const span = (part[part.length - 1].t - part[0].t) / 1000;
      if (span < 0.15 || span > 0.6) continue;
      const bend = fitCurve(part.map((p) => ({ t: (p.t - part[0].t) / 1000, v: p.y / metre })));
      const line = fitCurve(part.map((p) => ({ t: (p.t - part[0].t) / 1000, v: p.x / metre })));
      const way = Math.hypot(part[part.length - 1].x - part[0].x, Math.max(...part.map((p) => p.y)) - Math.min(...part.map((p) => p.y))) / metre;
      if (bend && line && way > 0.2 && bend.error < 0.02 && line.error < 0.02 && bend.a > 5.5 && bend.a < 14.5 && Math.abs(line.a) < 4.5) return true;
    }
    return false;
  }

  reset() {
    this.pos = null;
    this.v = { x: 0, y: 0 };
    this.pending = [];
    this.hints = [];
    this.path = [];
  }

  private fix(metre: number): BallFix {
    return { t: this.seenAt, ...this.pos!, metre };
  }
}

/** Best curve v = c + b·t + a·t²/2 through some points: its acceleration and the typical miss. */
export function fitCurve(pts: { t: number; v: number }[]): { a: number; b: number; c: number; error: number } | null {
  if (pts.length < 4) return null;
  const mid = pts.reduce((n, p) => n + p.t, 0) / pts.length;
  // Solved on times around the middle, which keeps the sums well behaved.
  let [s1, s2, s3, s4, v0, v1, v2] = [0, 0, 0, 0, 0, 0, 0];
  for (const p of pts) {
    const t = p.t - mid;
    s1 += t;
    s2 += t * t;
    s3 += t ** 3;
    s4 += t ** 4;
    v0 += p.v;
    v1 += p.v * t;
    v2 += p.v * t * t;
  }
  const n = pts.length;
  const det = n * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s2 * s3) + s2 * (s1 * s3 - s2 * s2);
  if (Math.abs(det) < 1e-15) return null;
  const c0 = (v0 * (s2 * s4 - s3 * s3) - s1 * (v1 * s4 - s3 * v2) + s2 * (v1 * s3 - s2 * v2)) / det;
  const c1 = (n * (v1 * s4 - v2 * s3) - v0 * (s1 * s4 - s2 * s3) + s2 * (s1 * v2 - s2 * v1)) / det;
  const c2 = (n * (s2 * v2 - s3 * v1) - s1 * (s1 * v2 - s2 * v1) + v0 * (s1 * s3 - s2 * s2)) / det;
  const error = Math.sqrt(pts.reduce((m, p) => m + (c0 + c1 * (p.t - mid) + c2 * (p.t - mid) ** 2 - p.v) ** 2, 0) / n);
  return { a: 2 * c2, b: c1 - 2 * c2 * mid, c: c0 - c1 * mid + c2 * mid * mid, error };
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
