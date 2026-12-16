import type { CameraExercise } from '@/data/cameraExercises';
import type { AnalyzerSummary } from '@/lib/pose/analyzers';

export interface PoseCoachProps {
  exercise: CameraExercise;
  /** Called once when the timed set ends (or the user stops early). */
  onFinish: (summary: AnalyzerSummary, seconds: number) => void;
  onCancel: () => void;
}

/** Message the embedded web coach posts to the Android app's WebView. */
export interface EmbedResultMessage {
  type: 'pitchanywhere-form-check';
  exerciseId: string;
  summary: AnalyzerSummary;
  seconds: number;
}

export const MEDIAPIPE_VERSION = '1.4.0';
export const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
export const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
export const VISION_BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`;
