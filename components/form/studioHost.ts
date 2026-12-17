/** Web only: lets the 3D pages work on their own and inside the Android app, which knows the player and keeps their results. */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';

import { useAppState } from '@/hooks/useAppState';
import { applyCameraSettings } from '@/hooks/useCameraSettings';
import { applyVideoConsent } from '@/hooks/useVideoConsent';
import { readCameraSettings } from '@/lib/pose/cameraOptions';
import type { AgeGroup, BodyProfile, Experience, FormCheckLog } from '@/lib/types';
import { readConsent } from '@/lib/video/library';

import type { StudioGiven, StudioMessage } from './studioMessages';

const inApp = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('embed') === '1';
function post(msg: StudioMessage) {
  (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } }).ReactNativeWebView?.postMessage(JSON.stringify(msg));
}

export function useStudioHost() {
  const { settings, setSettings, trainer, logFormCheck, ready } = useAppState();
  const [embed, setEmbed] = useState(false);
  const [given, setGiven] = useState<{ experience?: Experience; age?: AgeGroup }>({});
  const assessments = trainer.profile?.assessments;
  const answers = assessments?.[assessments.length - 1];

  useEffect(() => {
    if (!inApp()) return;
    setEmbed(true);
    (window as unknown as { __pitchForm?: (g: StudioGiven) => void }).__pitchForm = (g) => {
      if (g.camera) applyCameraSettings(readCameraSettings(g.camera));
      // Older versions of the app don't send this; then the page's own answer counts.
      if (g.consent !== undefined) applyVideoConsent(readConsent(g.consent));
      // The details are always the app's: without any, this page must not use those of whoever played before.
      setSettings({ body: g.body, sound: g.sound ?? true, voice: g.voice ?? false });
      setGiven({ experience: g.experience, age: g.age });
    };
    post({ type: 'pitchanywhere-form', event: 'mounted' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    ready,
    embed,
    body: settings.body,
    age: given.age ?? settings.body?.age ?? answers?.age,
    experience: given.experience ?? answers?.experience,
    saveBody: (body: BodyProfile) => {
      setSettings({ body });
      if (embed) post({ type: 'pitchanywhere-form', event: 'body', body });
    },
    log: (log: FormCheckLog) => (embed ? post({ type: 'pitchanywhere-form', event: 'log', log }) : logFormCheck(log)),
    toDrill: (id: string) => (embed ? post({ type: 'pitchanywhere-form', event: 'drill', id }) : router.push({ pathname: '/drill/[id]', params: { id } })),
    close: () => {
      if (embed) post({ type: 'pitchanywhere-form', event: 'close' });
      else if (router.canGoBack()) router.back();
      else router.replace('/coach');
    },
  };
}

export type StudioHost = ReturnType<typeof useStudioHost>;
