import { useLayoutEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { setMotion } from '@/components/anim';
import { setPalette } from '@/constants/options';
import { readHost } from '@/lib/host';
import { DEFAULT_LOOK, paint, readLook, TEXT_SIZES, type Look, type Painted } from '@/lib/look';
import { readProfiles, scopedKey } from '@/lib/profiles';
import { KEYS } from '@/lib/storage';

const START = paint(DEFAULT_LOOK);
let look = DEFAULT_LOOK;
let deviceIsLight = false;
/** How many full-screen camera pages are open. White text is the only thing you can read over a camera picture. */
let nights = 0;
let painted = START;
const listeners = new Set<() => void>();

/** Web: the colours behind the Tailwind classes, for the whole page including pop-ups. Android gets them in app/_layout.tsx. */
function paintPage(p: Painted, text: Look['text']) {
  if (Platform.OS !== 'web') return;
  const root = document.documentElement;
  for (const [name, value] of Object.entries(p.vars)) root.style.setProperty(name, value);
  root.style.colorScheme = p.light ? 'light' : 'dark';
  const scale = TEXT_SIZES.find((t) => t.id === text)?.scale ?? 1;
  root.style.fontSize = scale === 1 ? '' : `${16 * scale}px`;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p.colors.ink);
}

function repaint() {
  let next = paint(look, deviceIsLight);
  if (nights > 0 && next.light) next = paint({ theme: 'night', accent: look.accent });
  paintPage(next, look.text);
  setMotion(look.motion);
  if (JSON.stringify(next) === JSON.stringify(painted)) return;
  painted = next;
  setPalette(next);
  listeners.forEach((l) => l());
}

export function setLook(next: Look, light: boolean) {
  look = next;
  deviceIsLight = light;
  repaint();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The colours right now. Also makes the component draw again when they change. */
export function useLook(): Painted {
  return useSyncExternalStore(
    subscribe,
    () => painted,
    () => START,
  );
}

/** Keeps the app dark while a full-screen camera page is open, whatever theme the player picked. */
export function useNight() {
  useLayoutEffect(() => {
    nights += 1;
    repaint();
    return () => {
      nights -= 1;
      repaint();
    };
  }, []);
  useLook();
}

// The page is prebuilt in the default colours. Put the player's in before the app has even started.
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  try {
    const read = (key: string) => JSON.parse(window.localStorage.getItem(key) ?? 'null') as unknown;
    const settings = read(scopedKey(KEYS.settings, readProfiles(read(KEYS.profiles)).active)) as { look?: unknown } | null;
    const first = readHost(window.location.search).look ?? readLook(settings?.look);
    paintPage(paint(first, window.matchMedia('(prefers-color-scheme: light)').matches), first.text);
  } catch {
    // The app sets them once it has loaded.
  }
}
