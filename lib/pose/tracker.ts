/** Web only: the camera stream, the MediaPipe models and the drawing on top of the picture. */
import { OBJECT_MODEL_URL, POSE_MODEL_URLS, VISION_BUNDLE_URL, WASM_URL } from '@/components/camera/types';
import { BRIGHT, COLORS } from '@/constants/options';
import { videoConstraints, type CameraSettings } from '@/lib/pose/cameraOptions';
import { SKELETON, type Landmark, type PoseFrame } from '@/lib/pose/geometry';
import type { PoseStabilizer } from '@/lib/pose/stabilizer';

type Model = keyof typeof POSE_MODEL_URLS;
export interface RawLandmarker {
  detectForVideo: (v: HTMLVideoElement | HTMLCanvasElement, t: number) => { landmarks: Landmark[][]; worldLandmarks: Landmark[][] };
  close: () => void;
}
export type Landmarker = Pick<RawLandmarker, 'detectForVideo'>;

/** Slower than this per frame and quick feet get missed, so the lighter model does better overall. */
const TOO_SLOW_MS = 45;
const SLOW_KEY = 'pitchanywhere-light-pose-model-until';
/** A phone that was hot or busy once deserves another go at the better model. */
const SLOW_FOR_MS = 24 * 3600_000;

// The landmarker is expensive to create; keep one per page.
let landmarkerPromise: Promise<Landmarker> | null = null;

function knownSlow(): boolean {
  try {
    return Number(localStorage.getItem(SLOW_KEY) ?? 0) > Date.now();
  } catch {
    return false;
  }
}

async function loadVision() {
  // Loaded from the CDN at runtime: keeps it out of the app bundle (Metro can't bundle it anyway).
  const importUrl = new Function('u', 'return import(u)') as (u: string) => Promise<typeof import('@mediapipe/tasks-vision')>;
  const vision = await importUrl(VISION_BUNDLE_URL);
  return { vision, fileset: await vision.FilesetResolver.forVisionTasks(WASM_URL) };
}

export interface BallDetector {
  detectForVideo: (
    image: HTMLCanvasElement,
    t: number,
  ) => { detections: { boundingBox?: { originX: number; originY: number; width: number; height: number }; categories: { score: number; categoryName: string }[] }[] };
}

let ballPromise: Promise<BallDetector> | null = null;

/** The object detector, kept for the whole page like the pose model. Only loaded for drills with a ball. */
export function createBallDetector(): Promise<BallDetector> {
  if (!ballPromise) {
    ballPromise = (async () => {
      const { vision, fileset } = await loadVision();
      const build = (delegate: 'GPU' | 'CPU') =>
        vision.ObjectDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: OBJECT_MODEL_URL, delegate },
          runningMode: 'VIDEO',
          maxResults: 4,
          scoreThreshold: 0.2,
          categoryAllowlist: ['sports ball', 'orange', 'apple'],
        });
      return (await build('GPU').catch(() => build('CPU'))) as unknown as BallDetector;
    })();
    ballPromise.catch(() => {
      ballPromise = null;
    });
  }
  return ballPromise;
}

async function poseMaker(numPoses: number) {
  const { vision, fileset } = await loadVision();
  return async (model: Model): Promise<RawLandmarker> => {
    const build = (delegate: 'GPU' | 'CPU') =>
      vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: POSE_MODEL_URLS[model], delegate },
        runningMode: 'VIDEO',
        numPoses,
        minPoseDetectionConfidence: 0.5,
        // Keep following through blur and crossed legs instead of starting the search again.
        minPosePresenceConfidence: 0.4,
        minTrackingConfidence: 0.35,
      });
    try {
      return (await build('GPU')) as unknown as RawLandmarker;
    } catch {
      return (await build('CPU')) as unknown as RawLandmarker;
    }
  };
}

/** For studying a recording afterwards: the most accurate model, looking for two people so a passer-by can be told apart. Close it when done. */
export const createStudyLandmarker = async (model: 'heavy' | 'full') => (await poseMaker(2))(model);

/** One player, as they move. `full` is quick enough for most phones, `heavy` is the most accurate. Close it when done. */
export const createPoseModel = async (model: 'heavy' | 'full') => (await poseMaker(1))(model);

async function create(): Promise<Landmarker> {
  const make = await poseMaker(1);

  // The full model handles crossed limbs better; slow devices drop to the light one after a moment.
  let model: Model = knownSlow() ? 'lite' : 'full';
  let current = await make(model);
  let times: number[] = [];
  return {
    detectForVideo(video, t) {
      const start = performance.now();
      const result = current.detectForVideo(video, t);
      // The first frames are always slow while the GPU warms up.
      if (model === 'full' && times.push(performance.now() - start) >= 75) {
        // Judged by the typical frame, again and again: one hiccup says nothing, and a phone can slow down later.
        const typical = times.slice(15).sort((a, b) => a - b)[30];
        times = times.slice(0, 15);
        if (typical > TOO_SLOW_MS) {
          model = 'lite';
          try {
            localStorage.setItem(SLOW_KEY, String(Date.now() + SLOW_FOR_MS));
          } catch {
            // Private browsing: just measure again next time.
          }
          make('lite')
            .then((light) => {
              const old = current;
              current = light;
              old.close();
            })
            .catch(() => {});
        }
      }
      return result;
    },
  };
}

/**
 * Tells new camera pictures from ones already seen, with the camera's own time for each in ms. A camera's
 * `currentTime` runs on between pictures in some browsers, so on its own it makes one picture look like several.
 */
export function newPictures(video: HTMLVideoElement): () => number | null {
  // Older browsers don't have this.
  const tells = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  let latest = -1;
  let given = -1;
  if (tells) {
    const next = (_: number, info: { mediaTime: number }) => {
      latest = info.mediaTime * 1000;
      if (video.srcObject) video.requestVideoFrameCallback(next);
    };
    video.requestVideoFrameCallback(next);
  }
  return () => {
    if (video.readyState < 2) return null;
    const t = tells ? latest : video.currentTime * 1000;
    if (t === given || t < 0) return null;
    given = t;
    return t;
  };
}

/** Reads the player's pose from each frame. When someone else was picked up, everything but the player's spot is hidden for a moment, so the model finds them again. */
export function playerReader(landmarker: Landmarker, stabilizer: PoseStabilizer) {
  let cover: HTMLCanvasElement | null = null;
  return (video: HTMLVideoElement, now: number): PoseFrame | null => {
    const box = stabilizer.focus;
    let picture: HTMLVideoElement | HTMLCanvasElement = video;
    if (box) {
      cover ??= document.createElement('canvas');
      const w = (cover.width = video.videoWidth);
      const h = (cover.height = video.videoHeight);
      const ctx = cover.getContext('2d');
      if (ctx) {
        // Same size and place, so the joints need no converting.
        ctx.beginPath();
        ctx.rect(box.x * w, box.y * h, box.w * w, box.h * h);
        ctx.clip();
        ctx.drawImage(video, 0, 0, w, h);
        picture = cover;
      }
    }
    const res = landmarker.detectForVideo(picture, now);
    const raw = res.landmarks?.[0];
    return stabilizer.update(raw ? { image: raw, world: res.worldLandmarks?.[0] } : null, now);
  };
}

function getLandmarker(): Promise<Landmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = create();
    landmarkerPromise.catch(() => {
      landmarkerPromise = null;
    });
  }
  return landmarkerPromise;
}

/** Opens the chosen camera, or any that faces the right way when that one isn't there anymore. */
export async function openCamera(settings: CameraSettings): Promise<MediaStream> {
  const open = (s: CameraSettings) => navigator.mediaDevices.getUserMedia({ video: videoConstraints(s), audio: false });
  return open(settings).catch((e) => {
    if (settings.deviceId && /NotFound|Overconstrained/i.test((e as Error)?.name)) return open({ ...settings, deviceId: '' });
    throw e;
  });
}

/** Open the chosen camera and load the model. `onStream` runs as soon as the camera is on, so callers can always turn it off. */
export async function openTracker(settings: CameraSettings, onStream: (s: MediaStream) => void): Promise<{ stream: MediaStream; landmarker: Landmarker }> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no camera access. Try Chrome, Safari or Edge over https.');
  const [stream, landmarker] = await Promise.all([
    openCamera(settings).then((s) => {
      onStream(s);
      return s;
    }),
    getLandmarker(),
  ]);
  return { stream, landmarker };
}

export function cameraErrorText(e: unknown): string {
  const msg = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  if (/Permission|NotAllowed/i.test(msg)) return 'Camera permission was blocked. Allow camera access for this site in your browser settings, then try again.';
  if (/NotFound|Devices/i.test(msg)) return 'No camera was found on this device.';
  return `Couldn’t start the camera coach: ${e instanceof Error ? e.message : msg}`;
}

export function drawSkeleton(ctx: CanvasRenderingContext2D, lm: Landmark[] | undefined, w: number, h: number, good: boolean) {
  ctx.clearRect(0, 0, w, h);
  if (!lm) return;
  ctx.lineWidth = Math.max(3, w / 160);
  ctx.strokeStyle = good ? COLORS.pitch : COLORS.amber;
  ctx.lineCap = 'round';
  for (const [a, b] of SKELETON) {
    const p = lm[a];
    const q = lm[b];
    if ((p.visibility ?? 1) < 0.5 || (q.visibility ?? 1) < 0.5) continue;
    ctx.beginPath();
    ctx.moveTo(p.x * w, p.y * h);
    ctx.lineTo(q.x * w, q.y * h);
    ctx.stroke();
  }
  ctx.fillStyle = '#fff';
  for (const i of [11, 12, 23, 24, 25, 26, 27, 28]) {
    const p = lm[i];
    if ((p.visibility ?? 1) < 0.5) continue;
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, Math.max(4, w / 120), 0, Math.PI * 2);
    ctx.fill();
  }
}

const AREA_COLORS: Record<string, string> = { foot: BRIGHT.pitch, shin: BRIGHT.sky, knee: BRIGHT.sky, thigh: BRIGHT.amber, chest: BRIGHT.rose, shoulder: BRIGHT.rose, head: '#c084fc' };

/** Ring around the ball, the path it took and a burst where it was just touched. Positions in picture heights. */
export function drawBall(ctx: CanvasRenderingContext2D, h: number, trail: { t: number; x: number; y: number; r: number }[], bursts: { t: number; x: number; y: number; area: string }[], t: number, seen: boolean) {
  ctx.lineCap = 'round';
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1];
    const b = trail[i];
    if (b.t - a.t > 200) continue;
    ctx.globalAlpha = Math.max(0, 1 - (t - b.t) / 700);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(2, b.r * h * 0.5);
    ctx.beginPath();
    ctx.moveTo(a.x * h, a.y * h);
    ctx.lineTo(b.x * h, b.y * h);
    ctx.stroke();
  }
  for (const b of bursts) {
    const age = (t - b.t) / 900;
    if (age < 0 || age > 1) continue;
    ctx.globalAlpha = 1 - age;
    ctx.strokeStyle = AREA_COLORS[b.area] ?? '#fff';
    ctx.lineWidth = Math.max(4, h / 90);
    ctx.beginPath();
    ctx.arc(b.x * h, b.y * h, h * (0.03 + age * 0.07), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const ball = trail[trail.length - 1];
  if (ball && seen) {
    ctx.strokeStyle = COLORS.amber;
    ctx.lineWidth = Math.max(3, h / 130);
    ctx.beginPath();
    ctx.arc(ball.x * h, ball.y * h, ball.r * h * 1.25, 0, Math.PI * 2);
    ctx.stroke();
  }
}
