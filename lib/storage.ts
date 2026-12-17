import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Thin JSON wrapper over AsyncStorage. On web, AsyncStorage is backed by
 * window.localStorage, so everything works offline on GitHub Pages too.
 */
export async function loadJSON<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function saveJSON<T>(key: string, value: T): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable (e.g. private browsing). The app keeps working in memory.
  }
}

export async function removeKey(key: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export const KEYS = {
  progress: 'pitchanywhere.progress.v1',
  activePlan: 'pitchanywhere.activePlan.v1',
  setup: 'pitchanywhere.setup.v1',
  settings: 'pitchanywhere.settings.v1',
  trainer: 'pitchanywhere.trainer.v1',
  /** Preferences as this device and the account last agreed on them. */
  synced: 'pitchanywhere.synced.v1',
  /** Who plays on this device. Every other player's data is kept under these keys with their id behind it (lib/profiles.ts). */
  profiles: 'pitchanywhere.profiles.v1',
  /** Camera choices for this device. */
  camera: 'pitchanywhere.camera.v1',
  /** How many camera pictures went through the database today. */
  relay: 'pitchanywhere.relay.v1',
  /** How much video went through the live database today. */
  video: 'pitchanywhere.video.v1',
  /** Whether videos of the player may be saved on this device. */
  videoConsent: 'pitchanywhere.videoConsent.v1',
  /** 3D recordings from older versions; they move to the video store (lib/video/store.ts). */
  forms: 'pitchanywhere.forms.v1',
  /** The TV this phone last sent to. */
  tvCode: 'pitchanywhere.tvCode.v1',
  /** This device's own code, when it is the TV. */
  tvScreen: 'pitchanywhere.tvScreen.v1',
} as const;

/** Kept for each player. Everything else is about the device. */
export const PLAYER_KEYS = [KEYS.progress, KEYS.activePlan, KEYS.setup, KEYS.settings, KEYS.trainer, KEYS.synced, KEYS.videoConsent] as const;
