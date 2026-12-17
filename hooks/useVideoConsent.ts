import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { currentProfile, scopedKey } from '@/lib/profiles';
import { KEYS, loadJSON, saveJSON } from '@/lib/storage';
import { readConsent, type VideoConsent } from '@/lib/video/library';

/**
 * Whether videos of the player may be saved. Null until they have been asked. It is about this device, so it is
 * not part of the synced settings: saying yes on a phone says nothing about a shared computer. Every player on the
 * device answers for themself.
 */
let current: VideoConsent | null = null;
/** Which answer is being looked up, so a slow one can't replace a newer one. */
let turn = 0;
/** Pages shown inside the Android app get the answer from the app. */
let hosted = false;
const listeners = new Set<() => void>();

/** Takes over the answer without saving it, for pages shown inside the Android app. */
export function applyVideoConsent(next: VideoConsent | null) {
  turn += 1;
  current = next;
  listeners.forEach((l) => l());
}

export function setVideoConsent(answer: VideoConsent['answer'], who?: VideoConsent['who']) {
  const next: VideoConsent = { answer, at: Date.now(), ...(who ? { who } : {}) };
  applyVideoConsent(next);
  void saveJSON(scopedKey(KEYS.videoConsent, currentProfile()), next);
  if (Platform.OS !== 'web') return;
  // Inside the Android app the app remembers it.
  (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } }).ReactNativeWebView?.postMessage(JSON.stringify({ type: 'pitchanywhere-consent', consent: next }));
  // Asks the browser not to clear the videos by itself when space runs low.
  if (answer === 'yes') void navigator.storage?.persist?.().catch(() => false);
}

/** Looks up what this player answered before. Until then nothing is saved. */
export async function openVideoConsent(profile: string) {
  if (hosted) return;
  applyVideoConsent(null);
  const mine = turn;
  const saved = await loadJSON<unknown>(scopedKey(KEYS.videoConsent, profile), null);
  if (mine === turn) applyVideoConsent(readConsent(saved));
}

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  try {
    const given = new URLSearchParams(window.location.search).get('consent');
    if (given) {
      applyVideoConsent(readConsent(JSON.parse(given)));
      hosted = true;
    }
  } catch {
    // Not from the app.
  }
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
