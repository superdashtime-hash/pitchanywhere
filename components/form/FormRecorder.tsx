import type { Move } from '@/lib/form/moves';
import type { Recording } from '@/lib/form/store';
import type { BodyProfile, Experience } from '@/lib/types';
import type { VideoInfo } from '@/lib/video/library';

export interface FormRecorderProps {
  move: Move;
  foot?: 'left' | 'right';
  body: BodyProfile;
  experience?: Experience;
  /** `info` describes the saved video. */
  onDone: (r: Recording, info: VideoInfo, seconds: number) => void;
  onCancel: () => void;
}

/** Recording runs on the web page only; the Android app shows that page (see FormStudio.tsx). */
export function FormRecorder(_: FormRecorderProps) {
  return null;
}
