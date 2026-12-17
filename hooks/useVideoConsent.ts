import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { KEYS, loadJSON, saveJSON } from '@/lib/storage';
import { readConsent, type VideoConsent } from '@/lib/video/library';

/**
 * Whether videos of the player may be saved. Null until they have been asked. It is about this device, so it is
 * not part of the synced settings: saying yes on a phone says nothing about a shared computer.
 */
let current: VideoConsent | null = null;
let touched = false;
const listeners = new Set<() => void>();

/** Takes over the answer without saving it, for pages shown inside the Android app. */
export function applyVideoConsent(next: VideoConsent | null) {
  touched = true;
  current = next;
  listeners.forEach((l) => l());
}

export function setVideoConsent(answer: VideoConsent['answer'], who?: VideoConsent['who']) {
  const next: VideoConsent = { answer, at: Date.now(), ...(who ? { who } : {}) };
  applyVideoConsent(next);
  void saveJSON(KEYS.videoConsent, next);
  if (Platform.OS !== 'web') return;
  // Inside the Android app the app remembers it.
  (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } }).ReactNativeWebView?.postMessage(JSON.stringify({ type: 'pitchanywhere-consent', consent: next }));
  // Asks the browser not to clear the videos by itself when space runs low.
  if (answer === 'yes') void navigator.storage?.persist?.().catch(() => false);
}

if (Platform.OS !== 'web' || typeof window !== 'undefined') {
  let given: string | null = null;
  try {
    given = Platform.OS === 'web' ? new URLSearchParams(window.location.search).get('consent') : null;
    if (given) applyVideoConsent(readConsent(JSON.parse(given)));
  } catch {
    given = null;
  }
  if (!given)
    void loadJSON<unknown>(KEYS.videoConsent, null).then((saved) => {
      if (!touched) applyVideoConsent(readConsent(saved));
    });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useVideoConsent(): VideoConsent | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
