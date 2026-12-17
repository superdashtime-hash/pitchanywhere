/**
 * Turns the ball's positions in a recording into the path it really took. Between two touches a ball either flies,
 * bent only by gravity, or rolls along the floor. So the positions are split into such pieces, each piece is fitted
 * with its own curve, and the curve fills the pictures where the ball couldn't be seen. Misreads don't fit any curve
 * and are left out.
 *
 * Depth: a ball flying freely keeps the same speed towards the camera, so between the two touches that start and end a
 * flight its distance changes evenly. At each touch it is as far away as whatever touched it.
 *
 * Space: metres, y up from the floor, x to the right of the picture, z towards the camera.
 */

export interface BallSample {
  /** Milliseconds. */
  t: number;
  x: number;
  y: number;
}

export interface Piece {
  from: number;
  to: number;
  /** Flying freely, or on the floor. */
  kind: 'air' | 'floor';
  /** Position in the picture's plane at time t (ms). */
  at: (t: number) => [number, number];
  /** How far gravity seemed to pull, as a share of real gravity. Further away than the player looks weaker. */
  pull: number;
  samples: number;
}

const G = 9.81;
/** Typical error of one position, metres. */
const TOL = 0.035;
/** Longer than this without a sighting and a new piece starts, as anything may have happened. */
const MAX_GAP = 650;

type Fit = { at: (t: number) => [number, number]; error: number; worst: number; kind: 'air' | 'floor'; pull: number };

/** Least squares for v ≈ a + b·s + c·s². `c` given = fixed. */
function poly(s: number[], v: number[], degree: 1 | 2): number[] {
  const n = s.length;
  if (degree === 1 || n < 4) {
    const ms = s.reduce((a, x) => a + x, 0) / n;
    const mv = v.reduce((a, x) => a + x, 0) / n;
    let ss = 0;
    let sv = 0;
    for (let i = 0; i < n; i++) {
      ss += (s[i] - ms) ** 2;
      sv += (s[i] - ms) * (v[i] - mv);
    }
    const b = ss > 1e-12 ? sv / ss : 0;
    return [mv - b * ms, b, 0];
  }
  // Normal equations for a quadratic.
  const S = [0, 0, 0, 0, 0];
  const T = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    let p = 1;
    for (let k = 0; k < 5; k++) {
      S[k] += p;
      if (k < 3) T[k] += p * v[i];
      p *= s[i];
    }
  }
  const m = [
    [S[0], S[1], S[2], T[0]],
    [S[1], S[2], S[3], T[1]],
    [S[2], S[3], S[4], T[2]],
  ];
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    if (Math.abs(m[c][c]) < 1e-12) return poly(s, v, 1);
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const k = m[r][c] / m[c][c];
      for (let x = c; x < 4; x++) m[r][x] -= k * m[c][x];
    }
  }
  return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
}

/** The best curve through these, if any fits. */
function fit(s: BallSample[], radius: number): Fit | null {
  const t0 = s[0].t;
  const sec = s.map((p) => (p.t - t0) / 1000);
  const span = sec[sec.length - 1];
  const judge = (at: (t: number) => [number, number], kind: Fit['kind'], pull: number): Fit => {
    let sum = 0;
    let worst = 0;
    for (const p of s) {
      const [x, y] = at(p.t);
      const d = Math.hypot(x - p.x, y - p.y);
      sum += d * d;
      worst = Math.max(worst, d);
    }
    return { at, error: Math.sqrt(sum / s.length), worst, kind, pull };
  };
  const out: Fit[] = [];

  // Flying: sideways at an even speed, up and down under gravity. How strong gravity looks depends on how far away the
  // ball is compared with the player, so it is left free within what's possible.
  const [xa, xb] = poly(sec, s.map((p) => p.x), 1);
  const air = (c: number) => {
    const [ya, yb] = poly(sec, s.map((p, i) => p.y + c * sec[i] ** 2), 1);
    return judge((t) => {
      const u = (t - t0) / 1000;
      return [xa + xb * u, ya + yb * u - c * u * u];
    }, 'air', (2 * c) / G);
  };
  if (s.length >= 5 && span > 0.15) {
    const [, , c] = poly(sec, s.map((p) => p.y), 2);
    const pull = Math.max(0.45, Math.min(2.2, (-2 * c) / G));
    out.push(air((pull * G) / 2));
  } else out.push(air(G / 2));

  // On the floor: rolling, slowing down, or lying still.
  if (s.every((p) => Math.abs(p.y - radius) < 0.09)) {
    const [a, b, c] = poly(sec, s.map((p) => p.x), s.length >= 5 ? 2 : 1);
    out.push(
      judge((t) => {
        const u = (t - t0) / 1000;
        return [a + b * u + c * u * u, radius];
      }, 'floor', 0),
    );
  }
  const best = out.sort((a, b) => a.error - b.error)[0];
  const ok = best.error <= TOL && best.worst <= 3 * TOL;
  return ok ? best : null;
}

/**
 * Splits the positions into flights and rolls. Each piece takes as many positions as still fit one curve; a single
 * position that fits neither the piece before nor after is a misread and dropped.
 */
export function ballPieces(all: BallSample[], radius: number): Piece[] {
  const sorted = [...all].sort((a, b) => a.t - b.t);
  // A position far off the line between its two neighbours is a misread, however fast the ball: a ball doesn't go
  // somewhere and come straight back.
  const s = sorted.filter((p, i) => {
    const a = sorted[i - 1];
    const b = sorted[i + 1];
    if (!a || !b || b.t - a.t > 200) return true;
    const u = (p.t - a.t) / Math.max(1, b.t - a.t);
    return Math.hypot(p.x - (a.x + (b.x - a.x) * u), p.y - (a.y + (b.y - a.y) * u)) < 0.35;
  });
  const pieces: Piece[] = [];
  let i = 0;
  while (i < s.length) {
    const taken = [s[i]];
    let best: Fit | null = null;
    let k = i + 1;
    while (k < s.length && s[k].t - taken[taken.length - 1].t <= MAX_GAP) {
      const next = fit([...taken, s[k]], radius);
      if (next) {
        taken.push(s[k]);
        best = next;
        k++;
        continue;
      }
      // One bad reading in the middle of a good flight.
      const after = k + 1 < s.length && s[k + 1].t - taken[taken.length - 1].t <= MAX_GAP ? fit([...taken, s[k + 1]], radius) : null;
      if (after && taken.length >= 3) {
        taken.push(s[k + 1]);
        best = after;
        k += 2;
        continue;
      }
      break;
    }
    if (best && taken.length >= 3) {
      pieces.push({ from: taken[0].t, to: taken[taken.length - 1].t, kind: best.kind, at: best.at, pull: best.pull, samples: taken.length });
    } else if (taken.length === 1 || taken.length === 2) {
      // Too few to know their curve: keep them as they are, unless they stand alone, far from anything else.
      const lonely = (p: BallSample) => !s.some((q) => q !== p && Math.abs(q.t - p.t) < 300 && Math.hypot(q.x - p.x, q.y - p.y) < 0.5);
      if (!taken.every(lonely)) {
        const [a, b] = taken.length === 2 ? taken : [taken[0], taken[0]];
        const at = (t: number): [number, number] => {
          const u = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0;
          return [a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u];
        };
        pieces.push({ from: a.t, to: b.t, kind: 'air', at, pull: 1, samples: taken.length });
      }
    }
    i = k > i + 1 ? k : i + 1;
  }
  return pieces;
}

/**
 * A body part the ball may have been touched by, as a line from one joint to the next (or one point), at time t (ms).
 * Null when not known. `meet` is where along it the ball usually is when the line points at the camera and the picture
 * can't tell: on the instep, for a foot.
 */
export type Toucher = (t: number) => { line: [[number, number, number], [number, number, number]]; meet?: number } | null;

/** Within this many metres of the ball's surface, in the picture's plane, a body part at a touch is what touched it. */
const REACH = 0.2;
/** Gaps up to this long between two pieces are filled in. */
const BRIDGE = 380;

/**
 * The ball at each of `times`, NaN where it isn't known. `parts` are the body parts that can touch it, `rest` the
 * player's own distance, used when nothing touched it. `fromPull` turns how strong gravity looked during a flight into the
 * depth that explains it, as gravity is the same everywhere.
 */
export function ballPath(
  samples: BallSample[],
  times: number[],
  radius: number,
  parts: Toucher[],
  rest: (t: number) => number,
  fromPull?: (t: number, pull: number) => number,
): Float32Array {
  const pieces = ballPieces(samples, radius);
  const out = new Float32Array(times.length * 3).fill(NaN);
  if (!pieces.length) return out;

  /** On piece k's curve, in the picture's plane. A little before or after it the curve goes on: the ball on its way to or from a touch. */
  const flat = (k: number, t: number): [number, number] => {
    const p = pieces[k];
    const [x, y] = p.samples >= 3 ? p.at(t) : p.at(Math.max(p.from, Math.min(p.to, t)));
    return [x, Math.max(radius, y)];
  };
  /** Between two pieces: the time their curves meet, which is when it was touched. NaN if they never come close. */
  const meets = pieces.map((p, k) => {
    if (!k || p.from - pieces[k - 1].to > BRIDGE) return NaN;
    const a = pieces[k - 1].to;
    const b = p.from;
    let best = (a + b) / 2;
    let gap = Infinity;
    for (let i = 0; i <= 20; i++) {
      const t = a + ((b - a) * i) / 20;
      const [x0, y0] = flat(k - 1, t);
      const [x1, y1] = flat(k, t);
      const d = Math.hypot(x1 - x0, y1 - y0);
      if (d < gap) {
        gap = d;
        best = t;
      }
    }
    return gap < 0.25 ? best : NaN;
  });
  /** When each piece began and ended: at the touch where known, else where it was last seen. */
  const span = pieces.map((p, k) => ({
    from: Number.isNaN(meets[k]) ? p.from : meets[k],
    to: k + 1 < pieces.length && !Number.isNaN(meets[k + 1]) ? meets[k + 1] : p.to,
  }));

  /** Depth of whatever touched it then, if anything did: the nearest point of the nearest body part. */
  const touchedAt = (t: number, x: number, y: number): number | null => {
    let best: number | null = null;
    let near = REACH;
    for (const part of parts) {
      const seg = part(t);
      if (!seg) continue;
      const [a, b] = seg.line;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = dx * dx + dy * dy;
      const u = len > 1e-9 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len)) : 0;
      // Seen from the front, a ball on the instep also covers the shin. It is nearly always the foot that plays it.
      const d = Math.hypot(a[0] + dx * u - x, a[1] + dy * u - y) - radius - (seg.meet === undefined ? 0 : 0.12);
      if (d < near) {
        near = d;
        // How much of the part's length shows in the picture: little, and where along it is a guess.
        const shows = Math.min(1, Math.sqrt(len) / Math.max(1e-6, Math.hypot(dx, dy, b[2] - a[2])));
        const along = seg.meet === undefined ? u : u * shows + seg.meet * (1 - shows);
        best = a[2] + (b[2] - a[2]) * along;
      }
    }
    return best;
  };
  const ends = pieces.map((_, k) => {
    const { from, to } = span[k];
    return { start: touchedAt(from, ...flat(k, from)), end: touchedAt(to, ...flat(k, to)) };
  });
  // Without a touch at one end, the ball keeps the depth it had at the other: a pass or a rebound comes and goes from
  // the same place more often than not. With none at all, the next piece's or the player's.
  const depth = pieces.map((p, i) => {
    const { start, end } = ends[i];
    const before = !Number.isNaN(meets[i]) ? (ends[i - 1].end ?? ends[i - 1].start) : null;
    const after = i + 1 < pieces.length && !Number.isNaN(meets[i + 1]) ? (ends[i + 1].start ?? ends[i + 1].end) : null;
    let a = start ?? before ?? end ?? after ?? rest(p.from);
    let b = end ?? after ?? start ?? before ?? rest(p.to);
    // A long, clear flight shows its own distance. A third of it, with two thirds of what touched it, as both are a little unsure.
    if (fromPull && p.kind === 'air' && p.samples >= 8 && p.to - p.from >= 350) {
      const own = fromPull((p.from + p.to) / 2, p.pull);
      const known = start !== null || end !== null;
      a = known ? (2 * a + own) / 3 : own;
      b = known ? (2 * b + own) / 3 : own;
    }
    const { from, to } = span[i];
    return (t: number) => (to > from ? a + ((b - a) * Math.max(0, Math.min(1, (t - from) / (to - from)))) : a);
  });
  const point = (k: number, t: number): [number, number, number] => [...flat(k, t), depth[k](t)];

  let k = 0;
  times.forEach((t, i) => {
    while (k + 1 < pieces.length && pieces[k].to < t) k++;
    const p = pieces[k];
    let v: [number, number, number] | null = null;
    if (t >= p.from - 20 && t <= p.to + 20) v = point(k, t);
    else if (k > 0 && t > pieces[k - 1].to && t < p.from && p.from - pieces[k - 1].to <= BRIDGE) {
      if (!Number.isNaN(meets[k])) v = t < meets[k] ? point(k - 1, t) : point(k, t);
      else {
        const a = point(k - 1, pieces[k - 1].to);
        const b = point(k, p.from);
        const u = (t - pieces[k - 1].to) / (p.from - pieces[k - 1].to);
        v = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
      }
    }
    if (v) out.set(v, i * 3);
  });
  return out;
}
