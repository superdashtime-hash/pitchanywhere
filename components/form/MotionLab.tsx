import type { BodyProfile } from '@/lib/types';

/** Live 3D needs the browser's camera and WebGL; the Android app shows the web page (see FormStudio.tsx). */
export function MotionLab(_: { body?: BodyProfile; inApp: boolean; onClose: () => void }) {
  return null;
}
