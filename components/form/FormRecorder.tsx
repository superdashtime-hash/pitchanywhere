import type { Move } from '@/lib/form/moves';
import type { Recording } from '@/lib/form/store';
import type { BodyProfile, Experience } from '@/lib/types';

export interface FormRecorderProps {
  move: Move;
  foot?: 'left' | 'right';
  body: BodyProfile;
  experience?: Experience;
  onDone: (r: Recording, seconds: number) => void;
  onCancel: () => void;
}

/** Recording runs on the web page only; the Android app shows that page (see FormStudio.tsx). */
export function FormRecorder(_: FormRecorderProps) {
  return null;
}
