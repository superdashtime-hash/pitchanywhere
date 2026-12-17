import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

type Cue = 'tick' | 'go' | 'rest' | 'done' | 'rep';

// Web Audio fallback (GitHub Pages / desktop browsers have no haptics engine).
let ctx: AudioContext | null = null;
function audioCtx(): AudioContext | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) ctx = new Ctor();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function beep(freq: number, ms: number, delayMs = 0, gain = 0.15) {
  const ac = audioCtx();
  if (!ac) return;
  const start = ac.currentTime + delayMs / 1000;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, start);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, start + ms / 1000);
  osc.connect(g).connect(ac.destination);
  osc.start(start);
  osc.stop(start + ms / 1000 + 0.02);
}

/** Must be called from a user gesture once on web so browsers allow audio. */
export function unlockAudio() {
  audioCtx();
}

let soundOn = true;
export function setSoundEnabled(on: boolean) {
  soundOn = on;
}

let vibrate = true;
export function setVibration(on: boolean) {
  vibrate = on;
}

export function cue(kind: Cue) {
  if (Platform.OS === 'web') {
    if (vibrate && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(kind === 'done' ? [80, 60, 80, 60, 200] : kind === 'go' ? 200 : kind === 'rep' ? 15 : 40);
      } catch {
        // unsupported
      }
    }
    if (!soundOn) return;
    switch (kind) {
      case 'tick': return beep(660, 120);
      case 'rep': return beep(990, 50, 0, 0.08);
      case 'go': return beep(880, 400);
      case 'rest': beep(520, 200); return beep(390, 300, 220);
      case 'done': beep(523, 160); beep(659, 160, 170); return beep(784, 400, 340);
    }
  }
  if (!vibrate) return;
  switch (kind) {
    case 'tick': return void Haptics.selectionAsync();
    case 'rep': return void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    case 'go': return void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    case 'rest': return void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    case 'done': return void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }
}
