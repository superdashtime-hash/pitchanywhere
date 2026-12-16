/** Web only: the camera stream, the MediaPipe models and the drawing on top of the picture. */
import { OBJECT_MODEL_URL, POSE_MODEL_URLS, VISION_BUNDLE_URL, WASM_URL } from '@/components/camera/types';
import { COLORS } from '@/constants/options';
import { videoConstraints, type CameraSettings } from '@/lib/pose/cameraOptions';
import { SKELETON, type Landmark } from '@/lib/pose/geometry';

type Model = keyof typeof POSE_MODEL_URLS;
interface RawLandmarker {
  detectForVideo: (v: HTMLVideoElement, t: number) => { landmarks: Landmark[][]; worldLandmarks: Landmark[][] };
  close: () => void;
}
export type Landmarker = Pick<RawLandmarker, 'detectForVideo'>;

/** Slower than this per frame and quick feet get missed, so the lighter model does better overall. */
const TOO_SLOW_MS = 40;
const SLOW_KEY = 'pitchanywhere-light-pose-model';

// The landmarker is expensive to create; keep one per page.
let landmarkerPromise: Promise<Landmarker> | null = null;

function knownSlow(): boolean {
  try {
    return localStorage.getItem(SLOW_KEY) === '1';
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

async function create(): Promise<Landmarker> {
  const { vision, fileset } = await loadVision();
  const make = async (model: Model): Promise<RawLandmarker> => {
    const build = (delegate: 'GPU' | 'CPU') =>
      vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: POSE_MODEL_URLS[model], delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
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

  // The full model handles crossed limbs better; slow devices drop to the light one after a moment.
  let model: Model = knownSlow() ? 'lite' : 'full';
  let current = await make(model);
  let frames = 0;
  let total = 0;
  return {
    detectForVideo(video, t) {
      const start = performance.now();
      const result = current.detectForVideo(video, t);
      // The first frames are always slow while the GPU warms up.
      if (model === 'full' && ++frames > 10) {
        total += performance.now() - start;
        if (frames === 40 && total / 30 > TOO_SLOW_MS) {
          model = 'lite';
          try {
            localStorage.setItem(SLOW_KEY, '1');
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

function getLandmarker(): Promise<Landmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = create();
    landmarkerPromise.catch(() => {
      landmarkerPromise = null;
    });
  }
  return landmarkerPromise;
}

/** Open the chosen camera and load the model. `onStream` runs as soon as the camera is on, so callers can always turn it off. */
export async function openTracker(settings: CameraSettings, onStream: (s: MediaStream) => void): Promise<{ stream: MediaStream; landmarker: Landmarker }> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no camera access. Try Chrome, Safari or Edge over https.');
  const open = (s: CameraSettings) => navigator.mediaDevices.getUserMedia({ video: videoConstraints(s), audio: false });
  const [stream, landmarker] = await Promise.all([
    open(settings)
      .catch((e) => {
        // The exact camera may be unplugged: use any that faces the right way.
        if (settings.deviceId && /NotFound|Overconstrained/i.test((e as Error)?.name)) return open({ ...settings, deviceId: '' });
        throw e;
      })
      .then((s) => {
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

const AREA_COLORS: Record<string, string> = { foot: COLORS.pitch, shin: COLORS.sky, knee: COLORS.sky, thigh: COLORS.amber, chest: COLORS.rose, shoulder: COLORS.rose, head: '#c084fc' };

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
