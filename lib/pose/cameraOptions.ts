import { readScan, type BallScan } from '@/lib/ball/scan';

/** How the player wants their camera. Kept per device, because every device has different cameras. */
export interface CameraSettings {
  facing: 'user' | 'environment';
  /** One exact camera, or '' for whichever faces the right way. */
  deviceId: string;
  quality: 'fast' | 'sharp';
  zoom: 'wide' | 'normal' | 'close';
  mirror: boolean;
  skeleton: boolean;
  ball: boolean;
  /** The player's own ball, scanned with this camera. */
  ballScan: BallScan | null;
}

export const CAMERA_DEFAULTS: CameraSettings = { facing: 'user', deviceId: '', quality: 'fast', zoom: 'normal', mirror: true, skeleton: true, ball: true, ballScan: null };

/** Anything missing or odd falls back to the default. */
export function readCameraSettings(raw: unknown): CameraSettings {
  const x = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const d = CAMERA_DEFAULTS;
  const flag = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  return {
    facing: x.facing === 'environment' ? 'environment' : 'user',
    deviceId: typeof x.deviceId === 'string' ? x.deviceId.slice(0, 300) : '',
    quality: x.quality === 'sharp' ? 'sharp' : 'fast',
    zoom: x.zoom === 'wide' || x.zoom === 'close' ? x.zoom : 'normal',
    mirror: flag(x.mirror, d.mirror),
    skeleton: flag(x.skeleton, d.skeleton),
    ball: flag(x.ball, d.ball),
    ballScan: readScan(x.ballScan),
  };
}

/** What to ask the browser for. */
export function videoConstraints(s: CameraSettings): MediaTrackConstraints {
  const [width, height] = s.quality === 'sharp' ? [1280, 720] : [640, 480];
  return {
    ...(s.deviceId ? { deviceId: { exact: s.deviceId } } : { facingMode: s.facing }),
    width: { ideal: width },
    height: { ideal: height },
    // 60 fps where the camera has it: twice the samples of a quick foot tap, with less blur.
    frameRate: { ideal: 60 },
  };
}

/** The zoom to set, from what the camera can do and where it started. Cameras count in different units. */
export function zoomLevel(zoom: CameraSettings['zoom'], range: { min: number; max: number }, normal: number): number {
  if (zoom === 'wide') return range.min;
  return Math.min(range.max, Math.max(range.min, zoom === 'close' ? normal * 2 : normal));
}
