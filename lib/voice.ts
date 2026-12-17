import * as Speech from 'expo-speech';

/**
 * Optional spoken coach. expo-speech uses the device TTS on Android and the
 * browser's speechSynthesis on the web, so it works offline on both.
 */
let enabled = false;
let rate = 1.02;

export function setVoiceRate(next: number) {
  rate = next;
}

export function setVoiceEnabled(on: boolean) {
  enabled = on;
  if (!on) stopVoice();
}

export function say(text: string) {
  if (!enabled) return;
  try {
    void Speech.stop();
    Speech.speak(text, { language: 'en-US', rate, pitch: 1.0 });
  } catch {
    // TTS unavailable: the on-screen cues still work.
  }
}

export function stopVoice() {
  try {
    void Speech.stop();
  } catch {
    // ignore
  }
}
