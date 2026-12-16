/**
 * Phone and TV on different devices (see firestore.rules): the phone writes casts/{code} and the TV watches it.
 * casts/{code}/camera/offer and /answer only help the two find each other; the video itself never comes here.
 */
import { loadFirebase } from '@/lib/firebase';

import { readSignal, type CameraLink } from './camera';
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
  batch.delete(fs.doc(db, 'casts', code, 'camera', 'offer'));
  batch.delete(fs.doc(db, 'casts', code, 'camera', 'answer'));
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

/** Camera signals for one side of a code. Errors only cost the picture, so they are ignored. */
export function cameraByCode(code: string, side: 'phone' | 'tv'): CameraLink {
  const [mine, theirs] = side === 'phone' ? ['offer', 'answer'] : ['answer', 'offer'];
  return {
    send(s) {
      // Pictures never go through the server.
      if (s.rtc === 'frame') return;
      void (async () => {
        const { db, fs } = await open();
        const ref = fs.doc(db, 'casts', code, 'camera', mine);
        if (s.rtc === 'stop') await fs.deleteDoc(ref);
        else await fs.setDoc(ref, s);
      })().catch(() => {});
    },
    listen(onSignal) {
      return watch(
        [code, 'camera', theirs],
        (snap) => {
          const s = snap.exists() ? readSignal(snap.data()) : side === 'tv' ? ({ rtc: 'stop' } as const) : null;
          if (s) onSignal(s);
        },
        () => {},
      );
    },
  };
}
