/**
 * Stage 1, web only: turns a camera or a video file into PoseSamples. It owns the camera, the model and the loop, and
 * lets go of all three. It doesn't smooth, draw a body or know what the samples are for.
 */
import { BallFinder } from '@/lib/ball/finder';
import type { BallScan } from '@/lib/ball/scan';
import { levelOf, SOURCE_A, SOURCE_B, PoseSample, type Level } from '@/lib/motion/skeleton';
import type { CameraSettings } from '@/lib/pose/cameraOptions';
import { SKELETON, type Landmark } from '@/lib/pose/geometry';
import { createPoseModel, openCamera, type RawLandmarker } from '@/lib/pose/tracker';

export type PoseModel = 'full' | 'heavy';

export type TrackerState = 'idle' | 'camera' | 'model' | 'running' | 'paused' | 'ended' | 'error';
export type TrackerProblem = 'unsupported' | 'permission' | 'no-camera' | 'busy' | 'unplugged' | 'model' | 'file';

export const PROBLEM_TEXT: Record<TrackerProblem, string> = {
  unsupported: 'This browser has no camera access. Try Chrome, Safari or Edge over https, or open a video instead.',
  permission: 'Camera permission was blocked. Allow camera access for this site in your browser settings, then try again.',
  'no-camera': 'No camera was found on this device. You can open a video instead.',
  busy: 'Another app is using the camera. Close it, then try again.',
  unplugged: 'The camera was disconnected.',
  model: 'The body tracking model couldn’t be loaded. Check your connection, then try again.',
  file: 'This video can’t be played here. Try an MP4 or WebM file.',
};

export function cameraProblem(e: unknown): TrackerProblem {
  const name = e instanceof Error ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'permission';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'no-camera';
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy';
  return 'unsupported';
}

export interface TrackerStats {
  /** Pictures studied per second. */
  fps: number;
  /** Time the model needs for one picture, ms. */
  modelMs: number;
  /** From the picture being taken until its result was there, ms. */
  latencyMs: number;
}

interface Options {
  onSample: (s: PoseSample) => void;
  onState: (state: TrackerState, problem?: TrackerProblem) => void;
}

/** Slowest a video is played to give the model time for every picture. */
const SLOWEST = 0.1;

export class PoseTracker {
  readonly sample = new PoseSample();
  readonly stats: TrackerStats = { fps: 0, modelMs: 0, latencyMs: 0 };
  state: TrackerState = 'idle';
  /** Set to follow the ball too. `scan` is the player's own ball. */
  ball: { scan: BallScan | null } | null = null;

  private stream: MediaStream | null = null;
  private fileUrl = '';
  private model: RawLandmarker | null = null;
  private modelName: PoseModel | null = null;
  private finder: BallFinder | null = null;
  private finderScan: BallScan | null = null;
  /** Goes up with every new source, so that an answer that comes too late is dropped. */
  private turn = 0;
  private modelTurn = 0;
  private gone = false;

  private frameCall = 0;
  private raf = 0;
  /** The last picture studied, on the video's clock. */
  private lastTime = -1;
  private lastAt = 0;
  /** What the model is told. It insists on time running forwards, whatever the video does. */
  private modelClock = 0;
  private jumped = true;
  /** Seconds between the pictures of a file. */
  private frameTime = 1 / 30;
  private readonly tells = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  private readonly off = new AbortController();

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly on: Options,
  ) {
    const opt = { signal: this.off.signal };
    video.muted = true;
    video.playsInline = true;
    // A paused video that was moved shows a new picture without playing.
    video.addEventListener('seeked', () => this.file && video.paused && this.look(video.currentTime * 1000, performance.now()), opt);
    video.addEventListener('ended', () => this.file && this.set('ended'), opt);
    video.addEventListener('error', () => this.fileUrl && this.fail('file'), opt);
    // Phones pause the camera when the app goes to the background.
    document.addEventListener('visibilitychange', () => !document.hidden && this.stream && video.paused && void video.play().catch(() => {}), opt);
  }

  /** Whether a video file is open instead of the camera. */
  get file() {
    return this.fileUrl !== '';
  }

  private set(state: TrackerState, problem?: TrackerProblem) {
    this.state = state;
    if (!this.gone) this.on.onState(state, problem);
  }

  private fail(problem: TrackerProblem) {
    this.release();
    this.set('error', problem);
  }

  /** Opens the camera. Replaces whatever was open. */
  async openCamera(settings: CameraSettings, model: PoseModel): Promise<void> {
    this.release();
    const turn = this.turn;
    this.set('camera');
    if (!navigator.mediaDevices?.getUserMedia) return this.fail('unsupported');
    let stream: MediaStream;
    try {
      stream = await openCamera(settings);
    } catch (e) {
      if (turn === this.turn) this.fail(cameraProblem(e));
      return;
    }
    if (turn !== this.turn) return stream.getTracks().forEach((t) => t.stop());
    this.stream = stream;
    stream.getVideoTracks()[0]?.addEventListener('ended', () => this.stream === stream && this.fail('unplugged'));
    this.video.srcObject = stream;
    await this.begin(turn, model);
  }

  /** Opens a recorded video and stops at its first picture. */
  async openFile(file: Blob, model: PoseModel): Promise<void> {
    this.release();
    const turn = this.turn;
    this.set('model');
    this.fileUrl = URL.createObjectURL(file);
    const ready = new Promise<void>((done) => {
      this.video.addEventListener('loadeddata', () => done(), { once: true, signal: this.off.signal });
    });
    this.video.src = this.fileUrl;
    this.video.load();
    await ready;
    if (turn !== this.turn) return;
    if (!this.video.videoWidth) return this.fail('file');
    await this.begin(turn, model);
  }

  private async begin(turn: number, model: PoseModel) {
    const { video } = this;
    if (!this.file) await video.play().catch(() => {});
    if (turn !== this.turn) return;
    if (!(await this.useModel(model)) || turn !== this.turn) return;
    this.jumped = true;
    this.listen();
    if (this.file) {
      this.set('paused');
      this.look(video.currentTime * 1000, performance.now());
    } else this.set('running');
  }

  /** Switches to the faster or the more accurate model. The old one goes on until the new one is there. */
  async useModel(name: PoseModel): Promise<boolean> {
    if (this.model && this.modelName === name) return true;
    const turn = ++this.modelTurn;
    const first = !this.model;
    if (first) this.set('model');
    try {
      const made = await createPoseModel(name);
      if (turn !== this.modelTurn || this.gone) {
        made.close();
        return false;
      }
      this.model?.close();
      this.model = made;
      this.modelName = name;
      this.stats.modelMs = 0;
      return true;
    } catch {
      if (turn === this.modelTurn && first && !this.gone) this.fail('model');
      return false;
    }
  }

  // ——— Files ———

  async play() {
    if (!this.file || !this.model) return;
    if (this.video.ended) this.video.currentTime = 0;
    await this.video.play().then(
      () => this.set('running'),
      () => {},
    );
  }
  pause() {
    if (!this.file) return;
    this.video.pause();
    this.set('paused');
  }
  /** Seconds. */
  seek(to: number) {
    if (!this.file) return;
    const end = Number.isFinite(this.video.duration) ? this.video.duration : to;
    this.video.currentTime = Math.max(0, Math.min(end, to));
    if (this.state === 'ended') this.set('paused');
  }
  /** One picture further or back. */
  step(by: 1 | -1) {
    this.pause();
    // Half a picture past its start, so rounding can't land on its neighbour.
    const n = Math.floor(this.video.currentTime / this.frameTime + 0.01);
    this.seek((n + by + 0.5) * this.frameTime);
  }

  // ——— The loop ———

  private listen() {
    this.unlisten();
    const { video } = this;
    if (this.tells) {
      const next = (now: number, info: { mediaTime: number; captureTime?: number; expectedDisplayTime: number; presentedFrames: number }) => {
        this.frameCall = video.requestVideoFrameCallback(next);
        // Cameras say when a picture was taken. Otherwise count from when it was shown.
        this.look(info.mediaTime * 1000, info.captureTime ?? now);
      };
      this.frameCall = video.requestVideoFrameCallback(next);
      return;
    }
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (!video.paused && video.readyState >= 2) this.look(video.currentTime * 1000, performance.now());
    };
    this.raf = requestAnimationFrame(loop);
  }

  private unlisten() {
    if (this.tells && this.frameCall) this.video.cancelVideoFrameCallback(this.frameCall);
    cancelAnimationFrame(this.raf);
    this.frameCall = 0;
    this.raf = 0;
  }

  /** Studies the picture the video shows right now. */
  private look(time: number, takenAt: number) {
    const { video, sample, stats } = this;
    if (!this.model || video.readyState < 2 || !video.videoWidth || Math.abs(time - this.lastTime) < 1) return;
    const start = performance.now();
    const passed = time - this.lastTime;
    sample.jumped = this.jumped || passed < 0 || passed > 2000;
    this.modelClock += sample.jumped ? 1000 : Math.max(1, passed);
    let found;
    try {
      found = this.model.detectForVideo(video, this.modelClock);
    } catch {
      // The graphics card took a break (a phone waking up, say). The next picture is another chance.
      return;
    }
    sample.read(time, video.videoWidth / video.videoHeight, found.landmarks?.[0], found.worldLandmarks?.[0]);
    if (this.ball) this.findBall(found.landmarks?.[0], found.worldLandmarks?.[0], time);
    this.jumped = false;
    this.lastTime = time;

    const now = performance.now();
    const mix = (was: number, is: number) => (was ? was + (is - was) * 0.1 : is);
    stats.modelMs = mix(stats.modelMs, now - start);
    stats.latencyMs = mix(stats.latencyMs, Math.max(now - start, now - takenAt));
    const gap = now - this.lastAt;
    // A pause isn't a slow frame.
    if (this.lastAt && gap < 1000) stats.fps = 1000 / mix(stats.fps ? 1000 / stats.fps : 0, gap);
    this.lastAt = now;
    if (this.file) this.pace(sample.jumped ? 0 : passed / 1000);
    this.on.onSample(sample);
  }

  private findBall(image: Landmark[] | undefined, world: Landmark[] | undefined, time: number) {
    const { sample } = this;
    if (!this.finder || this.finderScan !== this.ball!.scan || sample.jumped) {
      this.finderScan = this.ball!.scan;
      this.finder = new BallFinder(this.finderScan);
    }
    const fix = this.finder.update(this.video, image ? { image, world } : null, time);
    if (fix) {
      sample.ball[0] = fix.x;
      sample.ball[1] = fix.y;
      sample.ball[2] = fix.r;
    }
  }

  /** A file doesn't have to be live: it's slowed down until the model can study every picture. */
  private pace(passed: number) {
    const { video, stats } = this;
    if (passed > 0.004 && passed < 0.12) this.frameTime += (Math.min(passed, this.frameTime * 1.5) - this.frameTime) * (passed < this.frameTime ? 0.5 : 0.02);
    if (video.paused) return;
    const rate = Math.max(SLOWEST, Math.min(1, (0.75 * this.frameTime * 1000) / Math.max(1, stats.modelMs)));
    if (Math.abs(rate - video.playbackRate) > 0.08 * video.playbackRate) video.playbackRate = Math.round(rate * 20) / 20 || SLOWEST;
  }

  /** Closes the camera or file but keeps the model for the next one. */
  release() {
    this.turn++;
    this.unlisten();
    const { video, stream } = this;
    this.stream = null;
    stream?.getTracks().forEach((t) => t.stop());
    const url = this.fileUrl;
    this.fileUrl = '';
    video.pause();
    video.srcObject = null;
    video.playbackRate = 1;
    if (url) {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    }
    this.lastTime = -1;
    this.lastAt = 0;
    this.jumped = true;
    this.frameTime = 1 / 30;
    this.finder = null;
    this.stats.fps = this.stats.latencyMs = 0;
    if (this.state !== 'idle') this.set('idle');
  }

  get camera() {
    return this.stream;
  }

  dispose() {
    if (this.gone) return;
    this.release();
    this.gone = true;
    this.modelTurn++;
    this.off.abort();
    this.model?.close();
    this.model = null;
  }
}

/** Every landmark the 3D body is made from, once. */
const DOTS = [...new Set([...SOURCE_A, ...SOURCE_B])];

export const LEVEL_COLOR: Record<Level, string> = { good: '#34d399', fair: '#facc15', poor: '#fb4d5c' };

/** Debug: the landmarks as the model gave them, over the same picture they came from, coloured by how sure it is. */
export function drawSample(canvas: HTMLCanvasElement, video: HTMLVideoElement, s: PoseSample | null) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = video.videoWidth || 1;
  const h = video.videoHeight || 1;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  } else ctx.clearRect(0, 0, w, h);
  if (!s?.found) return;
  const thick = Math.max(2, Math.min(w, h) / 120);
  ctx.lineCap = 'round';
  ctx.lineWidth = thick;
  for (const [a, b] of SKELETON) {
    ctx.strokeStyle = LEVEL_COLOR[levelOf(Math.min(s.sure[a], s.sure[b]))];
    ctx.beginPath();
    ctx.moveTo(s.image[a * 2] * w, s.image[a * 2 + 1] * h);
    ctx.lineTo(s.image[b * 2] * w, s.image[b * 2 + 1] * h);
    ctx.stroke();
  }
  for (const i of DOTS) {
    ctx.fillStyle = LEVEL_COLOR[levelOf(s.sure[i])];
    ctx.beginPath();
    ctx.arc(s.image[i * 2] * w, s.image[i * 2 + 1] * h, thick * 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (Number.isNaN(s.ball[0])) return;
  ctx.strokeStyle = '#fff';
  ctx.beginPath();
  ctx.arc(s.ball[0] * h, s.ball[1] * h, s.ball[2] * h * 1.2, 0, Math.PI * 2);
  ctx.stroke();
}
