/** What the Android app and the 3D form page inside it tell each other. */
import type { CameraSettings } from '@/lib/pose/cameraOptions';
import type { AgeGroup, BodyProfile, Experience, FormCheckLog } from '@/lib/types';
import type { VideoConsent } from '@/lib/video/library';

export interface StudioGiven {
  body?: BodyProfile;
  sound?: boolean;
  voice?: boolean;
  camera?: CameraSettings;
  /** Whether videos may be saved; null = not asked yet. */
  consent?: VideoConsent | null;
  experience?: Experience;
  age?: AgeGroup;
}

export type StudioMessage =
  | { type: 'pitchanywhere-camera'; settings: unknown }
  | { type: 'pitchanywhere-consent'; consent: unknown }
  | ({ type: 'pitchanywhere-form' } & (
      | { event: 'mounted' }
      | { event: 'body'; body: BodyProfile }
      | { event: 'log'; log: FormCheckLog }
      | { event: 'drill'; id: string }
      | { event: 'close' }
    ));
