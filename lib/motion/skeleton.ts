/**
 * What the four stages of motion tracking pass to each other. They share these shapes and nothing else:
 *
 *   PoseTracker ──PoseSample──▶ MotionFilter ──MotionFrame──▶ Scene3DRenderer
 *                                                  └────────▶ MotionRecorder ──MotionFrame──▶ Scene3DRenderer
 *
 * Everything is a typed array that is made once and written over, so a frame costs no new objects.
 *
 * COORDINATES. This is the only place where the camera model's axes are turned into the scene's:
 *
 *   axis   MediaPipe world landmarks              3D scene (right-handed, like OpenGL)
 *   x      right in the picture, metres           right, as seen from the camera     x =  x
 *   y      DOWN, 0 at the hips                    UP, 0 on the pitch                 y = -y
 *   z      AWAY from the camera, 0 at the hips    TOWARDS the camera                 z = -z
 *
 * Two axes flip, which is half a turn around x and not a mirror image: left stays left. The selfie view is mirrored
 * only where it is drawn (the video, and the live 3D camera next to it), never in the data.
 */
import { FROM_LANDMARK, J, JOINT_COUNT, type BoneLengths } from '@/lib/form/body';
import { L, type Landmark } from '@/lib/pose/geometry';

export const LANDMARKS = 33;
/** The 17 joints of a 3D recording, plus the middle of the hips, which everything hangs from. */
export const ROOT = JOINT_COUNT;
export const JOINTS = JOINT_COUNT + 1;

export const JOINT_NAMES = [...Object.keys(J), 'root'] as readonly string[];

/** Converts one point from MediaPipe's world space to the scene's; see the table above. */
export function toScene(from: ArrayLike<number>, i: number, to: Float32Array, o: number, scale = 1) {
  to[o] = from[i] * scale;
  to[o + 1] = -from[i + 1] * scale;
  to[o + 2] = -from[i + 2] * scale;
}

/** One look at the player, straight from the model. */
export class PoseSample {
  /** Milliseconds on the video's own clock. */
  t = 0;
  /** Nobody was found when false. */
  found = false;
  /** The video jumped (another file, a seek), so nothing before this counts. */
  jumped = false;
  /** Picture width / height. */
  aspect = 1;
  /** 0..1 in the picture, y down. Two numbers per landmark. */
  readonly image = new Float32Array(LANDMARKS * 2);
  /** MediaPipe world landmarks: metres from the hips. Three numbers per landmark. */
  readonly world = new Float32Array(LANDMARKS * 3);
  /** How sure the model is that each landmark is in view, 0..1. */
  readonly sure = new Float32Array(LANDMARKS);
  /** x, y and radius in picture heights. NaN when no ball was seen. */
  readonly ball = new Float32Array(3).fill(NaN);

  /** Takes over what the model returned. Nobody found when there are no landmarks. */
  read(t: number, aspect: number, image: readonly Landmark[] | undefined, world: readonly Landmark[] | undefined): this {
    this.t = t;
    this.aspect = aspect;
    this.ball.fill(NaN);
    this.found = Boolean(image && world && image.length >= LANDMARKS && world.length >= LANDMARKS);
    if (!this.found) return this;
    for (let i = 0; i < LANDMARKS; i++) {
      const p = image![i];
      const w = world![i];
      this.image[i * 2] = p.x;
      this.image[i * 2 + 1] = p.y;
      this.world[i * 3] = w.x;
      this.world[i * 3 + 1] = w.y;
      this.world[i * 3 + 2] = w.z;
      this.sure[i] = p.visibility ?? 1;
    }
    return this;
  }
}

/** How a joint was come by. */
export const SEEN = 0;
/** Hidden for a moment: carried along with the limb it belongs to. */
export const HELD = 1;
/** Hidden for so long that its place is no more than a guess. */
export const LOST = 2;

/** One moment in the 3D scene. */
export class MotionFrame {
  t = 0;
  /** False when there is no player to show. */
  tracked = false;
  /** Cleaned up: metres, standing on y = 0. */
  readonly joints = new Float32Array(JOINTS * 3);
  /** The same joints as the model gave them, only moved into the scene. For comparing. */
  readonly raw = new Float32Array(JOINTS * 3);
  /** 0..1 per joint. */
  readonly sure = new Float32Array(JOINTS);
  /** SEEN, HELD or LOST per joint. */
  readonly state = new Uint8Array(JOINTS);
  readonly ball = new Float32Array(3).fill(NaN);

  copy(f: MotionFrame): this {
    this.t = f.t;
    this.tracked = f.tracked;
    this.joints.set(f.joints);
    this.raw.set(f.raw);
    this.sure.set(f.sure);
    this.state.set(f.state);
    this.ball.set(f.ball);
    return this;
  }
}

export type InView = 'ok' | 'nobody' | 'head' | 'feet' | 'side';
/** What keeps the whole player from being seen. */
export function inView(s: PoseSample): InView {
  if (!s.found) return 'nobody';
  const out = (i: number) => s.sure[i] < 0.3 || s.image[i * 2 + 1] > 1 || s.image[i * 2 + 1] < 0;
  const across = (i: number) => s.image[i * 2] < 0 || s.image[i * 2] > 1;
  if ([L.lHip, L.rHip, L.lShoulder, L.rShoulder].some(across)) return 'side';
  if (s.image[1] < 0) return 'head';
  if (out(L.lFoot) && out(L.rFoot)) return 'feet';
  return 'ok';
}

export type Level = 'good' | 'fair' | 'poor';
/** Green, yellow or red. */
export const levelOf = (sure: number): Level => (sure >= 0.7 ? 'good' : sure >= 0.4 ? 'fair' : 'poor');

/** Every bone from the body outwards: joint, parent, length. Parents always come first. */
export const LIMBS: readonly (readonly [number, number, keyof BoneLengths])[] = [
  [J.lElbow, J.lShoulder, 'upperArm'], [J.rElbow, J.rShoulder, 'upperArm'], [J.lWrist, J.lElbow, 'forearm'], [J.rWrist, J.rElbow, 'forearm'],
  [J.lKnee, J.lHip, 'thigh'], [J.rKnee, J.rHip, 'thigh'], [J.lAnkle, J.lKnee, 'shin'], [J.rAnkle, J.rKnee, 'shin'],
  [J.lHeel, J.lAnkle, 'heel'], [J.rHeel, J.rAnkle, 'heel'], [J.lToe, J.lAnkle, 'toe'], [J.rToe, J.rAnkle, 'toe'],
];

/** The camera landmarks that make up each joint: one, or two to take the middle of. */
export const SOURCE_A = FROM_LANDMARK.map((ids) => ids[0]);
export const SOURCE_B = FROM_LANDMARK.map((ids) => ids[ids.length - 1]);
