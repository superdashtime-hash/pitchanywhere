/**
 * Phone and TV on different devices (see firestore.rules): the phone writes casts/{code} and the TV watches it.
 * casts/{code}/camera/offer and /answer help the two find each other. When that fails the TV writes /ask, and if the player
 * allows it encrypted video goes through the Realtime Database (live.ts). Where that doesn't work, /relay carries stills.
 */
import { loadFirebase } from '@/lib/firebase';
import { KEYS, loadJSON, saveJSON } from '@/lib/storage';

import { readSignal, type CameraLink, type CameraSignal } from './camera';
import { liveReceiver, liveSender } from './live';
import { readMessage, type CastMessage } from './view';

async function open() {
  const { db } = await loadFirebase();
  const fs = await import('firebase/firestore');
  return { db, fs };
}

export async function sendToCode(code: string, owner: string, message: CastMessage): Promise<void> {
  const { db, fs } = await open();
  await fs.setDoc(fs.doc(db, 'casts', code), { owner, at: fs.serverTimestamp(), message: JSON.stringify(message) });
}

export async function clearCode(code: string): Promise<void> {
  const { db, fs } = await open();
  const batch = fs.writeBatch(db);
  // All at once: who may delete the camera documents depends on the first one.
  batch.delete(fs.doc(db, 'casts', code));
  for (const name of ['offer', 'answer', 'ask', 'relay']) batch.delete(fs.doc(db, 'casts', code, 'camera', name));
  await batch.commit();
}

type Snap = { exists(): boolean; data(): Record<string, unknown> | undefined };

function watch(path: string[], onSnap: (s: Snap) => void, onError: (e: unknown) => void): () => void {
  let stop: (() => void) | undefined;
  let cancelled = false;
  void (async () => {
    const { db, fs } = await open();
    if (cancelled) return;
    stop = fs.onSnapshot(fs.doc(db, 'casts', ...path), onSnap, onError);
  })().catch(onError);
  return () => {
    cancelled = true;
    stop?.();
  };
}

/** Calls back with null when nothing is being sent. Returns a function that stops watching. */
export function watchCode(code: string, onMessage: (m: CastMessage | null) => void, onError: (e: unknown) => void): () => void {
  return watch([code], (snap) => onMessage(snap.exists() ? readMessage(snap.data()?.message) : null), onError);
}

/** The free database plan is shared by everyone, and syncing has to keep working: about two hours of pictures a day. */
const RELAY_PER_DAY = 6000;
let spent: { day: string; n: number } | null = null;

async function mayRelay(): Promise<boolean> {
  const day = new Date().toDateString();
  spent ??= await loadJSON<{ day: string; n: number } | null>(KEYS.relay, null);
  if (spent?.day !== day) spent = { day, n: 0 };
  if (spent.n >= RELAY_PER_DAY) return false;
  if (++spent.n % 20 === 0) void saveJSON(KEYS.relay, spent);
  return true;
}

/** Camera signals for one side of a code. Errors only cost the picture, so they are ignored. */
export function cameraByCode(code: string, side: 'phone' | 'tv'): CameraLink {
  const theirs = side === 'phone' ? ['answer', 'ask'] : ['offer', 'relay'];
  const sender = liveSender(code);
  let hear: ((s: CameraSignal) => void) | null = null;
  let deaf: (() => void) | null = null;
  return {
    video: side === 'phone',
    async send(s) {
      if (s.rtc === 'video') return sender.send(s);
      if (s.rtc === 'stop') sender.stop();
      // Only now, so that TVs with a direct picture don't take up one of the live database's connections.
      if (s.rtc === 'ask' && hear) deaf ??= liveReceiver(code, (signal) => hear?.(signal));
      // Those are for links that stay on this device. Through the database only encrypted ones go.
      if (s.rtc === 'frame') return;
      try {
        if (s.rtc === 'relay' && !(await mayRelay())) return;
        const { db, fs } = await open();
        const at = (name: string) => fs.doc(db, 'casts', code, 'camera', name);
        if (s.rtc === 'stop') await Promise.all([fs.deleteDoc(at('offer')), fs.deleteDoc(at('relay'))]);
        else await fs.setDoc(at(s.rtc), s);
      } catch {
        // The workout goes on.
      }
    },
    listen(onSignal) {
      hear = onSignal;
      const ends = theirs.map((name) =>
        watch(
          [code, 'camera', name],
          (snap) => {
            const s = snap.exists() ? readSignal(snap.data()) : name === 'offer' ? ({ rtc: 'stop' } as const) : null;
            if (s) onSignal(s);
          },
          () => {},
        ),
      );
      return () => {
        ends.forEach((end) => end());
        deaf?.();
        deaf = null;
        hear = null;
      };
    },
  };
}
