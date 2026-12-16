import { router } from 'expo-router';
import { useCallback } from 'react';

import { useAppState } from '@/hooks/useAppState';
import { unlockAudio } from '@/lib/feedback';
import { enterFullscreen } from '@/lib/fullscreen';
import type { SessionPlan } from '@/lib/types';

let waiting = false;

/** True once after a workout was started that should open in camera mode. */
export function takeCameraStart(): boolean {
  const was = waiting;
  waiting = false;
  return was;
}

/** Starts a workout, straight in camera mode unless the player last trained without it. Call it from a tap. */
export function useStartWorkout(): (plan: SessionPlan) => void {
  const { startPlan, settings } = useAppState();
  return useCallback(
    (plan) => {
      startPlan(plan);
      if (settings.camera) {
        waiting = true;
        // Sound and full screen are only allowed right after a tap.
        unlockAudio();
        enterFullscreen();
      }
      router.navigate('/train');
    },
    [startPlan, settings.camera],
  );
}
