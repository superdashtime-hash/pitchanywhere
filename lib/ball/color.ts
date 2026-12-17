/**
 * Learns which colours belong to the ball and which to whatever is behind it, then finds the ball by colour.
 * It runs on every frame and copes with motion blur, where the object detector is slower and often misses.
 */
export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface Spot {
  x: number;
  y: number;
  score: number;
}
/** Where the ball should be and how far it can have got, in pixels. */
export interface Near {
  x: number;
  y: number;
  reach: number;
}

const BINS = 8;
const bin = (d: Uint8ClampedArray, i: number) => (d[i] >> 5) * BINS * BINS + (d[i + 1] >> 5) * BINS + (d[i + 2] >> 5);

/** Spreads each colour a little over its neighbours, so a slightly different shade still counts. */
function soften(from: Float32Array): Float32Array {
  let now = from;
  for (const step of [1, BINS, BINS * BINS]) {
    const next = new Float32Array(now.length);
    for (let i = 0; i < now.length; i++) {
      const at = Math.floor(i / step) % BINS;
      next[i] = now[i] * 0.8 + (at > 0 ? now[i - step] * 0.1 : 0) + (at < BINS - 1 ? now[i + step] * 0.1 : 0);
    }
    now = next;
  }
  return now;
}

/**
 * The most ball-shaped spots of radius r in a map of "how much is this pixel like the ball" (0..1), best first.
 * A ball ends where it ends: something bigger (a shirt, a wall, a whole leg) is not it.
 */
export function findSpots(like: Float32Array, w: number, h: number, r: number, goal: Near | null, max = 1): Spot[] {
  const sum = new Float32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += like[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  /** Total likeness in a square, and its area. Parts outside the picture are left out. */
  const square = (cx: number, cy: number, half: number) => {
    const x0 = Math.max(0, Math.round(cx - half));
    const y0 = Math.max(0, Math.round(cy - half));
    const x1 = Math.min(w, Math.round(cx + half) + 1);
    const y1 = Math.min(h, Math.round(cy + half) + 1);
    const total = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
    return { total, area: Math.max(1, (x1 - x0) * (y1 - y0)) };
  };
  const step = r > 10 || (!goal && r > 5) ? 2 : 1;
  const found: (Spot & { value: number })[] = [];
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const d = goal ? Math.hypot(x - goal.x, y - goal.y) / goal.reach : 0;
      if (d > 1) continue;
      const inner = square(x, y, r * 0.7);
      const score = inner.total / inner.area;
      if (score < 0.4) continue;
      const outer = square(x, y, r * 1.7);
      const ring = (outer.total - inner.total) / Math.max(1, outer.area - inner.area);
      const value = score - ring - 0.15 * d;
      if (value <= 0.3) continue;
      const spot = { x, y, score: Math.min(1, score - ring * 0.5), value };
      const same = found.findIndex((s) => Math.hypot(s.x - x, s.y - y) < r * 2);
      if (same < 0) found.push(spot);
      else if (value > found[same].value) found[same] = spot;
    }
  }
  const out: Spot[] = [];
  for (const best of found.sort((a, b) => b.value - a.value)) {
    if (out.length >= max) break;
    if (out.some((s) => Math.hypot(s.x - best.x, s.y - best.y) < r * 2)) continue;
    // Centre of mass, for better than whole-pixel accuracy. Smooth positions make touches stand out.
    let cx = best.x;
    let cy = best.y;
    let n = 0;
    for (let pass = 0; pass < 2; pass++) {
      let sx = 0;
      let sy = 0;
      n = 0;
      const reach = r * 1.3;
      for (let y = Math.max(0, Math.ceil(cy - reach)); y <= Math.min(h - 1, cy + reach); y++) {
        for (let x = Math.max(0, Math.ceil(cx - reach)); x <= Math.min(w - 1, cx + reach); x++) {
          if (Math.hypot(x - cx, y - cy) > reach) continue;
          const v = like[y * w + x];
          if (v < 0.5) continue;
          sx += x * v;
          sy += y * v;
          n += v;
        }
      }
      if (n === 0) break;
      cx = sx / n;
      cy = sy / n;
    }
    if (n > 0) out.push({ x: cx, y: cy, score: best.score });
  }
  return out;
}

/** The part of a picture within reach, so nothing else needs looking at. */
function windowOf(width: number, height: number, r: number, near?: Near) {
  const span = near ? near.reach + r * 2.5 : Infinity;
  const ox = near ? Math.max(0, Math.floor(near.x - span)) : 0;
  const oy = near ? Math.max(0, Math.floor(near.y - span)) : 0;
  const w = Math.min(width, near ? Math.ceil(near.x + span) : Infinity) - ox;
  const h = Math.min(height, near ? Math.ceil(near.y + span) : Infinity) - oy;
  return { ox, oy, w, h, goal: near ? { x: near.x - ox, y: near.y - oy, reach: near.reach } : null };
}

/** Ball-sized things that moved, whatever their colour. For a ball that is only a blur, or looks like its background. */
export function findMoved(moved: Uint8Array, width: number, height: number, r: number, near?: Near, max = 1): Spot[] {
  const { ox, oy, w, h, goal } = windowOf(width, height, r, near);
  if (w < 3 || h < 3) return [];
  const like = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) like[y * w + x] = moved[(y + oy) * width + x + ox];
  return findSpots(like, w, h, r, goal, max).map((s) => ({ x: s.x + ox, y: s.y + oy, score: s.score }));
}

export class BallColor {
  private ball = new Float32Array(BINS ** 3);
  private around = new Float32Array(BINS ** 3);
  private table = new Float32Array(BINS ** 3);
  /** 0..1: how well colour alone tells the ball from its surroundings. Low for a white ball on a white wall. */
  contrast = 0;

  get usable() {
    return this.contrast > 0.35;
  }

  /** Learn from a ball at (cx, cy) with radius r, in pixels. `weight` 1 forgets everything learned before. */
  learn(img: Pixels, cx: number, cy: number, r: number, weight = 0.15) {
    const ball = new Float32Array(BINS ** 3);
    const around = new Float32Array(BINS ** 3);
    let nBall = 0;
    let nAround = 0;
    const out = Math.max(r * 3, r + 4);
    for (let y = Math.max(0, Math.floor(cy - out)); y <= Math.min(img.height - 1, cy + out); y++) {
      for (let x = Math.max(0, Math.floor(cx - out)); x <= Math.min(img.width - 1, cx + out); x++) {
        const d = Math.hypot(x - cx, y - cy);
        const b = bin(img.data, (y * img.width + x) * 4);
        if (d <= r * 0.85) {
          ball[b]++;
          nBall++;
        } else if (d >= r * 1.4 && d <= out) {
          around[b]++;
          nAround++;
        }
      }
    }
    if (nBall < 8 || nAround < 8) return;
    const w = this.contrast === 0 ? 1 : weight;
    for (let i = 0; i < ball.length; i++) {
      this.ball[i] += (ball[i] / nBall - this.ball[i]) * w;
      this.around[i] += (around[i] / nAround - this.around[i]) * w;
    }
    this.update(Array.from(ball, (v) => v / nBall), Array.from(around, (v) => v / nAround));
  }

  /** Rebuilds the lookup table, and how well it tells this ball (shares per colour) from these surroundings. */
  private update(ball: ArrayLike<number>, around: ArrayLike<number>) {
    const b = soften(this.ball);
    const a = soften(this.around);
    // Colours never seen before count as background.
    for (let i = 0; i < b.length; i++) this.table[i] = b[i] / (b[i] + a[i] + 0.004);
    let inside = 0;
    let outside = 0;
    for (let i = 0; i < b.length; i++) {
      inside += ball[i] * this.table[i];
      outside += around[i] * this.table[i];
    }
    this.contrast = Math.max(0.001, inside - outside);
  }

  /**
   * The most ball-like spot of radius r. `moved` leaves out everything that didn't move, however ball-like its
   * colours are. Leave it away for a ball that may be lying still.
   */
  find(img: Pixels, r: number, near?: Near, moved?: Uint8Array | null): Spot | null {
    return this.findAll(img, r, near, moved, 1)[0] ?? null;
  }

  findAll(img: Pixels, r: number, near?: Near, moved?: Uint8Array | null, max = 1): Spot[] {
    const { ox, oy, w, h, goal } = windowOf(img.width, img.height, r, near);
    if (w < 3 || h < 3) return [];
    const like = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y + oy) * img.width + x + ox;
        const v = this.table[bin(img.data, i * 4)];
        like[y * w + x] = moved && !moved[i] ? v * 0.2 : v;
      }
    }
    return findSpots(like, w, h, r, goal, max).map((s) => ({ x: s.x + ox, y: s.y + oy, score: s.score }));
  }

  /** 0..1: how much the spot at (cx, cy) looks like the learned ball. */
  match(img: Pixels, cx: number, cy: number, r: number): number {
    let n = 0;
    let total = 0;
    for (let y = Math.max(0, Math.ceil(cy - r * 0.8)); y <= Math.min(img.height - 1, cy + r * 0.8); y++) {
      for (let x = Math.max(0, Math.ceil(cx - r * 0.8)); x <= Math.min(img.width - 1, cx + r * 0.8); x++) {
        if (Math.hypot(x - cx, y - cy) > r * 0.8) continue;
        total += this.table[bin(img.data, (y * img.width + x) * 4)];
        n++;
      }
    }
    return n ? total / n : 0;
  }

  /** What has been learned, to keep. */
  colours(): { ball: Float32Array; around: Float32Array } {
    return { ball: this.ball.slice(), around: this.around.slice() };
  }

  /** Starts from colours learned before, such as a scan of the ball. */
  load(ball: ArrayLike<number>, around: ArrayLike<number>) {
    if (ball.length !== this.ball.length || around.length !== this.around.length) return;
    this.ball.set(ball);
    this.around.set(around);
    this.update(ball, around);
  }

  /** Learn a ball the player tapped on. Returns its radius in pixels, found by growing until the colour runs out. */
  teach(img: Pixels, cx: number, cy: number, start: number): number {
    let r = start;
    for (let i = 0; i < 3; i++) {
      this.contrast = 0;
      this.learn(img, cx, cy, r, 1);
      let grown = r;
      while (grown < img.height / 4 && this.ring(img, cx, cy, grown) > 0.5) grown += 1;
      while (grown > 3 && this.ring(img, cx, cy, grown) < 0.35) grown -= 1;
      if (Math.abs(grown - r) < 1) break;
      r = grown;
    }
    return r;
  }

  private ring(img: Pixels, cx: number, cy: number, r: number) {
    let n = 0;
    let total = 0;
    for (let a = 0; a < 24; a++) {
      const x = Math.round(cx + Math.cos((a / 12) * Math.PI) * r);
      const y = Math.round(cy + Math.sin((a / 12) * Math.PI) * r);
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      total += this.table[bin(img.data, (y * img.width + x) * 4)];
      n++;
    }
    return n ? total / n : 0;
  }
}
