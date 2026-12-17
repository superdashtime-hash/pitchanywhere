/**
 * Turns the ball's path and the player's body into touches: when, with what, and whether the ball was in the air.
 *
 * A ball in flight only speeds up downwards, at a known rate. Any other sudden change means something hit it:
 * a body part if one was there, the floor if it was down there, otherwise a wall (ignored).
 */
import { GRAVITY, type BallFix } from '@/lib/ball/tracker';
import { L, visible, type PoseFrame } from '@/lib/pose/geometry';

export const AREAS = ['head', 'shoulder', 'chest', 'thigh', 'knee', 'shin', 'foot'] as const;
export type Area = (typeof AREAS)[number];
export type Side = 'left' | 'right';
export type Surface = 'top' | 'inside' | 'outside' | 'sole';

export interface Touch {
  t: number;
  area: Area;
  /** Missing for head and chest. */
  side?: Side;
  /** Which part of the foot, as well as one camera can tell. */
  surface?: Surface;
  /** The ball was off the floor, or was kicked up off it. */
  aerial: boolean;
}

/** Totals for a set, drill or session. Plain numbers only, so it can be saved and synced as it is. */
export interface BallStats {
  touches: number;
  aerial: number;
  left: number;
  right: number;
  /** Most touches in a row without the ball hitting the floor or a hand. */
  bestStreak: number;
  /** The same with one foot only. */
  bestOneFoot: number;
  /** Highest the ball went, in metres above the floor (estimated). */
  peak: number;
  /** How long the ball was in view. */
  seenMs: number;
  /** Touches per place, e.g. { "left foot top": 4, "head": 1 }. */
  places: Record<string, number>;
}

export const NO_TOUCHES: BallStats = { touches: 0, aerial: 0, left: 0, right: 0, bestStreak: 0, bestOneFoot: 0, peak: 0, seenMs: 0, places: {} };

export function addStats(all: (BallStats | undefined)[]): BallStats {
  const out: BallStats = { ...NO_TOUCHES, places: {} };
  for (const s of all) {
    if (!s) continue;
    for (const k of ['touches', 'aerial', 'left', 'right', 'seenMs'] as const) out[k] += s[k];
    for (const k of ['bestStreak', 'bestOneFoot', 'peak'] as const) out[k] = Math.max(out[k], s[k]);
    for (const [place, n] of Object.entries(s.places)) out.places[place] = (out.places[place] ?? 0) + n;
  }
  return out;
}

export const placeOf = (x: Pick<Touch, 'area' | 'side' | 'surface'>) => [x.side, x.area, x.surface].filter(Boolean).join(' ');

/** "left foot inside" → "Left foot, inside". */
export function placeText(place: string): string {
  const text = place.replace(/foot (\w+)$/, 'foot, $1');
  return text[0].toUpperCase() + text.slice(1);
}

/** Touches per area and side for the body map, e.g. { "left foot": 7, head: 1 }. */
export function areaCounts(stats: BallStats): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [place, n] of Object.entries(stats.places)) {
    const key = place.replace(/ (top|inside|outside|sole)$/, '');
    out[key] = (out[key] ?? 0) + n;
  }
  return out;
}

interface Point {
  x: number;
  y: number;
}
interface Part {
  area: Area | 'hand';
  side?: Side;
  a: Point;
  b: Point;
  /** Thickness, metres. */
  rad: number;
}
interface Sample extends Point {
  t: number;
  r: number;
  midX: number | null;
  floor: number | null;
}

/** Sudden change of speed (m/s) that counts as being hit, in the air and along the floor. */
const HIT_AIR = 1.6;
const HIT_FLOOR = 0.9;
/** Two touches can't be closer together than this. */
const GAP_MS = 130;
/** A path is judged by this much of the ball's flight on either side. */
const SIDE_MS = 135;
/** Hidden for longer than this, and too much can have happened to say anything about it. */
const HIDDEN_MS = 450;
/** A single position this far (metres) off both the path before and the path after is a mistake of the tracking. */
const STRAY = 0.13;
/** Two paths have to fit this many times better than one. */
const WHOLE = 1.8;
/** The ball must be this close to a body part (metres) to have been touched by it. */
const REACH = 0.16;

/** Body parts in metres, in the same frame as the ball. */
function bodyParts(pose: PoseFrame, aspect: number, metre: number): Part[] {
  const im = pose.image;
  const at = (i: number): Point => ({ x: (im[i].x * aspect) / metre, y: im[i].y / metre });
  const ok = (...ids: number[]) => ids.every((i) => visible(im[i], 0.4));
  const mix = (p: Point, q: Point, k: number): Point => ({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
  const parts: Part[] = [];
  if (ok(L.nose)) parts.push({ area: 'head', a: at(L.nose), b: { x: at(L.nose).x, y: at(L.nose).y - 0.12 }, rad: 0.1 });
  if (ok(L.lShoulder, L.rShoulder, L.lHip, L.rHip)) {
    const top = mix(at(L.lShoulder), at(L.rShoulder), 0.5);
    const hip = mix(at(L.lHip), at(L.rHip), 0.5);
    parts.push({ area: 'chest', a: mix(top, hip, 0.15), b: mix(top, hip, 0.65), rad: 0.14 });
  }
  for (const s of [
    { side: 'left', sh: L.lShoulder, hip: L.lHip, knee: L.lKnee, ankle: L.lAnkle, heel: L.lHeel, toe: L.lFoot, wrist: L.lWrist, hand: 19 },
    { side: 'right', sh: L.rShoulder, hip: L.rHip, knee: L.rKnee, ankle: L.rAnkle, heel: L.rHeel, toe: L.rFoot, wrist: L.rWrist, hand: 20 },
  ] as const) {
    const { side } = s;
    if (ok(s.sh)) parts.push({ area: 'shoulder', side, a: at(s.sh), b: at(s.sh), rad: 0.07 });
    if (ok(s.hip, s.knee)) parts.push({ area: 'thigh', side, a: mix(at(s.hip), at(s.knee), 0.25), b: mix(at(s.hip), at(s.knee), 0.85), rad: 0.08 });
    if (ok(s.knee)) parts.push({ area: 'knee', side, a: at(s.knee), b: at(s.knee), rad: 0.06 });
    if (ok(s.knee, s.ankle)) parts.push({ area: 'shin', side, a: mix(at(s.knee), at(s.ankle), 0.25), b: mix(at(s.knee), at(s.ankle), 0.8), rad: 0.05 });
    if (ok(s.ankle, s.toe)) parts.push({ area: 'foot', side, a: at(s.ankle), b: at(s.toe), rad: 0.04 });
    if (ok(s.heel, s.toe)) parts.push({ area: 'foot', side, a: at(s.heel), b: at(s.toe), rad: 0.04 });
    if (ok(s.wrist)) parts.push({ area: 'hand', side, a: at(s.wrist), b: at(visible(im[s.hand], 0.4) ? s.hand : s.wrist), rad: 0.06 });
  }
  return parts;
}

function nearest(p: Point, part: Part): Point {
  const dx = part.b.x - part.a.x;
  const dy = part.b.y - part.a.y;
  const len = dx * dx + dy * dy;
  const k = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - part.a.x) * dx + (p.y - part.a.y) * dy) / len));
  return { x: part.a.x + dx * k, y: part.a.y + dy * k };
}

interface Path {
  at: (t: number) => { x: number; y: number; vx: number; vy: number };
  /** Typical distance between the samples and the path, metres. */
  error: number;
}

/** Best path through some samples when nothing hits the ball: straight, bent by gravity `g`. */
function pathThrough(s: Sample[], g: number): Path {
  const n = s.length;
  const mt = s.reduce((a, p) => a + p.t, 0) / n;
  // Without the fall, what is left is a straight line.
  const fall = (t: number) => (g * ((t - mt) / 1000) ** 2) / 2;
  const mx = s.reduce((a, p) => a + p.x, 0) / n;
  const my = s.reduce((a, p) => a + p.y - fall(p.t), 0) / n;
  let tt = 0;
  let tx = 0;
  let ty = 0;
  for (const p of s) {
    const dt = (p.t - mt) / 1000;
    tt += dt * dt;
    tx += dt * (p.x - mx);
    ty += dt * (p.y - fall(p.t) - my);
  }
  const vx = tt ? tx / tt : 0;
  const vy = tt ? ty / tt : 0;
  const at = (t: number) => {
    const dt = (t - mt) / 1000;
    return { x: mx + vx * dt, y: my + vy * dt + fall(t), vx, vy: vy + g * dt };
  };
  return { at, error: Math.sqrt(s.reduce((m, p) => m + (at(p.t).x - p.x) ** 2 + (at(p.t).y - p.y) ** 2, 0) / n) };
}

/** When and where the ball was hit, and its speed (m/s) just before and after. */
interface Contact extends Point {
  t: number;
  before: Point;
  after: Point;
  /** How sudden the change of speed is. 1 and more counts as being hit. */
  size: number;
  /** How badly the two paths fit the samples and each other, metres. */
  error: number;
  near: Sample;
}

export class TouchDetector {
  readonly stats: BallStats = { ...NO_TOUCHES, places: {} };
  last: Touch | null = null;
  /** Touches since the ball was last on the floor or in a hand. */
  streak = 0;
  private oneFoot: { side: Side | null; n: number } = { side: null, n: 0 };
  private samples: Sample[] = [];
  /** Everything up to here has been judged. */
  private doneTo = -Infinity;
  private lastHitAt = -Infinity;
  /** Kept apart from the ball, which is often hidden at the very moment it is touched. */
  private bodies: { t: number; parts: Part[] }[] = [];
  private feet: { t: number; y: number }[] = [];
  private lowSince: number | null = null;
  private nearTop = false;
  private metre = 0;

  constructor(private aspect: number) {}

  /** Call on every frame. Returns the touches found, which are about a fifth of a second old by then. */
  update(ball: BallFix | null, pose: PoseFrame | null, t: number): Touch[] {
    const prev = this.samples[this.samples.length - 1];
    const metreNow = ball?.metre ?? this.metre;
    if (pose && metreNow) {
      this.bodies.push({ t: ball?.t ?? t, parts: bodyParts(pose, this.aspect, metreNow) });
      while (t - this.bodies[0].t > 900) this.bodies.shift();
    }
    if (!ball) {
      // A high ball may leave the top of the picture and come back, so wait a little longer for that one.
      const wait = this.nearTop ? 1600 : 1100;
      if (prev && t - prev.t > wait) this.endStreak();
      return this.settle(t);
    }
    if (prev && ball.t <= prev.t) return this.settle(t);
    this.nearTop = ball.y < 0.2;
    const { metre } = ball;
    this.metre = metre;
    const floor = this.floorAt(pose, ball.t, metre);
    const hips = pose && visible(pose.image[L.lHip]) && visible(pose.image[L.rHip]) ? (((pose.image[L.lHip].x + pose.image[L.rHip].x) / 2) * this.aspect) / metre : null;
    const s: Sample = { t: ball.t, x: ball.x / metre, y: ball.y / metre, r: ball.r / metre, midX: hips, floor };
    this.samples.push(s);
    while (this.samples.length && ball.t - this.samples[0].t > 900) this.samples.shift();
    if (prev && ball.t - prev.t > 1100) this.endStreak(); // Paused, or out of the picture.
    if (prev) this.stats.seenMs += Math.min(200, ball.t - prev.t);

    if (this.held(ball.t)) this.endStreak();
    const height = this.height(s);
    if (height !== null) {
      if (this.streak > 0) this.stats.peak = Math.max(this.stats.peak, Math.round(height * 10) / 10);
      // Rolling or lying on the floor: the juggle is over even if no bounce was seen.
      if (height < 0.07) {
        this.lowSince ??= ball.t;
        if (ball.t - this.lowSince > 250) this.endStreak();
      } else this.lowSince = null;
    }
    return this.settle(t);
  }

  /** Even at the top of its flight a free ball drops 11 cm in 0.3 s, so one that hangs still is in someone's hands. */
  private held(t: number): boolean {
    // Little taps a few centimetres high aren't holding it.
    if (t - this.lastHitAt < 550) return false;
    const recent = this.samples.filter((p) => t - p.t <= 320);
    if (recent.length < 5 || t - recent[0].t < 280) return false;
    const ys = recent.map((p) => p.y);
    return Math.max(...ys) - Math.min(...ys) < 0.06;
  }

  /** Gap between the bottom of the ball and the floor, in metres. */
  private height(s: Sample): number | null {
    return s.floor === null ? null : Math.max(0, s.floor - (s.y + s.r));
  }

  /** The floor is where the lower foot has been lately; a raised foot doesn't move it. */
  private floorAt(pose: PoseFrame | null, t: number, metre: number): number | null {
    if (pose) {
      const ys = [L.lHeel, L.rHeel, L.lFoot, L.rFoot].filter((i) => visible(pose.image[i], 0.4)).map((i) => pose.image[i].y / metre);
      if (ys.length) this.feet.push({ t, y: Math.max(...ys) + 0.03 });
    }
    while (this.feet.length && t - this.feet[0].t > 1500) this.feet.shift();
    if (!this.feet.length) return null;
    const sorted = this.feet.map((f) => f.y).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length * 0.8)];
  }

  private settle(now: number): Touch[] {
    this.dropStrays();
    const s = this.samples;
    const found: Touch[] = [];
    let k = 1;
    while (k < s.length) {
      if (s[k].t <= this.doneTo || s[k - 1].t <= this.lastHitAt) {
        k++;
        continue;
      }
      if (!this.ready(k, now)) break;
      const first = this.contact(k);
      if (!first || first.size < 1) {
        this.doneTo = s[k].t;
        k++;
        continue;
      }
      // The places next to the real one look like a bend too. The real one is where both sides fit best.
      let best = first;
      let last = k;
      let waiting = false;
      for (let j = k + 1; j < s.length && (s[j - 1].t - s[k - 1].t <= 110 || (j <= k + 2 && s[j - 1].t - s[k - 1].t <= 260)); j++) {
        if (!this.ready(j, now)) {
          waiting = true;
          break;
        }
        const c = this.contact(j);
        if (c && c.size >= 1 && c.error < best.error) {
          best = c;
          last = j;
        }
      }
      if (waiting) break;
      this.doneTo = s[last].t;
      k = last + 1;
      // Both ends of a gap in the tracking can point at the same touch.
      if (best.t - this.lastHitAt < GAP_MS) continue;
      this.lastHitAt = best.t;
      const touch = this.explain(best);
      if (touch) found.push(touch);
    }
    return found;
  }

  /** Whether enough is known of what the ball did from sample k on. */
  private ready(k: number, now: number): boolean {
    const s = this.samples;
    return s[s.length - 1].t - s[k].t >= 95 || now - s[k].t > 260;
  }

  /** Takes out single positions that fit neither the path before them nor the one after. Those are never the ball. */
  private dropStrays() {
    const s = this.samples;
    for (let i = Math.max(2, s.length - 4); i < s.length - 2; i++) {
      if (s[i].t <= this.doneTo || s[i + 2].t - s[i - 2].t > 320) continue;
      const off = (side: Sample[]) => {
        const p = pathThrough(side, side.every((q) => (this.height(q) ?? 1) < 0.06) ? 0 : GRAVITY).at(s[i].t);
        return Math.hypot(p.x - s[i].x, p.y - s[i].y);
      };
      if (off([s[i - 2], s[i - 1]]) > STRAY && off([s[i + 1], s[i + 2]]) > STRAY) s.splice(i--, 1);
    }
  }

  /** What happened between sample k - 1 and sample k, going by the path before and the path after: they meet where the ball was hit. */
  private contact(k: number): Contact | null {
    const s = this.samples;
    const from = s[k - 1].t;
    const to = s[k].t;
    if (to - from > HIDDEN_MS) return null;
    // Nothing from before the last touch: that was another path.
    const a = s.slice(0, k).filter((p) => from - p.t <= SIDE_MS && p.t > this.lastHitAt);
    const b = s.slice(k).filter((p) => p.t - to <= SIDE_MS);
    if (a.length < 2 || b.length < 2) return null;
    const low = (x: Sample[]) => x.every((p) => (this.height(p) ?? 1) < 0.06);
    const rolling = low(a) && low(b);
    const g = rolling ? 0 : GRAVITY;
    const before = pathThrough(a, g);
    const after = pathThrough(b, g);
    // If one path without a hit explains it all nearly as well, there was none: flying, rolling or in someone's hands.
    const all = [...a, ...b];
    const loose = Math.sqrt((before.error ** 2 * a.length + after.error ** 2 * b.length) / Math.max(1, all.length - 4));
    const whole = Math.min(...[0, GRAVITY].map((pull) => pathThrough(all, pull).error)) * Math.sqrt(all.length / (all.length - 2));
    if (whole < Math.max(0.012, loose * WHOLE)) return null;
    // Two points always fit perfectly, which proves nothing.
    const thin = (a.length < 3 ? 0.03 : 0) + (b.length < 3 ? 0.03 : 0);
    let best: Contact | null = null;
    const steps = Math.max(10, Math.round((to - from) / 8));
    for (let i = 0; i <= steps; i++) {
      const t = from + ((to - from) * i) / steps;
      const p = before.at(t);
      const q = after.at(t);
      const error = before.error + after.error + thin + Math.hypot(p.x - q.x, p.y - q.y);
      if (best && error >= best.error) continue;
      best = {
        t,
        x: (p.x + q.x) / 2,
        y: (p.y + q.y) / 2,
        before: { x: p.vx, y: p.vy },
        after: { x: q.vx, y: q.vy },
        size: Math.hypot(q.vx - p.vx, q.vy - p.vy) / (rolling ? HIT_FLOOR : HIT_AIR),
        error,
        near: t - from < to - t ? s[k - 1] : s[k],
      };
    }
    return best;
  }

  private explain(hit: Contact): Touch | null {
    const { before, after, near } = hit;
    const at: Sample = { ...near, t: hit.t, x: hit.x, y: hit.y };
    const push = { x: after.x - before.x, y: after.y - before.y };
    const force = Math.hypot(push.x, push.y) || 1;

    const low = (this.height(at) ?? 1) < 0.06;
    let best: { part: Part; cost: number; point: Point } | null = null;
    const body = this.bodies.reduce<(typeof this.bodies)[number] | null>((m, p) => (!m || Math.abs(p.t - at.t) < Math.abs(m.t - at.t) ? p : m), null);
    for (const part of body && Math.abs(body.t - at.t) < 250 ? body.parts : []) {
      const point = nearest(at, part);
      const d = Math.hypot(at.x - point.x, at.y - point.y);
      const gap = d - part.rad - at.r;
      if (gap > REACH) continue;
      // The ball leaves the way it was pushed, so the part should be on the other side of it.
      const along = d > 0.04 ? ((at.x - point.x) * push.x + (at.y - point.y) * push.y) / (d * force) : 0;
      // Along the floor it is the foot, even where the shin is just as near.
      const unlikely = low && part.area !== 'foot' && part.area !== 'hand' ? 0.06 : 0;
      const cost = (gap > 0 ? gap : -0.3 * gap) + 0.07 * (1 - along) + unlikely;
      if (!best || cost < best.cost) best = { part, cost, point };
    }

    const height = this.height(at);
    const onFloor = height !== null && height < 0.1;
    const fell = before.y > 0.5;
    // Off the floor a ball comes back at 80% of its speed at most, and keeps going sideways. Faster than that was a kick,
    // and stopping it dead takes a foot.
    const bounce = onFloor && fell && after.y <= 0.3 && -after.y < before.y * 0.86 && Math.abs(push.x) < 1.2 && (!best || -after.y > before.y * 0.3);
    if (bounce) {
      this.endStreak();
      return null;
    }
    if (!best) {
      if (onFloor && fell) this.endStreak();
      return null;
    }
    // The ball often flies past a hand. Only holding it ends the streak (see held).
    if (best.part.area === 'hand') return null;

    const { area, side } = best.part;
    const aerial = (height ?? 1) > 0.1 || after.y < -1.5;
    const touch: Touch = { t: at.t, area, aerial };
    if (side) touch.side = side;
    if (area === 'foot') touch.surface = this.surface(at, best.point);
    this.count(touch);
    return touch;
  }

  private surface(ball: Sample, foot: Point): Surface {
    const dx = ball.x - foot.x;
    const dy = ball.y - foot.y;
    if (dy > Math.max(0.04, Math.abs(dx))) return 'sole';
    if (Math.abs(dx) > Math.abs(dy) * 0.9 && ball.midX !== null) return dx * (ball.midX - foot.x) > 0 ? 'inside' : 'outside';
    return 'top';
  }

  private count(x: Touch) {
    const st = this.stats;
    this.last = x;
    st.touches++;
    if (x.side) st[x.side]++;
    const place = placeOf(x);
    st.places[place] = (st.places[place] ?? 0) + 1;
    if (!x.aerial) return this.endStreak();
    st.aerial++;
    this.streak++;
    st.bestStreak = Math.max(st.bestStreak, this.streak);
    const foot = x.area === 'foot' ? (x.side ?? null) : null;
    this.oneFoot = foot && foot === this.oneFoot.side ? { side: foot, n: this.oneFoot.n + 1 } : { side: foot, n: foot ? 1 : 0 };
    st.bestOneFoot = Math.max(st.bestOneFoot, this.oneFoot.n);
  }

  private endStreak() {
    this.streak = 0;
    this.oneFoot = { side: null, n: 0 };
  }
}
