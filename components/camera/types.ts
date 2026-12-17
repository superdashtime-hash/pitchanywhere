import type { CameraExercise } from '@/data/cameraExercises';
import type { CameraLink, CameraSignal } from '@/lib/cast/camera';
import type { AnalyzerSummary, FrameResult } from '@/lib/pose/analyzers';
import type { TrackKind } from '@/lib/pose/workout';
import type { Take } from '@/lib/video/library';

export interface PoseCoachProps {
  exercise: CameraExercise;
  /** Save a video of it. Only set when the player said yes to that. */
  save: Take | null;
  /** Called once when the timed set ends (or the user stops early). */
  onFinish: (summary: AnalyzerSummary, seconds: number) => void;
  onCancel: () => void;
}

/** The camera picture used in workouts, skill tests and challenges. */
export interface LiveCameraProps {
  kind: TrackKind;
  /** A new key starts a fresh count and score. */
  setKey: string;
  /** Only analyse while a set is running. */
  active: boolean;
  /** 'ready' comes again when the player switches to another camera. */
  onStatus: (status: 'ready' | 'error', message?: string) => void;
  onReps: (count: number) => void;
  /** Whether enough of the player is in the picture; sent when it changes, also between sets. */
  onSeen: (seen: boolean) => void;
  onFrame: (frame: FrameResult, summary: AnalyzerSummary, setKey: string) => void;
  /** Sent when it changes, for drills that follow the ball. */
  onBall?: (ball: BallStatus) => void;
  /** The ball scan shown over the picture has ended. */
  onScanDone?: (saved: boolean) => void;
  /** Also shows the picture on this TV. */
  tv?: CameraLink | null;
  /** Save a video of each set. Only set when the player said yes to that. */
  save: Take | null;
}

/** off = this exercise doesn't follow a ball. */
export type BallStatus = 'off' | 'loading' | 'lost' | 'seen';

export type LiveCameraMessage = { type: 'pitchanywhere-live' } & (
  | { event: 'mounted' }
  | { event: 'status'; status: 'ready' | 'error'; message?: string }
  | { event: 'reps'; count: number }
  | { event: 'seen'; seen: boolean }
  | { event: 'ball'; ball: BallStatus }
  | { event: 'scanned'; saved: boolean }
  | { event: 'signal'; signal: CameraSignal }
  | { event: 'frame'; frame: FrameResult; summary: AnalyzerSummary; setKey: string }
);

/** Message the embedded web coach posts to the Android app's WebView. */
export interface EmbedResultMessage {
  type: 'pitchanywhere-form-check';
  exerciseId: string;
  summary: AnalyzerSummary;
  seconds: number;
}

export const MEDIAPIPE_VERSION = '1.4.0';
const MODELS = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker';
export const POSE_MODEL_URLS = {
  heavy: `${MODELS}/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task`,
  full: `${MODELS}/pose_landmarker_full/float16/1/pose_landmarker_full.task`,
  lite: `${MODELS}/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
};
/** Finds everyday objects, balls included. */
export const OBJECT_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite';
export const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
export const VISION_BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`;
