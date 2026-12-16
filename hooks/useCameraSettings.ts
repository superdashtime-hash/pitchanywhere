import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { CAMERA_DEFAULTS, readCameraSettings, zoomLevel, type CameraSettings } from '@/lib/pose/cameraOptions';
import { KEYS, loadJSON, saveJSON } from '@/lib/storage';

let current = CAMERA_DEFAULTS;
let touched = false;
const listeners = new Set<() => void>();

/** Takes over settings without saving them, for pages shown inside the Android app. */
export function applyCameraSettings(next: CameraSettings) {
  touched = true;
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  listeners.forEach((l) => l());
}

export function setCameraSettings(patch: Partial<CameraSettings>) {
  applyCameraSettings({ ...current, ...patch });
  void saveJSON(KEYS.camera, current);
  // Inside the Android app the app keeps them.
  if (Platform.OS === 'web') (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } }).ReactNativeWebView?.postMessage(JSON.stringify({ type: 'pitchanywhere-camera', settings: current }));
}

if (Platform.OS !== 'web' || typeof window !== 'undefined') {
  let given: string | null = null;
  try {
    given = Platform.OS === 'web' ? new URLSearchParams(window.location.search).get('camera') : null;
    if (given) applyCameraSettings(readCameraSettings(JSON.parse(given)));
  } catch {
    given = null;
  }
  if (!given)
    void loadJSON<unknown>(KEYS.camera, null).then((saved) => {
      if (saved && !touched) applyCameraSettings(readCameraSettings(saved));
    });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useCameraSettings(): CameraSettings {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => CAMERA_DEFAULTS,
  );
}

type Zoomable = { min: number; max: number };

/** Whether the camera that was last open can zoom. Undefined until one has been opened here. */
export const cameraCan: { zoom?: boolean } = {};

/** Keeps an open camera at the chosen zoom. Web only. */
export function useCameraZoom(stream: MediaStream | null, zoom: CameraSettings['zoom']) {
  const normal = useRef<{ track: MediaStreamTrack; at: number } | null>(null);
  useEffect(() => {
    const track = stream?.getVideoTracks()[0];
    if (!track) return;
    const range = (track.getCapabilities?.() as { zoom?: Zoomable } | undefined)?.zoom;
    cameraCan.zoom = Boolean(range && range.max > range.min);
    if (!range || !cameraCan.zoom) return;
    if (normal.current?.track !== track) normal.current = { track, at: (track.getSettings() as { zoom?: number }).zoom ?? range.min };
    track.applyConstraints({ advanced: [{ zoom: zoomLevel(zoom, range, normal.current.at) } as MediaTrackConstraintSet] }).catch(() => {});
  }, [stream, zoom]);
}
