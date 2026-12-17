/**
 * Scanning the ball: the player holds it up to the camera in a circle a few times, turning it in between, so every
 * colour of it is seen up close. From then on the ball is known from the first picture: no waiting for the detector to
 * spot it, no losing it when it lies still, and its real size tells how far away it is.
 */
import { BallColor, type Pixels } from '@/lib/ball/color';

/** Real radius in metres of the balls people play with. */
export const BALL_SIZES = {
  five: { label: 'Size 5', note: 'Adults, 12+', radius: 0.11 },
  four: { label: 'Size 4', note: 'Ages 8–12, futsal', radius: 0.103 },
  three: { label: 'Size 3', note: 'Under 8s', radius: 0.095 },
  tennis: { label: 'Tennis ball', note: '', radius: 0.0335 },
  other: { label: 'Something else', note: 'Socks, paper…', radius: null },
} as const;
export type BallSize = keyof typeof BALL_SIZES;

export interface BallScan {
  /** Share of the ball's pixels per colour, as [colour, share] for the colours it has. */
  ball: [number, number][];
  /** The same for what was around it. */
  around: [number, number][];
  size: BallSize;
  /** When it was scanned, ms since 1970. */
  at: number;
}

/** How many times to look at the ball, turned a bit each time. */
export const SCAN_SHOTS = 3;
/** The circle the ball is held in, as a share of the picture's height. */
export const SCAN_CIRCLE = 0.22;

export interface ScanShot {
  ball: Float32Array;
  around: Float32Array;
}

export type ShotResult = { ok: true; shot: ScanShot } | { ok: false; reason: string };

/**
 * One look at a ball held in the middle of the picture. The circle is only a guide: the ball's real edge is found by
 * growing from the middle until its colours run out.
 */
export function scanShot(img: Pixels): ShotResult {
  const cx = img.width / 2;
  const cy = img.height / 2;
  const circle = SCAN_CIRCLE * img.height;
  const color = new BallColor();
  const r = color.teach(img, cx, cy, circle * 0.4);
  // Colours that don't stand out mean the circle held more than the ball.
  if (r < circle * 0.4 || !color.usable) return { ok: false, reason: 'Hold the ball closer, so it fills the circle.' };
  if (r >= img.height / 4 - 1) return { ok: false, reason: 'Couldn’t find the ball’s edge. Hold it in front of something of another colour.' };
  const { ball, around } = color.colours();
  return { ok: true, shot: { ball, around } };
}

/** All looks together. Fails when the ball's colours can't tell it from what was around it. */
export function finishScan(shots: ScanShot[], size: BallSize, at: number): { ok: true; scan: BallScan } | { ok: false; reason: string } {
  if (!shots.length) return { ok: false, reason: 'No look at the ball yet.' };
  const mean = (k: 'ball' | 'around') => {
    const out = new Float32Array(shots[0][k].length);
    for (const s of shots) s[k].forEach((v, i) => (out[i] += v / shots.length));
    return out;
  };
  const ball = mean('ball');
  const around = mean('around');
  const test = new BallColor();
  test.load(ball, around);
  if (!test.usable) return { ok: false, reason: 'The ball’s colours look too much like what’s behind it. Try again in front of something plainer, or in better light.' };
  const sparse = (a: Float32Array) => Array.from(a, (v, i) => [i, Math.round(v * 10000) / 10000] as [number, number]).filter(([, v]) => v > 0);
  return { ok: true, scan: { ball: sparse(ball), around: sparse(around), size, at } };
}

/** Back from storage. Anything odd is no scan. */
export function readScan(raw: unknown): BallScan | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const x = raw as Record<string, unknown>;
  const list = (v: unknown) =>
    Array.isArray(v) && v.length <= 512 && v.every((p) => Array.isArray(p) && p.length === 2 && Number.isInteger(p[0]) && p[0] >= 0 && p[0] < 512 && typeof p[1] === 'number' && p[1] >= 0 && p[1] <= 1)
      ? (v as [number, number][])
      : null;
  const ball = list(x.ball);
  const around = list(x.around);
  const size = typeof x.size === 'string' && x.size in BALL_SIZES ? (x.size as BallSize) : null;
  if (!ball?.length || !around?.length || !size || typeof x.at !== 'number') return null;
  return { ball, around, size, at: x.at };
}

/** The scanned colours, ready for a finder. */
export function scanColours(scan: BallScan): { ball: Float32Array; around: Float32Array } {
  const full = (p: [number, number][]) => {
    const out = new Float32Array(512);
    for (const [i, v] of p) out[i] = v;
    return out;
  };
  return { ball: full(scan.ball), around: full(scan.around) };
}

export const scanRadius = (scan: BallScan | null | undefined) => (scan ? BALL_SIZES[scan.size].radius : null);
