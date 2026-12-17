/**
 * Web only: goes through a recording picture by picture after it was made. Without the hurry of a live camera
 * there is time for the most accurate model, and no moment is skipped. These pictures only ever exist in memory.
 */
import { BallFinder } from '@/lib/ball/finder';
import type { BallScan } from '@/lib/ball/scan';
import type { RawFrame } from '@/lib/form/clip';
import { L, type Landmark, type PoseFrame } from '@/lib/pose/geometry';
import { createBallDetector, createStudyLandmarker } from '@/lib/pose/tracker';

export interface Shot {
  /** Milliseconds. */
  t: number;
  picture: Blob;
}

/** Longer than this and people give up waiting, so a lighter model takes over. */
const PATIENCE_MS = 40_000;

const hips = (im: Landmark[]) => ({ x: (im[L.lHip].x + im[L.rHip].x) / 2, y: (im[L.lHip].y + im[L.rHip].y) / 2 });
const tall = (im: Landmark[]) => Math.abs(im[L.lShoulder].y + im[L.rShoulder].y - im[L.lAnkle].y - im[L.rAnkle].y) / 2;

/** Of the people found, the one who was there a moment ago. To begin with: the biggest, nearest the middle. */
export function pickPlayer(people: PoseFrame[], last: { x: number; y: number; tall: number; t: number } | null, t: number): PoseFrame | null {
  let best: PoseFrame | null = null;
  let bestCost = Infinity;
  for (const p of people) {
    const h = hips(p.image);
    const size = tall(p.image);
    const cost = last ? Math.hypot(h.x - last.x, h.y - last.y) / last.tall + Math.abs(Math.log(Math.max(0.05, size) / last.tall)) * 0.3 : Math.abs(h.x - 0.5) - size;
    if (cost < bestCost) {
      best = p;
      bestCost = cost;
    }
  }
  // Nobody crosses half their own height between two pictures; after a gap they may have moved further.
  if (last && bestCost > 0.5 + (t - last.t) / 600) return null;
  return best;
}

export async function study(
  shots: Shot[],
  followBall: boolean,
  progress: (share: number) => void,
  stopped: () => boolean,
  ballScan: BallScan | null = null,
): Promise<{ frames: RawFrame[]; aspect: number }> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  if (followBall) await createBallDetector().catch(() => {});
  let model: 'heavy' | 'full' = 'heavy';
  let landmarker = await createStudyLandmarker('heavy').catch(() => {
    model = 'full';
    return createStudyLandmarker('full');
  });
  try {
    for (;;) {
      const finder = followBall ? new BallFinder(ballScan) : null;
      if (finder) await new Promise((r) => setTimeout(r, 0)); // Lets it pick up the detector.
      const frames: RawFrame[] = [];
      const took: number[] = [];
      let last: { x: number; y: number; tall: number; t: number } | null = null;
      // The model wants a clock that only moves forwards, also when starting over.
      const from = performance.now() - shots[0].t;
      let tooSlow = false;
      for (let i = 0; i < shots.length; i++) {
        if (stopped()) return { frames: [], aspect: 1 };
        const { t, picture } = shots[i];
        const bitmap = await createImageBitmap(picture);
        if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
        }
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const start = performance.now();
        const res = landmarker.detectForVideo(canvas, from + t);
        took.push(performance.now() - start);
        const player = pickPlayer(res.landmarks.map((image, k) => ({ image, world: res.worldLandmarks[k] })), last, t);
        if (player) last = { ...hips(player.image), tall: Math.max(0.1, tall(player.image)), t };
        const ball = finder?.update(canvas, player, t);
        frames.push({ t, image: player?.image, world: player?.world, ball: ball && { x: ball.x, y: ball.y, r: ball.r } });
        progress((i + 1) / shots.length);
        // The first few are slow while the model warms up.
        if (i === 12 && model === 'heavy') {
          const typical = took.slice(5).sort((a, b) => a - b)[4];
          if (typical * shots.length > PATIENCE_MS) {
            tooSlow = true;
            break;
          }
        }
      }
      if (!tooSlow) return { frames, aspect: canvas.width / canvas.height };
      landmarker.close();
      model = 'full';
      landmarker = await createStudyLandmarker('full');
    }
  } finally {
    landmarker.close();
  }
}
